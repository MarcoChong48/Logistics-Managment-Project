// The Delivery API. Each function is one Spring Boot endpoint of the Delivery Worker (method and path in its comment; D numbers as in
// BACKEND_CHANGES_FOR_CODEX.md 6.1), answers with the same fields (api/types.ts), and follows the same rules. Who collects a package,
// collecting it and handing it back are in src/sample/fulfilment.ts, which every role shares. Every change carries a request ID: the
// same ID with the same body answers with the saved result, so a retried change is recorded once. Pages never touch the sample world
// directly: they read and act only through this file.

import { commit, db, nextID, respond } from "../../sample/store";
import type { DeliveryPackage, Order, OrderItem, Product, User } from "../../sample/types";
import { FAILURE_WORDS, type ProofRow } from "../../sample/deliveryWorld";
import { assignWaitingPackages, collectPackage as collect, handBack, waitsForCollection } from "../../sample/fulfilment";
import { failureCode, noticeMessage } from "../../sample/clientWorld";
import { restartSessionTimer } from "../../shared/session";
import { now, startOfToday } from "../../shared/lib/clock";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { statusLook } from "../../shared/lib/status";
import { DELIVERY_LIVE } from "../../shared/liveMode";
import { liveDelivery } from "./live";
import { ANSWER_LOST } from "./types";
import type { Attempt, CollectAnswer, CollectPackage, Decision, FailureReason, Integration, Notice, ProofType, ReturnRecord, Review, Task, Workspace } from "./types";

// ----- settings of the backend (DeliveryWorkspaceService.readWorkspace "settings") --------------------------------

