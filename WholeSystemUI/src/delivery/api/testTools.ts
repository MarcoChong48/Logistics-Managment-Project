// The Delivery test tools of the stand-in (test mode only, page "Test tools"). The current Delivery pages have none
// (the Delivery demo tools live on a separate demo branch); these do what a Warehouse Worker, a Client or an Admin
// would do, so every Delivery page state can be seen without their pages. They change the shared sample world with
// the same rows and event texts as the Admin seed and the other roles' pages. On the live backend none of them
// exists for a Delivery session (migration file Part 6).

import { db, nextID } from "../../sample/store";
import type { DeliveryPackage, Order } from "../../sample/types";
import { assignOpenLists, lastActivityOf, listOwner, notReadyForList, touchList } from "../../sample/deliveryWorld";
import { listCodeFor } from "../../sample/warehouseWorld";
import { request } from "../../shared/auth";
import { now } from "../../shared/lib/clock";
import { formatMoney, TIME } from "../../shared/lib/format";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { deliveryRules as r } from "./delivery";

const WAREHOUSE = "wh_picker_02";
const ADMIN = "admin_main";

type Options = Array<{ value: string; label: string }>;

function me(): string | ActionResult<never> {
  const session = db.session;
  if (!session || session.role !== "DELIVERY_WORKER") return fail("Log in as a Delivery Worker to use the test tools.", { status: 401 });
  if (!db.testModeIsEnabled) return fail("Test tools work only in test mode.", { status: 403 });
  return session.username;
}

const byReference = (reference: string): Order | null => db.orders.find((o) => o.orderReference === reference) ?? null;
const packageOf = (o: Order): DeliveryPackage | null => db.packages.find((p) => p.orderID === o.orderID) ?? null;

// ----- codes on my lists (a read, for testers without a printed label) -----------------------------------------------

export interface ListCodes {
  pickupListID: number;
  listCode: string;
  status: string;
  packages: Array<{ packageCode: string; orderReference: string; waiting: boolean }>;
}

/** The list and package codes of the open lists the logged-in worker owns or is assigned. */
export function myListCodes(): ListCodes[] {
  const name = db.session?.username;
  if (!name) return [];
  assignOpenLists(db, now());
  return db.warehouse.lists
    .filter((l) => l.status !== "CLOSED" && listOwner(db, l.pickupListID) === name)
    .sort((a, b) => a.pickupListID - b.pickupListID)
    .map((l) => ({
      pickupListID: l.pickupListID,
      listCode: l.listCode,
      status: l.status,
      packages: db.warehouse.listItems
        .filter((i) => i.pickupListID === l.pickupListID)
        .map((i) => {
          const pkg = db.packages.find((p) => p.packageID === i.packageID)!;
          return { packageCode: pkg.packageCode, orderReference: r.orderOfID(pkg.orderID).orderReference, waiting: i.outcome === "PENDING" };
        }),
    }));
}

// ----- options of the tool fields ------------------------------------------------------------------------------------

/** Packages ready for a new list, and paid orders the tool can pack first. */
export function listSources(): Options {
  const ready = db.packages
    .filter((p) => notReadyForList(db, p.packageID) === null)
    .map((p) => ({ value: `package:${p.packageID}`, label: `${p.packageCode}, ready for a list${r.orderOfID(p.orderID).orderStatus === "READY_FOR_REDELIVERY" ? " (redelivery)" : ""}` }));
  const toPack = db.orders
    .filter((o) => o.orderStatus === "READY_FOR_PICKING" && !db.pickingTasks.some((t) => t.orderID === o.orderID && t.taskStatus !== "CANCELLED"))
    .sort((a, b) => a.createdTime - b.createdTime)
    .map((o) => ({ value: `order:${o.orderReference}`, label: `${o.orderReference}, paid: pack it first` }));
  return [...ready, ...toPack];
}

export function myClaimedLists(): Options {
  const name = db.session?.username;
  return db.warehouse.lists.filter((l) => l.claimedBy === name && l.status === "CLAIMED").map((l) => ({ value: String(l.pickupListID), label: `Pickup list ${l.pickupListID}` }));
}

export function myWaitingReturns(): Options {
  const name = db.session?.username;
  return db.warehouse.returns
    .filter((x) => x.reportedBy === name && x.status === "AWAITING_WAREHOUSE")
    .map((x) => ({ value: String(x.returnID), label: `${db.packages.find((p) => p.packageID === x.packageID)?.packageCode}, order ${r.orderOfID(x.orderID).orderReference}` }));
}

