// The stand-in Delivery API. Each function is one Spring Boot endpoint of the Delivery Worker (method and path in
// its comment, from DeliveryWorkspaceController, DeliveryPickupController, DeliveryAttemptController and
// DeliveryReturnController), answers with the same fields (api/types.ts), and follows the same rules
// (DeliveryWorkspaceService, DeliveryFullWorkspaceData, DeliveryPickupService, DeliveryAttemptService,
// DeliveryReturnService, DeliveryCommands). Every change carries a request ID: the same ID with the same body answers
// with the saved result, so a retried change is recorded once. Pages never touch the sample world directly.
//
// Every agreed Delivery function of PROJECT_DETAILS has a live endpoint, so this file has no GAP part; what the
// live backend does not have (marking a notification as read) is not built (migration Part 4).

import { commit, db, nextID, respond } from "../../sample/store";
import type { DeliveryPackage, Order, OrderItem, Product, User } from "../../sample/types";
import { assignOpenLists, FAILURE_WORDS, holdReasonOf, lastActivityOf, listOwner, notReadyForList, touchList, type ProofRow } from "../../sample/deliveryWorld";
import { failureCode, noticeMessage } from "../../sample/clientWorld";
import { listCodeFor } from "../../sample/warehouseWorld";
import { restartSessionTimer } from "../../shared/session";
import { now, startOfToday } from "../../shared/lib/clock";
import { TIME } from "../../shared/lib/format";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { DELIVERY_LIVE } from "../../shared/liveMode";
import { liveDelivery } from "./live";
import { ANSWER_LOST } from "./types";
import type {
  Attempt,
  Decision,
  FailureReason,
  FollowUp,
  Integration,
  ListPackage,
  Notice,
  PickupListView,
  ProblemReason,
  ProofType,
  ReturnRecord,
  Review,
  Task,
  Workspace,
} from "./types";

// ----- settings of the backend (DeliveryWorkspaceService.readWorkspace "settings") --------------------------------

export const SETTINGS = { photoLimitBytes: 5_242_880, staleClaimMinutes: 30, reviewFailureCount: 2, reminderDays: 3, finalReviewDays: 7 };
const PROBLEM_REASONS: ProblemReason[] = ["VEHICLE_FULL", "PACKAGING_DAMAGED", "GOODS_DAMAGED", "OTHER"];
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
  const result = "refusal" in g ? (g.refusal as ActionResult<T>) : work(g.user);
  commit();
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
const returnWaiting = (pkg: DeliveryPackage) => db.warehouse.returns.some((r) => r.packageID === pkg.packageID && r.status === "AWAITING_WAREHOUSE");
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