export const SETTINGS = { photoLimitBytes: 5_242_880, reviewFailureCount: 2 };
const FAILURE_REASONS: FailureReason[] = ["CLIENT_NOT_HOME", "WRONG_ADDRESS", "CLIENT_REFUSED", "UNABLE_TO_CONTACT", "OTHER"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_TYPES = ["image/jpeg", "image/png"];

/** The code of a lost answer: the change may be saved, so the page retries it with the same request ID. */
export { ANSWER_LOST };

// ----- session, requests and errors (SharedRuleException shapes) ----------------------------------------------------

function guard(): { user: User } | { refusal: ActionResult<never> } {
  const session = db.session;
  if (!session) return { refusal: fail("Your session has ended. Please log in again.", { status: 401, code: "SHARED_SESSION_ENDED" }) };
  if (session.mustChangePassword) return { refusal: fail("Choose your own password first.", { status: 403, code: "SHARED_PASSWORD_CHANGE_REQUIRED" }) };
  const user = db.users.find((u) => u.userID === session.userID);
  if (!user || session.role !== "DELIVERY_WORKER") return { refusal: fail("This page is for Delivery Workers.", { status: 403, code: "SHARED_ACCESS_DENIED" }) };
  return { user };
}

function read<T>(work: (user: User) => ActionResult<T>, delayMs = 140): Promise<ActionResult<T>> {
  const g = guard();
  const result = "refusal" in g ? (g.refusal as ActionResult<T>) : work(g.user);
  if (db.session) restartSessionTimer();
  return respond(result, delayMs);
}

function change<T>(work: (user: User) => ActionResult<T>, delayMs = 320): Promise<ActionResult<T>> {
  const g = guard();
  db.delivery.beforeNextChange?.();
  db.delivery.beforeNextChange = null;
  const result = "refusal" in g ? (g.refusal as ActionResult<T>) : work(g.user);
  // The open page cannot know a change whose answer was lost.
  if (result.code !== ANSWER_LOST) commit();
  if (db.session) restartSessionTimer();
  return respond(result, delayMs);
}

const bad = <T = never,>(message: string) => fail<T>(message, { status: 400, code: "DELIVERY_INVALID_INPUT" });
const conflict = <T = never,>(message: string) => fail<T>(message, { status: 409, code: "DELIVERY_CONFLICT" });
const missing = <T = never,>(message: string) => fail<T>(message, { status: 404, code: "DELIVERY_NOT_FOUND" });
const denied = <T = never,>() => fail<T>("You cannot access this delivery record.", { status: 403, code: "DELIVERY_ACCESS_DENIED" });

/**
 * DeliveryCommands.run: one saved result per worker, action, target and request ID. The same ID with another body
 * is refused; a refusal is not saved (the backend rolls it back), so it can be sent again.
 */
function command<T>(me: User, action: string, target: string, requestId: string, payload: unknown, work: () => ActionResult<T>): ActionResult<T> {
  if (!UUID.test(requestId ?? "")) return bad("Invalid request ID.");
  const key = `${me.userID}:${action}:${target}:${requestId}`;
  const payloadKey = JSON.stringify(payload);
  const saved = db.delivery.commands.find((c) => c.key === key);
  if (saved) {
    if (saved.payloadKey !== payloadKey) return conflict("This request ID was used for another change.");
    return saved.result as ActionResult<T>;
  }
  const result = work();
  if (!result.ok) return result;
  db.delivery.commands.push({ key, payloadKey, result });
  if (db.delivery.loseNextAnswer) {
    db.delivery.loseNextAnswer = false;
    return fail<T>("The answer did not arrive.", { status: 0, code: ANSWER_LOST });
  }
  return result;
}

// ----- rows of the shared world --------------------------------------------------------------------------------------

const productOf = (id: number): Product => db.products.find((p) => p.productID === id)!;
const itemsOf = (o: Order): OrderItem[] => db.orderItems.filter((i) => i.orderID === o.orderID).sort((a, b) => a.orderItemID - b.orderItemID);
const orderOfID = (id: number): Order => db.orders.find((o) => o.orderID === id)!;
const packageByID = (id: string | number): DeliveryPackage | undefined => db.packages.find((p) => String(p.packageID) === String(id));
const pickupTime = (o: Order): number | null => db.events.filter((e) => e.orderID === o.orderID && e.text === "Package event: Picked up.").reduce<number | null>((max, e) => (max === null || e.time > max ? e.time : max), null);
const activeAttemptOf = (o: Order) => db.attempts.find((a) => a.orderID === o.orderID && a.endedTime === null) ?? null;
const retainedIDs = () => new Set(db.delivery.retained.map((r) => r.attemptID));
/** The worker responsible for a package after its latest pickup: an Admin's reassignment, else whoever holds it. */
const responsibleOf = (pkg: DeliveryPackage) => pkg.responsibleWorker ?? pkg.heldBy;

function event(o: Order, text: string, actor: string | null) {
  db.events.push({ eventID: nextID("event"), orderID: o.orderID, time: now(), text, actor });
}

function audit(actor: string, action: string, id: number | string, newValue: unknown) {
  db.auditLog.push({ auditLogID: nextID("audit"), time: now(), actorUsername: actor, action, targetType: "PACKAGE", targetID: String(id), oldValue: null, newValue: newValue === null ? null : JSON.stringify(newValue), isTest: false });
}

/** An Admin changed the order behind an open page, so the next action says so (contract 5.6). */
function changedByAdmin(o: Order): ActionResult<never> | null {
  if (!o.adminStatus || o.adminStatus !== o.orderStatus) return null;
  return fail(`An Admin changed order ${o.orderReference} to ${statusLook(o.orderStatus).label}.`, { status: 409, code: "DELIVERY_ORDER_CHANGED" });
}

/** A client notice, in the shape the Client pages read (the same as the Client and Warehouse APIs write). */
function clientNotice(o: Order, type: "SHIPPED" | "DELIVERY_FAILED" | "DELIVERED", failure: string | null = null) {
  db.notifications.push({ notificationID: nextID("notification"), clientUserID: o.clientUserID, type, message: noticeMessage(type, failure), orderID: o.orderID, createdTime: now(), isRead: false });
}

function workerNotice(worker: string, o: Order, type: "DELIVERED" | "DELIVERY_FAILED", message: string) {
  db.delivery.notices.push({ notificationID: nextID("deliveryNotice"), recipient: worker, type, message, orderID: o.orderID, createdTime: now(), isRead: false });
}

/** The delivery details of an order as they were saved at a moment (the version used for a pickup or an attempt). */
function detailAt(o: Order, at: number | null) {
  const versions = db.deliveryDetails.filter((d) => d.orderID === o.orderID).sort((a, b) => a.version - b.version);
  return versions.filter((d) => at === null || d.createdTime <= at).at(-1) ?? versions.at(-1) ?? null;
}

const itemSummary = (o: Order) => itemsOf(o).map((i) => `${i.quantity} × ${productOf(i.productID).name}`).join(", ");

// ----- the workspace (GET /api/delivery/workspace) --------------------------------------------------------------------

function collectView(me: User): CollectPackage[] {
  return db.packages
    .filter((p) => p.assignedTo === me.username && p.location === "WAREHOUSE" && !p.emptied && waitsForCollection(orderOfID(p.orderID)))
    .sort((a, b) => a.readySince! - b.readySince! || a.packageID - b.packageID)
    .map((pkg) => {
      const o = orderOfID(pkg.orderID);
      return {
        id: String(pkg.packageID),
        qrCode: pkg.packageCode,
        orderReference: o.orderReference,
        status: o.orderStatus as CollectPackage["status"],
        itemCount: itemsOf(o).reduce((sum, i) => sum + i.quantity, 0),
        itemSummary: itemSummary(o),
        isRedelivery: o.orderStatus === "READY_FOR_REDELIVERY",
        readyAt: pkg.readySince!,
        assignedAt: pkg.assignedTime!,
      };
    });
}

function taskView(me: User): Task[] {
  return db.packages
    .filter((p) => p.heldBy === me.username && p.location === "DELIVERY")
    .map((pkg) => ({ pkg, o: orderOfID(pkg.orderID) }))
    .filter(({ o }) => o.orderStatus === "SHIPPED" || o.orderStatus === "OUT_FOR_DELIVERY" || o.orderStatus === "DELIVERY_FAILED")
    .sort((a, b) => a.pkg.packageID - b.pkg.packageID)
    .map(({ pkg, o }) => {
      const responsible = responsibleOf(pkg) === me.username;
      const attempt = activeAttemptOf(o);
      const mineActive = attempt && attempt.workerUsername === me.username ? attempt : null;
      const record = responsible && mineActive !== null && o.orderStatus === "OUT_FOR_DELIVERY";
      const detail = responsible ? detailAt(o, mineActive ? mineActive.startedTime : pickupTime(o)) : null;
      return {
        id: String(pkg.packageID),
        qrCode: pkg.packageCode,
        orderReference: o.orderReference,
        status: o.orderStatus as Task["status"],
        custody: "DELIVERY",
        recipientName: detail?.recipientName ?? null,
        phone: detail?.phone ?? null,
        address: detail?.address ?? null,
        products: itemsOf(o).map((i) => ({ sku: productOf(i.productID).SKU, name: productOf(i.productID).name, quantity: i.quantity })),
        attemptCount: db.attempts.filter((a) => a.orderID === o.orderID).length,
        activeAttemptId: mineActive ? String(mineActive.attemptID) : null,
        collectedAt: pickupTime(o) ?? o.createdTime,
        canStart: responsible && o.orderStatus === "SHIPPED",
        canDeliver: record,
        canFail: record,
        // Whoever has the package may bring it back, also after an Admin moved the delivery to another worker.
        canReturn: o.orderStatus === "SHIPPED" || o.orderStatus === "DELIVERY_FAILED",
      };
    });
}

function attemptView(me: User): Attempt[] {
  const kept = retainedIDs();
  return db.attempts
    .filter((a) => a.workerUsername === me.username && !kept.has(a.attemptID))
    .sort((a, b) => b.startedTime - a.startedTime || b.attemptID - a.attemptID)
    .slice(0, 300)
    .map((a) => {
      const o = orderOfID(a.orderID);
      const pkg = db.packages.find((p) => p.orderID === o.orderID);
      const active = a.endedTime === null && o.orderStatus === "OUT_FOR_DELIVERY" && pkg?.heldBy === me.username && pkg.location === "DELIVERY" && responsibleOf(pkg) === me.username;
      return {
        id: String(a.attemptID),
        packageId: pkg ? String(pkg.packageID) : "",
        orderReference: o.orderReference,
        workerName: me.username,
        startedAt: a.startedTime,
        endedAt: a.endedTime,
        outcome: a.endedTime === null ? "IN_PROGRESS" : (a.outcome ?? "FAILED"),
        reason: a.outcome === "FAILED" ? failureCode(a.reason) : null,
        note: a.note,
        proofs: db.delivery.proofs
          .filter((p) => p.attemptID === a.attemptID)
          .sort((x, y) => x.createdTime - y.createdTime || x.proofID - y.proofID)
          .map((p) => ({ id: String(p.proofID), type: p.type, createdAt: p.createdTime, url: active ? p.image : null })),
      };
    });
}

function returnView(me: User): ReturnRecord[] {
  return db.warehouse.returns
    .filter((r) => r.reportedBy === me.username)
    .sort((a, b) => b.reportedTime - a.reportedTime || b.returnID - a.returnID)
    .slice(0, 200)
    .map((r) => {
      const o = orderOfID(r.orderID);
      return {
        id: String(r.returnID),
        packageId: String(r.packageID),
        orderReference: o.orderReference,
        reason: r.reason,
        status: r.status,
        bringBack: o.orderStatus === "CANCELLED" && r.status === "AWAITING_WAREHOUSE" && packageByID(r.packageID)?.location === "DELIVERY",
        createdAt: r.reportedTime,
        receivedAt: r.receivedTime,
        result: r.result ?? null,
        recordedByAdmin: r.recordedByAdmin ?? false,
      };
    });
}

/** Deliveries that failed at least twice, while the worker has the package or handed it back last. */
function reviewView(me: User): Review[] {
  return db.orders
    .filter((o) => o.orderStatus === "DELIVERY_FAILED" || o.orderStatus === "AWAITING_WAREHOUSE")
    .map((o) => ({ o, pkg: db.packages.find((p) => p.orderID === o.orderID), failures: db.attempts.filter((a) => a.orderID === o.orderID && a.outcome === "FAILED") }))
    .filter(({ pkg, failures }) => {
      if (!pkg || failures.length < SETTINGS.reviewFailureCount) return false;
      const latestReturn = db.warehouse.returns.filter((r) => r.packageID === pkg.packageID).sort((a, b) => b.returnID - a.returnID)[0];
      return (pkg.location === "DELIVERY" && pkg.heldBy === me.username) || latestReturn?.reportedBy === me.username;
    })
    .map(({ o, pkg, failures }) => ({
      id: `FAILURES-${pkg!.packageID}`,
      type: "REPEATED_FAILURE" as const,
      title: "Repeated failures need review",
      reference: o.orderReference,
      createdAt: Math.max(...failures.map((f) => f.endedTime ?? 0)),
      message: `${failures.length} failed attempts need Admin review.`,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** DeliveryDecisions.items(true): the Plan B decisions of the Delivery team, as the full version reports them. */
const DECISIONS: Decision[] = [
  ["U-01", "Deployment and recovery", "PLACE_HOLDER", "Cloud hosting and automated backups are team integrations."],
  ["U-02", "Repeatable acceptance tests", "PARTIAL_PLACE_HOLDER", "Run the flows with local test data. Team acceptance and load tests are pending."],
  ["U-03", "API contracts and automated checks", "PARTIAL_PLACE_HOLDER", "The shared login and Delivery endpoints can be reviewed and tested together."],
  ["U-04", "Presentation evidence", "PLACE_HOLDER", "Use the local app and its test results for the team demonstration."],
  ["U-05", "Shared application and database", "LOCAL_IMPLEMENTATION", "Java 21 and Spring Boot serve HTML, CSS and JavaScript. Delivery uses shared PostgreSQL."],
  ["U-06", "Return inspection and stock", "LOCAL_IMPLEMENTATION", "Warehouse checks the return, restores the good units, and records broken or missing units."],
  ["U-07", "Re-verification after a stock issue", "PLACE_HOLDER", "Place holder: Warehouse provides packing revisions and clearance after repair."],
  ["U-08", "Client corrections and redelivery", "LOCAL_IMPLEMENTATION", "Warehouse can make a returned order ready for redelivery. The client can correct its delivery details."],
  ["U-09", "Private proof and retention", "PARTIAL_PLACE_HOLDER", "The full version keeps proofs in private local storage. Cloud storage is a Place holder."],
  ["U-10", "Assigned packages and collection", "LOCAL_IMPLEMENTATION", "Packing assigns each package. Its worker collects it using the package ID or QR."],
  ["U-11", "Access and physical custody", "PARTIAL_PLACE_HOLDER", "Shared roles protect Delivery. A change in responsibility alone does not move stock."],
  ["U-12", "Repeated delivery failures", "LOCAL_IMPLEMENTATION", "Repeated failures are flagged while Delivery holds the package or Warehouse is due to check it."],
  ["U-13", "Versioned delivery details", "PARTIAL_PLACE_HOLDER", "The full version saves the address version used. The Client address book is a Place holder."],
  ["U-14", "Delivery dashboard and filters", "LOCAL_IMPLEMENTATION", "The dashboard and history show each worker's authorized records."],
  ["U-15", "Refund outcome", "PLACE_HOLDER", "Place holder: Admin and the payment owner confirm the provider's refund result."],
  ["U-16", "Payment eligibility", "PARTIAL_PLACE_HOLDER", "The full version checks the shared payment status before pickup. Delivery does not collect card data."],
].map(([id, choice, status, reason]) => ({ id, plan: "B", choice, status: status as Decision["status"], reason }));

const INTEGRATIONS: Integration[] = [
  { id: "auth", name: "Shared sign-in", status: "CONNECTED", detail: "Delivery uses the shared LMS session and role checks." },
  { id: "database", name: "Shared PostgreSQL", status: "CONNECTED", detail: "Delivery saves its workflow in the shared tables." },
  { id: "workflow", name: "Warehouse, Client and Admin handoffs", status: "CONNECTED", detail: "Packing, collection, returns and customer notices use the shared order." },
];

/** D2 GET /api/delivery/workspace: everything the Delivery pages show for the worker who is logged in. */
export function readWorkspace(): Promise<ActionResult<Workspace>> {
  if (DELIVERY_LIVE) return liveDelivery.readWorkspace();
  return read((me) => {
    assignWaitingPackages(db, now());
    const toCollect = collectView(me);
    const tasks = taskView(me);
    const returns = returnView(me);
    const reviews = reviewView(me);
    const notifications: Notice[] = db.delivery.notices
      .filter((n) => n.recipient === me.username)
      .sort((a, b) => b.createdTime - a.createdTime || b.notificationID - a.notificationID)
      .slice(0, 100)
      .map((n) => ({ id: String(n.notificationID), type: n.type, message: n.message, createdAt: n.createdTime, read: n.isRead }));
    const mine = db.attempts.filter((a) => a.workerUsername === me.username);
    const check = db.delivery.retentionCheck;
    return ok("", {
      user: { id: String(me.userID), username: me.username, displayName: me.username, role: me.role },
      mode: "integration",
      capabilities: { pickup: true, attempts: true, returns: true, proofs: true },
      stats: {
        toCollect: toCollect.length,
        inTransit: tasks.filter((t) => t.status !== "DELIVERY_FAILED").length,
        deliveredToday: mine.filter((a) => a.outcome === "DELIVERED" && (a.endedTime ?? 0) >= startOfToday()).length,
        pendingReturns: returns.filter((r) => r.status === "AWAITING_WAREHOUSE").length,
        failedAttempts: mine.filter((a) => a.outcome === "FAILED").length,
      },
      toCollect,
      tasks,
      attempts: attemptView(me),
      returns,
      notifications,
      reviews,
      reviewQueue: reviews,
      retainedSummaries: db.delivery.retained
        .filter((r) => r.worker === me.username)
        .sort((a, b) => b.eventTime - a.eventTime)
        .map((r) => ({ packageId: String(r.packageID), orderReference: orderOfID(packageByID(r.packageID)!.orderID).orderReference, outcome: r.outcome, eventAt: r.eventTime, detailExpired: true })),
      decisions: DECISIONS,
      settings: SETTINGS,
      storageHealth: { privateLocalStorage: true, cloudConnector: "Place holder", lastCleanupAt: check?.time ?? null, lastError: check && !check.ok ? "The last retention check did not finish." : null },
      integrations: INTEGRATIONS,
    });
  });
}

// ----- collecting a package ------------------------------------------------------------------------------------------

/** D1 POST /api/delivery/packages/collect { code, requestId }: the package QR or the package ID. The package leaves the warehouse. */
export function collectPackage(code: string, requestId: string): Promise<ActionResult<CollectAnswer>> {
  if (DELIVERY_LIVE) return liveDelivery.collectPackage(code, requestId);
  return change((me) => {
    const text = (code ?? "").trim();
    if (!text) return bad("Enter code.");
    if (text.length > 160) return bad("Invalid code.");
    return command(me, "COLLECT", "PACKAGE", requestId, { code: text }, () => {
      assignWaitingPackages(db, now());
      const pkg = db.packages.find((p) => p.packageCode === text) ?? (/^\d+$/.test(text) ? packageByID(Number(text)) : undefined);
      if (!pkg) return fail<CollectAnswer>("No package has this code.", { status: 404, code: "DELIVERY_PACKAGE_NOT_FOUND" });
      const o = orderOfID(pkg.orderID);
      if (pkg.heldBy === me.username) return fail<CollectAnswer>("You already collected this package.", { status: 409, code: "DELIVERY_PACKAGE_COLLECTED" });
      if (pkg.heldBy || (pkg.assignedTo && pkg.assignedTo !== me.username)) return fail<CollectAnswer>("This package is assigned to another Delivery Worker.", { status: 403, code: "DELIVERY_PACKAGE_NOT_YOURS" });
      if (pkg.location !== "WAREHOUSE" || pkg.emptied || pkg.assignedTo !== me.username || !waitsForCollection(o)) return fail<CollectAnswer>("This package is not ready for collection.", { status: 409, code: "DELIVERY_PACKAGE_NOT_READY" });
      if (!db.payments.some((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED" && p.amount > 0)) return conflict("Warehouse must reconcile the payment and held reservations before pickup.");
      collect(db, pkg, me.username, now());
      audit(me.username, "DELIVERY_COLLECT_PACKAGE", pkg.packageID, { status: "SHIPPED" });
      return ok(`Package ${pkg.packageID} is collected.`, { packageId: String(pkg.packageID), orderReference: o.orderReference });
    });
  });
}

// ----- attempts and proof (DeliveryAttemptController, DeliveryAttemptService) ---------------------------------------

/** The package in the worker's hands, or the refusal of heldPackage. */
function heldPackage(me: User, packageId: string) {
  const pkg = packageByID(packageId);
  if (!pkg) return missing("Package not found.");
  if (pkg.location === "DELIVERY" && pkg.heldBy === me.username) return pkg;
  const o = orderOfID(pkg.orderID);
  return (o.adminTookFrom === me.username ? changedByAdmin(o) : null) ?? denied();
}

/** The attempt on the way for this package, checked as currentPickup and checkedAttempt do. */
function checkedAttempt(me: User, pkg: DeliveryPackage) {
  const o = orderOfID(pkg.orderID);
  if (responsibleOf(pkg) !== me.username) return changedByAdmin(o) ?? denied();
  if (o.orderStatus !== "OUT_FOR_DELIVERY") return changedByAdmin(o) ?? conflict("Start the current delivery before submitting proof or an outcome.");
  const attempt = activeAttemptOf(o);
  if (!attempt) return changedByAdmin(o) ?? conflict("No current delivery attempt is active.");
  if (attempt.workerUsername !== me.username) return changedByAdmin(o) ?? denied();
  return attempt;
}

/** POST /api/delivery/packages/{id}/start { requestId }: this order only goes from Shipped to Out for delivery. */
export function startDelivery(packageId: string, requestId: string): Promise<ActionResult<{ attemptId: string }>> {
  if (DELIVERY_LIVE) return liveDelivery.startDelivery(packageId, requestId);
  return change((me) =>
    command(me, "START", String(packageId), requestId, {}, () => {
      const pkg = heldPackage(me, packageId);
      if ("ok" in pkg) return pkg as ActionResult<never>;
      const o = orderOfID(pkg.orderID);
      if (o.orderStatus !== "SHIPPED") return changedByAdmin(o) ?? conflict("Collect this package before starting delivery.");
      if (responsibleOf(pkg) !== me.username) return changedByAdmin(o) ?? denied();
      const attemptID = nextID("attempt");
      db.attempts.push({ attemptID, orderID: o.orderID, workerUsername: me.username, startedTime: now(), endedTime: null, outcome: null, reason: null, note: null });
      event(o, `Delivery attempt started by ${me.username}.`, null);
      o.orderStatus = "OUT_FOR_DELIVERY";
      audit(me.username, "START_DELIVERY", pkg.packageID, { attemptId: String(attemptID), outcome: "IN_PROGRESS" });
      return ok("Delivery started for this order only.", { attemptId: String(attemptID) });
    }),
  );
}

function readAsDataAddress(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** A short fingerprint of a picture, so the same picture with the same request ID is the same change. */
function fingerprint(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return `${text.length}:${h.toString(16)}`;
}

/** POST /api/delivery/packages/{id}/proofs (multipart: type, file, requestId): saves one signature or photo. */
export async function uploadProof(packageId: string, type: ProofType, file: Blob, requestId: string): Promise<ActionResult<{ id: string; type: ProofType; url: string }>> {
  if (DELIVERY_LIVE) return liveDelivery.uploadProof(packageId, type, file, requestId);
  if (type !== "SIGNATURE" && type !== "PHOTO") return respond(bad("Choose Photo or Signature."));
  if (file.size === 0 || file.size > SETTINGS.photoLimitBytes) return respond(bad("Choose a non-empty image no larger than 5 MB."));
  if (!IMAGE_TYPES.includes(file.type)) return respond(bad("Choose a valid PNG or JPEG image."));
  let image: string;
  try {
    image = await readAsDataAddress(file);
  } catch {
    return respond(bad("The image could not be read. Try again."));
  }
  return change(
    (me) =>
      command(me, "PROOF", String(packageId), requestId, { type, sha256: fingerprint(image) }, () => {
        const pkg = heldPackage(me, packageId);
        if ("ok" in pkg) return pkg as ActionResult<never>;
        const attempt = checkedAttempt(me, pkg);
        if ("ok" in attempt) return attempt as ActionResult<never>;
        if (db.delivery.proofs.filter((p) => p.attemptID === attempt.attemptID).length >= 10) return bad("This attempt already has enough saved images. Use a saved proof.");
        const row: ProofRow = { proofID: nextID("proof"), attemptID: attempt.attemptID, type, createdTime: now(), image, usedForOutcome: false };
        db.delivery.proofs.push(row);
        return ok("Proof saved.", { id: String(row.proofID), type, url: image });
      }),
    420,
  );
}

/** D4 POST /api/delivery/packages/{id}/outcome { outcome, reason, note, proofIds, requestId }: Delivered or Failed. */
export function recordOutcome(packageId: string, input: { outcome: "DELIVERED" | "FAILED"; reason: string | null; note: string | null; proofIds: string[] }, requestId: string): Promise<ActionResult> {
  if (DELIVERY_LIVE) return liveDelivery.recordOutcome(packageId, input, requestId);
  return change((me) =>
    command(me, "OUTCOME", String(packageId), requestId, input, () => {
      const pkg = heldPackage(me, packageId);
      if ("ok" in pkg) return pkg;
      const attempt = checkedAttempt(me, pkg);
      if ("ok" in attempt) return attempt;
      const o = orderOfID(pkg.orderID);
      const time = now();
      if (input.outcome === "DELIVERED") {
        const ids = input.proofIds ?? [];
        if (ids.length === 0 || ids.length > 10) return bad("Select at least one saved proof.");
        if (new Set(ids).size !== ids.length) return bad("Select a valid set of saved proofs.");
        const chosen = db.delivery.proofs.filter((p) => p.attemptID === attempt.attemptID && ids.includes(String(p.proofID)));
        if (chosen.length !== ids.length) return bad("A selected proof is unavailable. Save a new proof before completing delivery.");
        chosen.forEach((p) => (p.usedForOutcome = true));
        attempt.endedTime = time;
        attempt.outcome = "DELIVERED";
        o.orderStatus = "DELIVERED";
        pkg.heldBy = null;
        event(o, "Delivery attempt ended: Delivered.", null);
        clientNotice(o, "DELIVERED");
        workerNotice(me.username, o, "DELIVERED", `The delivery of order ${o.orderReference} is completed.`);
        audit(me.username, "DELIVERY_OUTCOME", pkg.packageID, { attemptId: String(attempt.attemptID), outcome: "DELIVERED" });
        return ok("Delivery completed with saved proof.");
      }
      if (input.outcome !== "FAILED") return bad("Choose Delivered or Failed.");
      const reason = (input.reason ?? "").trim();
      const note = (input.note ?? "").trim();
      if (!FAILURE_REASONS.includes(reason as FailureReason)) return bad("Choose a delivery failure reason.");
      if (note.length > 600) return bad("Invalid note.");
      if (reason === "OTHER" && !note) return bad("Add a note for Other.");
      const words = FAILURE_WORDS[reason];
      attempt.endedTime = time;
      attempt.outcome = "FAILED";
      attempt.reason = words;
      attempt.note = note || null;
      o.orderStatus = "DELIVERY_FAILED";
      event(o, `Delivery attempt ended: Failed. Reason: ${words}.`, null);
      clientNotice(o, "DELIVERY_FAILED", reason);
      workerNotice(me.username, o, "DELIVERY_FAILED", `The failed delivery of order ${o.orderReference} is saved: ${words.toLowerCase()}.`);
      audit(me.username, "DELIVERY_OUTCOME", pkg.packageID, { attemptId: String(attempt.attemptID), outcome: "FAILED" });
      return ok("Failed attempt saved. Hand the package back to the warehouse.");
    }),
  );
}

// ----- handing a package back ------------------------------------------------------------------------------------------

/** D3 POST /api/delivery/packages/{id}/return { reason, requestId }: the order waits for the Warehouse; the worker keeps the package. */
export function reportReturn(packageId: string, reason: string, requestId: string): Promise<ActionResult<{ returnId: string }>> {
  if (DELIVERY_LIVE) return liveDelivery.reportReturn(packageId, reason, requestId);
  return change((me) => {
    const words = (reason ?? "").trim();
    if (!words) return bad("Enter reason.");
    if (words.length > 600) return bad("Invalid reason.");
    return command(me, "RETURN", String(packageId), requestId, { reason: words }, () => {
      const pkg = heldPackage(me, packageId);
      if ("ok" in pkg) return pkg as ActionResult<never>;
      const o = orderOfID(pkg.orderID);
      if (o.orderStatus === "AWAITING_WAREHOUSE") return changedByAdmin(o) ?? conflict("This pickup already has a return report.");
      if (o.orderStatus !== "SHIPPED" && o.orderStatus !== "DELIVERY_FAILED") return changedByAdmin(o) ?? conflict("Finish the active delivery attempt before reporting a return.");
      const { returnID } = handBack(db, o, me.username, words, now());
      audit(me.username, "DELIVERY_RETURN_REPORTED", pkg.packageID, { returnId: returnID, status: "AWAITING_WAREHOUSE" });
      return ok("The package is on its way back. You stay responsible until the Warehouse checks it.", { returnId: String(returnID) });
    });
  });
}

export const deliveryRules = { itemsOf, orderOfID, event };