/** Failed deliveries I returned that are back at the warehouse and wait for the client's choice. */
export function waitingForClient(): Options {
  const name = db.session?.username;
  return db.warehouse.returns
    .filter((x) => x.reportedBy === name && x.status === "RECEIVED" && x.failedAttempt)
    .map((x) => r.orderOfID(x.orderID))
    .filter((o, index, all) => all.indexOf(o) === index && o.orderStatus === "DELIVERY_FAILED")
    .filter((o) => !db.instructions.some((i) => i.orderID === o.orderID && i.instructionStatus === "PENDING"))
    .map((o) => ({ value: o.orderReference, label: o.orderReference }));
}

/** Orders of my returns whose client request waits for an Admin. */
export function waitingForAdmin(): Options {
  const name = db.session?.username;
  const mine = new Set(db.warehouse.returns.filter((x) => x.reportedBy === name).map((x) => x.orderID));
  return db.instructions
    .filter((i) => i.instructionStatus === "PENDING" && mine.has(i.orderID))
    .map((i) => {
      const o = r.orderOfID(i.orderID);
      return { value: o.orderReference, label: `${o.orderReference}, ${i.instructionType === "REDELIVER" ? "redelivery" : "cancellation"} requested` };
    });
}

export function myReceivedReturns(): Options {
  const name = db.session?.username;
  return db.warehouse.returns
    .filter((x) => x.reportedBy === name && x.status === "RECEIVED" && x.failedAttempt && r.orderOfID(x.orderID).orderStatus === "DELIVERY_FAILED")
    .map((x) => ({ value: String(x.returnID), label: `Return ${x.returnID}, order ${r.orderOfID(x.orderID).orderReference}` }));
}

export function myEndedAttempts(): Options {
  const name = db.session?.username;
  const kept = new Set(db.delivery.retained.map((x) => x.attemptID));
  return db.attempts
    .filter((a) => a.workerUsername === name && a.endedTime !== null && a.outcome !== null && !kept.has(a.attemptID))
    .sort((a, b) => (a.endedTime ?? 0) - (b.endedTime ?? 0))
    .slice(0, 30)
    .map((a) => ({ value: String(a.attemptID), label: `Attempt ${a.attemptID}, order ${r.orderOfID(a.orderID).orderReference}, ${a.outcome === "DELIVERED" ? "delivered" : "failed"}` }));
}

// ----- the tools -----------------------------------------------------------------------------------------------------

/** As the Warehouse: pack a paid order if needed, then put its package on a new pickup list assigned to me. */
export function makeListForMe(source: string): Promise<ActionResult<{ pickupListID: number; listCode: string }>> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const time = now();
    let pkg: DeliveryPackage | null = null;
    if (source.startsWith("order:")) {
      const o = byReference(source.slice(6));
      if (!o || o.orderStatus !== "READY_FOR_PICKING") return fail("Choose a package or a paid order.", { field: "source" });
      const taskID = nextID("pickingTask");
      db.pickingTasks.push({ pickingTaskID: taskID, orderID: o.orderID, taskStatus: "PACKED", startedTime: time, packedTime: time });
      db.pickingAssignments.push({ assignmentID: nextID("assignment"), pickingTaskID: taskID, workerUsername: WAREHOUSE, assignedTime: time, endedTime: time, assignedBy: null, reason: null });
      r.itemsOf(o).forEach((i) => (i.pickedQuantity = i.quantity));
      r.event(o, `Picking task assigned to ${WAREHOUSE}.`, null);
      r.event(o, "Picking started.", null);
      r.event(o, "Packing confirmed.", null);
      pkg = { packageID: nextID("package"), packageCode: `PKG-${o.orderReference.slice(4)}`, orderID: o.orderID, location: "WAREHOUSE", heldBy: null, responsibleWorker: null, lastReassignedTime: null, lastReassignedBy: null, returnedTime: null, lastReminderTime: null };
      db.packages.push(pkg);
      o.orderStatus = "READY_FOR_PICKUP";
    } else {
      pkg = db.packages.find((p) => `package:${p.packageID}` === source) ?? null;
      const why = pkg ? notReadyForList(db, pkg.packageID) : "Choose a package or a paid order.";
      if (!pkg || why) return fail(why ?? "Choose a package or a paid order.", { field: "source" });
    }
    const id = nextID("pickupList");
    const listCode = listCodeFor(id);
    db.warehouse.lists.push({ pickupListID: id, listCode, createdBy: WAREHOUSE, createdTime: time, status: "OPEN", claimedBy: null, claimedTime: null, closedTime: null });
    db.pickupLists.push({ pickupListID: id, claimedBy: null, status: "OPEN" });
    db.warehouse.listItems.push({ pickupListID: id, packageID: pkg.packageID, outcome: "PENDING", outcomeTime: null, outcomeBy: null, cannotCollectReason: null, note: null, settledBy: null, settledTime: null });
    // The live system gives a new list to the worker with the fewest lists; the tool gives it to you.
    db.delivery.assignments.push({ pickupListID: id, assignedTo: worker, assignedTime: time });
    return ok(`Pickup list ${id} with package ${pkg.packageCode} is assigned to you. Claim it on Pickup with its code ${listCode}.`, { pickupListID: id, listCode });
  }, 380);
}