function listView(me: User): PickupListView[] {
  const time = now();
  return db.warehouse.lists
    .filter((l) => l.claimedBy === me.username || (l.status === "OPEN" && l.claimedBy === null && listOwner(db, l.pickupListID) === me.username))
    .sort((a, b) => b.createdTime - a.createdTime || a.pickupListID - b.pickupListID)
    .map((l) => {
      const assignment = db.delivery.assignments.find((a) => a.pickupListID === l.pickupListID);
      const activity = lastActivityOf(db, l.pickupListID);
      const packages: ListPackage[] = db.warehouse.listItems
        .filter((i) => i.pickupListID === l.pickupListID)
        .sort((a, b) => a.packageID - b.packageID)
        .map((i) => {
          const pkg = packageByID(i.packageID)!;
          const o = orderOfID(pkg.orderID);
          return {
            id: String(pkg.packageID),
            qrCode: pkg.packageCode,
            orderReference: o.orderReference,
            status: o.orderStatus,
            itemSummary: itemSummary(o),
            collectionOutcome: i.outcome,
            cannotCollectReason: i.cannotCollectReason,
            holdReason: holdReasonOf(db, pkg.packageID),
          };
        });
      const userID = (name: string | null | undefined) => (name ? String(db.users.find((u) => u.username === name)?.userID ?? "") : null);
      return {
        id: String(l.pickupListID),
        qrCode: l.listCode,
        status: l.status,
        createdAt: l.createdTime,
        assignedTo: userID(assignment?.assignedTo),
        claimedBy: userID(l.claimedBy),
        claimedAt: l.claimedTime,
        stale: l.claimedBy !== null && l.status !== "CLOSED" && activity !== null && activity < time - SETTINGS.staleClaimMinutes * TIME.MINUTE,
        packages,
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
      const pending = returnWaiting(pkg);
      const hold = holdReasonOf(db, pkg.packageID);
      const allowed = responsible && !pending && !hold;
      const attempt = activeAttemptOf(o);
      const mineActive = attempt && attempt.workerUsername === me.username ? attempt : null;
      const record = allowed && mineActive !== null && o.orderStatus === "OUT_FOR_DELIVERY";
      const detail = responsible ? detailAt(o, mineActive ? mineActive.startedTime : pickupTime(o)) : null;
      const attempts = db.attempts.filter((a) => a.orderID === o.orderID).length;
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
        attemptCount: attempts,
        activeAttemptId: mineActive ? String(mineActive.attemptID) : null,
        returnPending: pending,
        canStart: allowed && o.orderStatus === "SHIPPED",
        canDeliver: record,
        canFail: record,
        canReturn: allowed && (o.orderStatus === "SHIPPED" || o.orderStatus === "DELIVERY_FAILED"),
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

function followUpOf(r: (typeof db.warehouse.returns)[number]): FollowUp | null {
  const latest = db.warehouse.returns.filter((x) => x.packageID === r.packageID).sort((a, b) => b.returnID - a.returnID)[0];
  if (latest !== r || r.status !== "RECEIVED") return null;
  const o = orderOfID(r.orderID);
  if (o.orderStatus === "CANCELLED" || o.orderStatus === "READY_FOR_REDELIVERY") return o.orderStatus;
  const caseOpen = db.shortageCases.some((c) => c.orderID === o.orderID && (c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK"));
  if (holdReasonOf(db, r.packageID) || caseOpen) return "ON_HOLD";
  if (!r.failedAttempt || o.orderStatus !== "DELIVERY_FAILED") return null;
  const instruction = db.instructions
    .filter((i) => i.orderID === o.orderID && (i.instructionStatus === "PENDING" || i.instructionStatus === "APPROVED") && i.submittedTime >= (r.receivedTime ?? 0))
    .sort((a, b) => b.submittedTime - a.submittedTime)[0];
  if (!instruction) return "AWAITING_CLIENT_INSTRUCTION";
  return instruction.instructionStatus === "PENDING" ? "AWAITING_ADMIN_APPROVAL" : null;
}

function returnView(me: User): ReturnRecord[] {
  return db.warehouse.returns
    .filter((r) => r.reportedBy === me.username)
    .sort((a, b) => b.reportedTime - a.reportedTime || b.returnID - a.returnID)
    .slice(0, 200)
    .map((r) => {
      const followUp = followUpOf(r);
      return {
        id: String(r.returnID),
        packageId: String(r.packageID),
        orderReference: orderOfID(r.orderID).orderReference,
        reason: r.reason,
        status: r.status,
        createdAt: r.reportedTime,
        receivedAt: r.receivedTime,
        condition: r.status === "RECEIVED" ? (r.packaging === "DAMAGED" || r.discrepancy ? "DAMAGED" : "INTACT") : null,
        awaitingInstruction: followUp === "AWAITING_CLIENT_INSTRUCTION",
        followUpStatus: followUp,
      };
    });
}

function reviewView(me: User, lists: PickupListView[], returns: ReturnRecord[]): Review[] {
  const out: Review[] = [];
  for (const list of lists) {
    if (list.stale) out.push({ id: `STALE-${list.id}`, type: "STALE_CLAIM", title: "Stale pickup confirmation", reference: list.qrCode, createdAt: list.claimedAt, message: "Warehouse or Admin must review the list before releasing uncollected packages." });
  }
  const repeated = db.orders
    .filter((o) => o.orderStatus === "DELIVERY_FAILED")
    .map((o) => ({ o, pkg: db.packages.find((p) => p.orderID === o.orderID), failures: db.attempts.filter((a) => a.orderID === o.orderID && a.outcome === "FAILED") }))
    .filter(({ pkg, failures }) => {
      if (!pkg || failures.length < SETTINGS.reviewFailureCount) return false;
      const latestReturn = db.warehouse.returns.filter((r) => r.packageID === pkg.packageID).sort((a, b) => b.returnID - a.returnID)[0];
      return (pkg.location === "DELIVERY" && pkg.heldBy === me.username) || latestReturn?.reportedBy === me.username;
    })
    .map(({ o, failures }) => ({ o, failures, last: Math.max(...failures.map((f) => f.endedTime ?? 0)) }))
    .sort((a, b) => b.last - a.last);
  for (const { o, failures, last } of repeated) {
    out.push({ id: `FAILURES-${o.orderID}`, type: "REPEATED_FAILURE", title: "Repeated failures need review", reference: o.orderReference, createdAt: last, message: `${failures.length} failed attempts need Admin review.` });
  }
  for (const r of returns) {
    if (r.followUpStatus !== "AWAITING_CLIENT_INSTRUCTION" || r.receivedAt === null) continue;
    const days = Math.floor((now() - r.receivedAt) / TIME.DAY);
    if (days < SETTINGS.reminderDays) continue;
    const final = days >= SETTINGS.finalReviewDays;
    out.push({ id: `RESPONSE-${r.id}`, type: final ? "FINAL_REVIEW" : "CLIENT_REMINDER", title: final ? "Final response review" : "Client response reminder", reference: r.orderReference, createdAt: r.receivedAt, message: "Place holder: the responsible role reviews this return." });
  }
  return out;
}

/** DeliveryDecisions.items(true): the Plan B decisions of the Delivery team, as the full version reports them. */
const DECISIONS: Decision[] = [
  ["U-01", "Deployment and recovery", "PLACE_HOLDER", "Cloud hosting and automated backups are team integrations."],
  ["U-02", "Repeatable acceptance tests", "PARTIAL_PLACE_HOLDER", "Run the flows with local test data. Team acceptance and load tests are pending."],
  ["U-03", "API contracts and automated checks", "PARTIAL_PLACE_HOLDER", "The shared login and Delivery endpoints can be reviewed and tested together."],
  ["U-04", "Presentation evidence", "PLACE_HOLDER", "Use the local app and its test results for the team demonstration."],
  ["U-05", "Shared application and database", "LOCAL_IMPLEMENTATION", "Java 21 and Spring Boot serve HTML, CSS and JavaScript. Delivery uses shared PostgreSQL."],
  ["U-06", "Return discrepancies and unavailable stock", "LOCAL_IMPLEMENTATION", "The full version records actual returned quantities and excludes damaged stock from sale."],
  ["U-07", "Re-verification after a stock issue", "PLACE_HOLDER", "Place holder: Warehouse provides packing revisions and clearance after repair."],
  ["U-08", "Versioned client instructions", "PARTIAL_PLACE_HOLDER", "The full version tests instructions tied to a return. The Client integration is pending."],
  ["U-09", "Private proof and retention", "PARTIAL_PLACE_HOLDER", "The full version keeps proofs in private local storage. Cloud storage is a Place holder."],
  ["U-10", "Assigned lists and supervised recovery", "LOCAL_IMPLEMENTATION", "The full version assigns each list to one worker, who confirms it at the warehouse."],
  ["U-11", "Access and physical custody", "PARTIAL_PLACE_HOLDER", "Shared roles protect Delivery. A change in responsibility alone does not move stock."],
  ["U-12", "Review and response reminders", "PARTIAL_PLACE_HOLDER", "The full version flags reviews. Simulated approvals apply only to marked fixtures."],
  ["U-13", "Versioned delivery details", "PARTIAL_PLACE_HOLDER", "The full version saves the address version used. The Client address book is a Place holder."],
  ["U-14", "Delivery dashboard and filters", "LOCAL_IMPLEMENTATION", "The dashboard and history show each worker's authorized records."],
  ["U-15", "Refund outcome", "PLACE_HOLDER", "Place holder: Admin and the payment owner confirm the provider's refund result."],
  ["U-16", "Payment eligibility", "PARTIAL_PLACE_HOLDER", "The full version checks the shared payment status before pickup. Delivery does not collect card data."],
].map(([id, choice, status, reason]) => ({ id, plan: "B", choice, status: status as Decision["status"], reason }));

const INTEGRATIONS: Integration[] = [
  { id: "auth", name: "Shared sign-in", status: "CONNECTED", detail: "Delivery uses the shared LMS session and role checks." },
  { id: "database", name: "Shared PostgreSQL", status: "CONNECTED", detail: "Delivery saves its workflow in the shared tables." },
  { id: "workflow", name: "Warehouse, Client and Admin handoffs", status: "PLACE_HOLDER", detail: "Place holder: connect the handoff through the responsible role." },
];

/** GET /api/delivery/workspace: everything the Delivery pages show for the worker who is logged in. */
export function readWorkspace(): Promise<ActionResult<Workspace>> {
  if (DELIVERY_LIVE) return liveDelivery.readWorkspace();
  return read((me) => {
    assignOpenLists(db, now());
    const pickupLists = listView(me);
    const tasks = taskView(me);
    const attempts = attemptView(me);
    const returns = returnView(me);
    const reviews = reviewView(me, pickupLists, returns);
    const notifications: Notice[] = db.delivery.notices
      .filter((n) => n.recipient === me.username)
      .sort((a, b) => b.createdTime - a.createdTime || b.notificationID - a.notificationID)
      .slice(0, 100)
      .map((n) => ({ id: String(n.notificationID), type: n.type, message: n.message, createdAt: n.createdTime, read: n.isRead }));
    const deliveredToday = db.attempts.filter((a) => a.workerUsername === me.username && a.outcome === "DELIVERED" && (a.endedTime ?? 0) >= startOfToday()).length;
    const check = db.delivery.retentionCheck;
    return ok("", {
      user: { id: String(me.userID), username: me.username, displayName: me.username, role: me.role },
      mode: "integration",
      capabilities: { pickup: true, attempts: true, returns: true, proofs: true },
      stats: {
        readyLists: pickupLists.filter((l) => l.status === "OPEN").length,
        inTransit: tasks.filter((t) => t.status === "SHIPPED" || t.status === "OUT_FOR_DELIVERY").length,
        deliveredToday,
        pendingReturns: tasks.filter((t) => t.returnPending).length,
        failedAttempts: db.attempts.filter((a) => a.workerUsername === me.username && a.outcome === "FAILED").length,
      },
      pickupLists,
      tasks,
      attempts,
      returns,
      notifications,
      reviews,
      reviewQueue: reviews,
      retainedSummaries: db.delivery.retained
        .filter((r) => r.worker === me.username)
        .sort((a, b) => b.eventTime - a.eventTime)
        .map((r) => {
          const pkg = packageByID(r.packageID)!;
          return { packageId: String(r.packageID), orderReference: orderOfID(pkg.orderID).orderReference, outcome: r.outcome, eventAt: r.eventTime, detailExpired: true };
        }),
      decisions: DECISIONS,
      settings: SETTINGS,
      storageHealth: { privateLocalStorage: true, cloudConnector: "Place holder", lastCleanupAt: check?.time ?? null, lastError: check && !check.ok ? "The last retention check did not finish." : null },
      integrations: INTEGRATIONS,
    });
  });
}

// ----- pickup (DeliveryPickupController, DeliveryPickupService) ---------------------------------------------------------

/** The list a worker may collect on: claimed by the worker and not closed. */
function collectorList(me: User, listId: string) {
  const list = db.warehouse.lists.find((l) => String(l.pickupListID) === String(listId));
  if (!list) return missing("Pickup list not found.");
  if (list.claimedBy !== me.username) return denied();
  if (list.status === "CLOSED") return conflict("This pickup list is closed.");
  return list;
}

/** POST /api/delivery/pickup-lists/claim { qrCode, requestId }: the worker confirms the list assigned to them. */
export function claimList(qrCode: string, requestId: string): Promise<ActionResult> {
  if (DELIVERY_LIVE) return liveDelivery.claimList(qrCode, requestId);
  return change((me) => {
    const qr = (qrCode ?? "").trim();
    if (!qr) return bad("Enter qrCode.");
    if (qr.length > 160) return bad("Invalid qrCode.");
    return command(me, "CLAIM", qr, requestId, { qrCode: qr }, () => {
      assignOpenLists(db, now());
      const list = db.warehouse.lists.find((l) => l.listCode === qr);
      if (!list) return missing("Pickup list not found.");
      if (listOwner(db, list.pickupListID) !== me.username) return denied();
      if (list.status === "CLOSED") return conflict("This pickup list is closed.");
      if (list.claimedBy) return ok("Your pickup list is ready to continue.");
      const time = now();
      list.status = "CLAIMED";
      list.claimedBy = me.username;
      list.claimedTime = time;
      const base = db.pickupLists.find((l) => l.pickupListID === list.pickupListID);
      if (base) {
        base.status = "CLAIMED";
        base.claimedBy = me.username;
      }
      touchList(db, list.pickupListID, time);
      audit(me.username, "DELIVERY_CONFIRM_PICKUP_LIST", list.pickupListID, null);
      return ok("Pickup list confirmed. Scan each package to record actual collection.");
    });
  });
}

/** POST /api/delivery/pickup-lists/{listId}/collect { packageQrCode, requestId }: one package leaves the warehouse. */
export function collectPackage(listId: string, packageQrCode: string, requestId: string): Promise<ActionResult> {
  if (DELIVERY_LIVE) return liveDelivery.collectPackage(listId, packageQrCode, requestId);
  return change((me) => {
    const qr = (packageQrCode ?? "").trim();
    if (!qr) return bad("Enter packageQrCode.");
    if (qr.length > 160) return bad("Invalid packageQrCode.");
    return command(me, "COLLECT", String(listId), requestId, { packageQrCode: qr }, () => {
      const list = collectorList(me, listId);
      if ("ok" in list) return list;
      const item = db.warehouse.listItems.find((i) => i.pickupListID === list.pickupListID && packageByID(i.packageID)?.packageCode === qr);
      if (!item) return missing("Package QR code not found in this pickup list.");
      if (item.outcome !== "PENDING") return conflict("This package has already been handled on this list.");
      const pkg = packageByID(item.packageID)!;
      const o = orderOfID(pkg.orderID);
      if ((o.orderStatus !== "READY_FOR_PICKUP" && o.orderStatus !== "READY_FOR_REDELIVERY") || pkg.location !== "WAREHOUSE" || pkg.heldBy !== null || holdReasonOf(db, pkg.packageID) || returnWaiting(pkg))
        return conflict("This package is not ready for pickup.");
      if (!db.payments.some((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED" && p.amount > 0)) return conflict("Warehouse must reconcile the payment and held reservations before pickup.");
      const time = now();
      item.outcome = "COLLECTED";
      item.outcomeTime = time;
      item.outcomeBy = me.username;
      pkg.location = "DELIVERY";
      pkg.heldBy = me.username;
      // A new pickup makes its collector the responsible worker (an earlier reassignment ended with the return).
      pkg.responsibleWorker = me.username;
      // Accepted pickup reduces physical and reserved stock together (PROJECT_DETAILS 6.1, one PICKUP movement).
      for (const i of itemsOf(o)) {
        const p = productOf(i.productID);
        p.physicalStock = Math.max(0, p.physicalStock - i.quantity);
        p.reservedStock = Math.max(0, p.reservedStock - i.quantity);
      }
      event(o, "Package event: Picked up.", me.username);
      clientNotice(o, "SHIPPED");
      o.orderStatus = "SHIPPED";
      touchList(db, list.pickupListID, time);
      audit(me.username, "DELIVERY_COLLECT_PACKAGE", pkg.packageID, { status: "SHIPPED" });
      return ok("Package collected and stock movement saved.");
    });
  });
}

/** POST /api/delivery/pickup-lists/{listId}/cannot-collect { packageId, reason, note, requestId }. */
export function cannotCollect(listId: string, input: { packageId: string; reason: string; note: string }, requestId: string): Promise<ActionResult> {
  if (DELIVERY_LIVE) return liveDelivery.cannotCollect(listId, input, requestId);
  return change((me) => {
    const reason = (input.reason ?? "").trim();
    const note = (input.note ?? "").trim();
    if (!PROBLEM_REASONS.includes(reason as ProblemReason)) return bad("Choose a collection problem reason.");
    if (note.length > 600) return bad("Invalid note.");
    if (reason === "OTHER" && !note) return bad("Add a note for Other.");
    return command(me, "CANNOT_COLLECT", String(listId), requestId, { packageId: input.packageId, reason, note }, () => {
      const list = collectorList(me, listId);
      if ("ok" in list) return list;
      const item = db.warehouse.listItems.find((i) => i.pickupListID === list.pickupListID && String(i.packageID) === String(input.packageId));
      if (!item) return missing("This package does not belong to this pickup list.");
      if (item.outcome !== "PENDING") return conflict("This package has already been handled on this list.");
      const pkg = packageByID(item.packageID)!;
      if (pkg.location !== "WAREHOUSE" || pkg.heldBy !== null) return conflict("A collected package needs a return handoff.");
      const time = now();
      item.outcome = "CANNOT_COLLECT";
      item.cannotCollectReason = reason as ProblemReason;
      item.note = note || null;
      item.outcomeTime = time;
      item.outcomeBy = me.username;
      touchList(db, list.pickupListID, time);
      audit(me.username, "DELIVERY_REPORT_PICKUP_PROBLEM", pkg.packageID, { reason });
      return ok("Collection problem saved.");
    });
  });
}

/** POST /api/delivery/pickup-lists/{listId}/close { requestId }: ends the list; eligible packages go on a new list. */
export function closeList(listId: string, requestId: string): Promise<ActionResult<{ replacementListId: string | null }>> {
  if (DELIVERY_LIVE) return liveDelivery.closeList(listId, requestId);
  return change((me) =>
    command(me, "CLOSE", String(listId), requestId, {}, () => {
      const list = collectorList(me, listId);
      if ("ok" in list) return list as ActionResult<never>;
      const time = now();
      const left = db.warehouse.listItems.filter((i) => i.pickupListID === list.pickupListID && (i.outcome === "PENDING" || i.outcome === "CANNOT_COLLECT"));
      for (const item of left) {
        const pkg = packageByID(item.packageID)!;
        if (pkg.location !== "WAREHOUSE" || pkg.heldBy !== null) return conflict("Warehouse must confirm the uncollected package first.");
      }
      // Waiting packages and those left for want of room are released; a package with a hold stays a collection
      // problem for the warehouse to settle (the live backend marks it released and keeps the hold, migration Part 5).
      const released: number[] = [];
      for (const item of left) {
        if (item.outcome === "PENDING" || item.cannotCollectReason === "VEHICLE_FULL") {
          item.outcome = "RELEASED";
          released.push(item.packageID);
        }
      }
      list.status = "CLOSED";
      list.closedTime = time;
      const base = db.pickupLists.find((l) => l.pickupListID === list.pickupListID);
      if (base) base.status = "CLOSED";
      touchList(db, list.pickupListID, time);
      const eligible = released.filter((id) => notReadyForList(db, id) === null);
      let replacement: number | null = null;
      if (eligible.length > 0) {
        replacement = nextID("pickupList");
        db.warehouse.lists.push({ pickupListID: replacement, listCode: listCodeFor(replacement), createdBy: list.createdBy, createdTime: time, status: "OPEN", claimedBy: null, claimedTime: null, closedTime: null });
        db.pickupLists.push({ pickupListID: replacement, claimedBy: null, status: "OPEN" });
        for (const packageID of eligible) {
          db.warehouse.listItems.push({ pickupListID: replacement, packageID, outcome: "PENDING", outcomeTime: null, outcomeBy: null, cannotCollectReason: null, note: null, settledBy: null, settledTime: null });
        }
        assignOpenLists(db, time, replacement, me.username);
      }
      audit(me.username, "DELIVERY_CLOSE_PICKUP_LIST", list.pickupListID, null);
      return ok(replacement === null ? "Pickup list closed." : "Pickup list closed. A replacement list is ready for the remaining packages.", { replacementListId: replacement === null ? null : String(replacement) });
    }),
  );
}

// ----- attempts and proof (DeliveryAttemptController, DeliveryAttemptService) ---------------------------------------

/** The package the worker holds and handles, or the refusal of heldPackage and currentPickup. */
function heldPackage(me: User, packageId: string) {
  const pkg = packageByID(packageId);
  if (!pkg) return missing("Package not found.");
  if (pkg.location !== "DELIVERY" || pkg.heldBy !== me.username) return denied();
  if (holdReasonOf(db, pkg.packageID)) return conflict("Resolve the package hold before changing this delivery.");
  if (pickupTime(orderOfID(pkg.orderID)) === null) return conflict("This package has no current pickup.");
  if (responsibleOf(pkg) !== me.username) return denied();
  return pkg;
}

/** The attempt on the way for this package, checked as checkedAttempt does. */
function checkedAttempt(me: User, pkg: DeliveryPackage) {
  const o = orderOfID(pkg.orderID);
  if (o.orderStatus !== "OUT_FOR_DELIVERY") return conflict("Start the current delivery before submitting proof or an outcome.");
  const attempt = activeAttemptOf(o);
  if (!attempt) return conflict("No current delivery attempt is active.");
  if (attempt.workerUsername !== me.username) return denied();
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
      if (o.orderStatus !== "SHIPPED") return conflict("Collect this package before starting delivery.");
      if (activeAttemptOf(o)) return conflict("A delivery attempt is already active.");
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

/** POST /api/delivery/packages/{id}/outcome { outcome, reason, note, proofIds, requestId }: Delivered or Failed. */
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
      return ok("Failed attempt saved. Return the package for Warehouse confirmation.");
    }),
  );
}

// ----- returns (DeliveryReturnController, DeliveryReturnService) ---------------------------------------------------------

/** POST /api/delivery/packages/{id}/return { reason, requestId }: the package goes back; the warehouse confirms it. */
export function reportReturn(packageId: string, reason: string, requestId: string): Promise<ActionResult<{ returnId: string }>> {
  if (DELIVERY_LIVE) return liveDelivery.reportReturn(packageId, reason, requestId);
  return change((me) => {
    const words = (reason ?? "").trim();
    if (!words) return bad("Enter reason.");
    if (words.length > 600) return bad("Invalid reason.");
    return command(me, "RETURN", String(packageId), requestId, { reason: words }, () => {
      const pkg = packageByID(packageId);
      if (!pkg) return missing("Delivery package not found.");
      if (pkg.location !== "DELIVERY" || pkg.heldBy !== me.username || responsibleOf(pkg) !== me.username) return denied();
      const o = orderOfID(pkg.orderID);
      if (o.orderStatus !== "SHIPPED" && o.orderStatus !== "DELIVERY_FAILED") return conflict("Finish the active delivery attempt before reporting a return.");
      const picked = pickupTime(o);
      if (picked === null) return conflict("A recorded pickup is required.");
      if (db.warehouse.returns.some((r) => r.packageID === pkg.packageID && (r.status === "AWAITING_WAREHOUSE" || r.reportedTime >= picked))) return conflict("This pickup already has a return report.");
      const returnID = nextID("returnReceipt");
      const time = now();
      db.warehouse.returns.push({ returnID, packageID: pkg.packageID, orderID: o.orderID, reportedBy: me.username, reportedTime: time, reason: words, failedAttempt: o.orderStatus === "DELIVERY_FAILED", status: "AWAITING_WAREHOUSE", receivedBy: null, receivedTime: null, lines: null, packaging: null, note: null, discrepancy: false });
      event(o, "Package event: Return requested.", me.username);
      audit(me.username, "DELIVERY_RETURN_REPORTED", pkg.packageID, { returnId: returnID, status: "AWAITING_WAREHOUSE" });
      return ok("Return reported. Warehouse confirms actual receipt before any stock changes.", { returnId: String(returnID) });
    });
  });
}

export const deliveryRules = { productOf, itemsOf, orderOfID, packageByID, pickupTime, event, audit, clientNotice };