/** The next Delivery change is saved, but its answer never reaches the page. */
export function loseNextAnswer(): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    db.delivery.loseNextAnswer = true;
    return ok("The answer of your next change will be lost. Scan a package or record an outcome to see the retry.");
  });
}

/** 30 minutes pass without a scan on one of my claimed lists, so it needs a review. */
export function letListIdle(listID: string): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const list = db.warehouse.lists.find((l) => String(l.pickupListID) === listID && l.claimedBy === worker && l.status === "CLAIMED");
    if (!list) return fail("Choose one of your claimed lists.", { field: "list" });
    const last = lastActivityOf(db, list.pickupListID) ?? now();
    touchList(db, list.pickupListID, Math.min(last, now() - 31 * TIME.MINUTE));
    return ok(`Pickup list ${list.pickupListID} had no scan for 31 minutes. It shows the flag "No scan for 30 min" and a review.`);
  });
}

/** As the Warehouse: receive one of my reported returns, intact or with one damaged unit. */
export function receiveReturn(returnID: string, condition: "INTACT" | "DAMAGED"): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const row = db.warehouse.returns.find((x) => String(x.returnID) === returnID && x.reportedBy === worker && x.status === "AWAITING_WAREHOUSE");
    if (!row) return fail("Choose a return that waits for the warehouse.", { field: "return" });
    const pkg = db.packages.find((p) => p.packageID === row.packageID)!;
    const o = r.orderOfID(row.orderID);
    const time = now();
    const lines = r.itemsOf(o).map((i, index) => ({ productID: i.productID, expected: i.quantity, received: i.quantity, damaged: condition === "DAMAGED" && index === 0 ? 1 : 0 }));
    const damaged = condition === "DAMAGED";
    Object.assign(row, { status: "RECEIVED", receivedBy: WAREHOUSE, receivedTime: time, lines, packaging: damaged ? "DAMAGED" : "INTACT", note: damaged ? "test: one unit arrived damaged" : null, discrepancy: damaged });
    pkg.location = "WAREHOUSE";
    pkg.heldBy = null;
    pkg.returnedTime = time;
    r.event(o, "Package event: Return received.", WAREHOUSE);
    for (const l of lines) {
      const good = l.received - l.damaged;
      if (good <= 0) continue;
      const p = r.productOf(l.productID);
      const before = p.physicalStock;
      p.physicalStock += good;
      p.reservedStock += good;
      db.warehouse.stockMoves.push({ moveID: nextID("stockMove"), productID: p.productID, kind: "RETURN", before, after: p.physicalStock, by: WAREHOUSE, time, note: `Return of ${pkg.packageCode}` });
    }
    if (damaged) {
      const first = lines[0];
      db.shortageCases.push({ shortageCaseID: nextID("shortageCase"), orderID: o.orderID, productID: first.productID, missingQuantity: 1, orderedQuantity: first.expected, caseStatus: "OPEN", reportedTime: time, reportedBy: WAREHOUSE, note: "test: one unit arrived damaged", decision: null, decidedBy: null, decidedTime: null, decisionReason: null, refundNote: null });
      r.event(o, `Shortage reported: 1 of ${r.productOf(first.productID).SKU}.`, WAREHOUSE);
    }
    if (!row.failedAttempt && o.orderStatus === "SHIPPED") o.orderStatus = "READY_FOR_PICKUP";
    return ok(damaged ? `${WAREHOUSE} received package ${pkg.packageCode} with one damaged unit. It is on hold until an Admin decides.` : `${WAREHOUSE} received package ${pkg.packageCode}, all units intact. It is no longer with you.`);
  }, 380);
}

/** As the client: choose redelivery or cancellation after a failed delivery that is back at the warehouse. */
export function recordClientChoice(reference: string, choice: "REDELIVER" | "CANCEL"): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const o = byReference(reference);
    if (!o || !waitingForClient().some((x) => x.value === reference)) return fail("Choose a returned order that waits for the client.", { field: "order" });
    db.instructions.push({ instructionID: nextID("instruction"), orderID: o.orderID, instructionType: choice, instructionStatus: "PENDING", source: "TRACKING_PAGE", submittedTime: now(), recordedBy: null, identityCheckMethod: null, decidedBy: null, decidedTime: null, note: null });
    r.event(o, `Client request: ${choice === "REDELIVER" ? "Redeliver" : "Cancel"} (entered through Tracking page).`, null);
    return ok(`The client of order ${o.orderReference} asked for ${choice === "REDELIVER" ? "redelivery" : "cancellation"}. The return now waits for an Admin.`);
  }, 380);
}

/** As an Admin: approve the client's pending request (redelivery makes a new pickup possible). */
export function approveRequest(reference: string): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const o = byReference(reference);
    const pending = o ? db.instructions.find((i) => i.orderID === o.orderID && i.instructionStatus === "PENDING") : undefined;
    if (!o || !pending) return fail("Choose an order whose request waits for an Admin.", { field: "order" });
    if (db.shortageCases.some((c) => c.orderID === o.orderID && (c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK")))
      return fail(`Order ${o.orderReference} has an open shortage case. An Admin decides that first.`, { field: "order" });
    const time = now();
    pending.instructionStatus = "APPROVED";
    pending.decidedBy = ADMIN;
    pending.decidedTime = time;
    if (pending.instructionType === "REDELIVER") {
      r.event(o, "Redelivery approved.", ADMIN);
      o.orderStatus = "READY_FOR_REDELIVERY";
      return ok(`Redelivery of order ${o.orderReference} is approved. Its package is ready for a new pickup list.`);
    }
    r.event(o, "Cancellation approved.", ADMIN);
    o.orderStatus = "CANCELLED";
    const payment = db.payments.find((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED");
    if (payment) {
      const refundID = nextID("refund");
      db.refunds.push({ refundID, paymentID: payment.paymentID, orderID: o.orderID, amount: payment.amount, refundStatus: "REQUESTED", createdTime: time, completedTime: null, requestedBy: ADMIN, lastCheckTime: null, lastProviderAnswer: null, providerAnswer: "PENDING", replacedByRefundID: null });
      r.event(o, `Refund ${refundID} requested (${formatMoney(payment.amount)}).`, ADMIN);
    }
    return ok(`Cancellation of order ${o.orderReference} is approved. A full refund is requested.`);
  }, 380);
}

/** 3 or 7 days pass after the warehouse received one of my returns, so the review reminders show. */
export function letDaysPass(returnID: string, days: 3 | 7): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const row = db.warehouse.returns.find((x) => String(x.returnID) === returnID && x.reportedBy === worker && x.status === "RECEIVED");
    if (!row) return fail("Choose one of your received returns.", { field: "return" });
    row.receivedTime = now() - days * TIME.DAY - TIME.HOUR;
    return ok(`Return ${row.returnID} was received ${days} days ago. If the client has not chosen yet, it shows the flag "${days === 7 ? "Final review" : "Reminder due"}".`);
  });
}

/** The nightly proof retention check runs now (or stops with an error). */
export function runRetentionCheck(finished: boolean): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    db.delivery.retentionCheck = { time: now(), ok: finished };
    return ok(finished ? "The retention check finished now. See it on Decisions and integrations." : "The retention check stopped with an error. Decisions and integrations shows it.");
  });
}

/** One of my ended attempts passes the 365-day retention period: only its summary is kept. */
export function retainAttempt(attemptID: string): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const a = db.attempts.find((x) => String(x.attemptID) === attemptID && x.workerUsername === worker && x.endedTime !== null && x.outcome !== null);
    if (!a || db.delivery.retained.some((x) => x.attemptID === a.attemptID)) return fail("Choose one of your ended attempts.", { field: "attempt" });
    const pkg = packageOf(r.orderOfID(a.orderID));
    if (!pkg) return fail("This attempt has no package.", { field: "attempt" });
    db.delivery.retained.push({ attemptID: a.attemptID, packageID: pkg.packageID, worker, outcome: a.outcome as "DELIVERED" | "FAILED", eventTime: a.endedTime! });
    db.delivery.proofs = db.delivery.proofs.filter((p) => p.attemptID !== a.attemptID);
    return ok(`Attempt ${a.attemptID} of order ${r.orderOfID(a.orderID).orderReference} is now a retained summary. See it at the end of Attempt history.`);
  });
}
