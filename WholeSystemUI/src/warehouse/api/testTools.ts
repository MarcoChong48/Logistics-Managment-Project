// The Warehouse test tools of the stand-in (test mode only, page "Test tools"). The current Warehouse pages
// have none; these do what a Client, an Admin or a Delivery Worker would do, so every Warehouse page state can
// be seen without their pages. They change the shared sample world with the same rows and event texts as the
// Admin seed and the Client test tools. On the live backend none of them exists for a Warehouse session
// (migration file Part 6).

import { db, nextID } from "../../sample/store";
import type { Order } from "../../sample/types";
import { workerNoticeMessage } from "../../sample/warehouseWorld";
import { failureCode } from "../../sample/clientWorld";
import { request } from "../../shared/auth";
import { now } from "../../shared/lib/clock";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { clientNotice, reasonWords, warehouseWorld as w } from "./warehouse";

const ADMIN = "admin_main";

function me(): string | ActionResult<never> {
  const session = db.session;
  if (!session || session.role !== "WAREHOUSE_WORKER") return fail("Log in as a Warehouse Worker to use the test tools.", { status: 401 });
  if (!db.testModeIsEnabled) return fail("Test tools work only in test mode.", { status: 403 });
  return session.username;
}

const byReference = (reference: string) => db.orders.find((o) => o.orderReference === reference) ?? null;

type Options = Array<{ value: string; label: string }>;

// ----- options of the tool fields -----------------------------------------------------------------------------

export function unpaidOrders(): Options {
  return db.orders
    .filter((o) => o.orderStatus === "AWAITING_PAYMENT" && !db.payments.some((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED"))
    .sort((a, b) => a.createdTime - b.createdTime)
    .map((o) => {
      const units = w.itemsOf(o).reduce((s, i) => s + i.quantity, 0);
      return { value: o.orderReference, label: `${o.orderReference}, ${units === 1 ? "1 unit" : `${units} units`}` };
    });
}

export function openShortageCases(): Options {
  return db.shortageCases
    .filter((c) => c.caseStatus === "OPEN")
    .filter((c) => {
      const status = w.orderOfID(c.orderID).orderStatus;
      return status !== "CANCELLED" && status !== "AWAITING_PAYMENT";
    })
    .map((c) => ({ value: String(c.shortageCaseID), label: `Case ${c.shortageCaseID}, order ${w.orderOfID(c.orderID).orderReference}, ${c.missingQuantity} of ${w.productOf(c.productID).SKU}` }));
}

export function othersTasks(): Options {
  const mine = db.session?.username;
  return db.orders
    .filter((o) => o.orderStatus === "PICKING")
    .map((o) => ({ o, s: w.stateOf(o) }))
    .filter(({ s }) => s.task?.taskStatus === "IN_PROGRESS" && s.openWorker && s.openWorker !== mine)
    .map(({ o, s }) => ({ value: o.orderReference, label: `${o.orderReference}, picked by ${s.openWorker}` }));
}

export function openLists(): Options {
  return db.warehouse.lists.filter((l) => l.status === "OPEN").map((l) => ({ value: String(l.pickupListID), label: `Pickup list ${l.pickupListID}` }));
}

export const DRIVERS = ["dl_driver_01", "dl_driver_03", "dl_driver_04"];

export function pendingPackages(): Options {
  return db.warehouse.listItems
    .filter((i) => i.outcome === "PENDING" && db.warehouse.lists.some((l) => l.pickupListID === i.pickupListID && l.status === "CLAIMED"))
    .map((i) => {
      const pkg = db.packages.find((p) => p.packageID === i.packageID)!;
      return { value: `${i.pickupListID}:${i.packageID}`, label: `${pkg.packageCode} on pickup list ${i.pickupListID}` };
    });
}

export function returnableOrders(): Options {
  return db.orders
    .filter((o) => o.orderStatus === "OUT_FOR_DELIVERY" || o.orderStatus === "SHIPPED")
    .filter((o) => {
      const pkg = w.packageOf(o);
      return pkg && pkg.location === "DELIVERY" && !db.warehouse.returns.some((r) => r.packageID === pkg.packageID && r.status === "AWAITING_WAREHOUSE");
    })
    .sort((a, b) => a.createdTime - b.createdTime)
    .map((o) => ({ value: o.orderReference, label: `${o.orderReference}, ${o.orderStatus === "SHIPPED" ? "shipped" : "out for delivery"} with ${w.packageOf(o)!.heldBy}` }));
}

export const CANNOT_COLLECT_REASONS: Options = [
  { value: "VEHICLE_FULL", label: reasonWords("VEHICLE_FULL") },
  { value: "PACKAGING_DAMAGED", label: reasonWords("PACKAGING_DAMAGED") },
  { value: "GOODS_DAMAGED", label: reasonWords("GOODS_DAMAGED") },
  { value: "OTHER", label: reasonWords("OTHER") },
];

// ----- the tools --------------------------------------------------------------------------------------------------

/** As the order's client: the payment is accepted, so the order becomes Ready for picking. */
export function payOrder(reference: string): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const o = byReference(reference);
    if (!o || o.orderStatus !== "AWAITING_PAYMENT") return fail("Choose an order that waits for payment.", { field: "order" });
    const pending = db.payments.find((p) => p.orderID === o.orderID && p.paymentStatus === "PENDING");
    const time = now();
    if (pending) {
      pending.paymentStatus = "ACCEPTED";
      pending.endedTime = time;
    } else db.payments.push({ paymentID: nextID("payment"), orderID: o.orderID, amount: o.totalAmount, paymentStatus: "ACCEPTED", createdTime: time, endedTime: time });
    w.event(o, "Payment accepted.", null);
    clientNotice(o, "PAYMENT_CONFIRMED");
    o.orderStatus = "READY_FOR_PICKING";
    o.paymentDeadline = null;
    return ok(`Order ${o.orderReference} is paid and ready for picking. It is now at the end of Available orders.`);
  }, 380);
}

/** The next scan, reversal, packing or pickup list is saved, but its answer never reaches the page. */
export function loseNextPickingAnswer(): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    db.switches.loseNextPickingAnswer = true;
    return ok("The answer of your next picking change will be lost. Scan a code on a picking task to see the retry.");
  });
}

/** As an Admin: wait for restock, or cancel the order and refund it in full. */
export function decideShortage(caseID: string, decision: "WAIT_FOR_RESTOCK" | "CANCEL_AND_REFUND"): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const c = db.shortageCases.find((x) => String(x.shortageCaseID) === caseID && x.caseStatus === "OPEN");
    if (!c) return fail("Choose an open shortage case.", { field: "case" });
    const o = w.orderOfID(c.orderID);
    const p = w.productOf(c.productID);
    const time = now();
    c.decision = decision;
    c.decidedBy = ADMIN;
    c.decidedTime = time;
    c.decisionReason = decision === "WAIT_FOR_RESTOCK" ? "test: new stock is on its way" : "test: no restock date";
    let message: string;
    if (decision === "WAIT_FOR_RESTOCK") {
      c.caseStatus = "WAITING_RESTOCK";
      w.event(o, `Shortage case ${c.shortageCaseID}: wait for restock. The client was told about the delay.`, ADMIN);
      message = `Shortage case ${c.shortageCaseID} of order ${o.orderReference} waits for restock of ${p.SKU}. Keep the picked units; packing waits until the case is resolved.`;
    } else {
      c.caseStatus = "CANCELLED";
      c.refundNote = "Full refund requested.";
      const task = w.taskOf(o);
      if (task) task.taskStatus = "CANCELLED";
      const open = w.openAssignment(task);
      if (open) open.endedTime = time;
      const payment = db.payments.find((x) => x.orderID === o.orderID && x.paymentStatus === "ACCEPTED");
      if (payment) {
        const refundID = nextID("refund");
        db.refunds.push({ refundID, paymentID: payment.paymentID, orderID: o.orderID, amount: payment.amount, refundStatus: "REQUESTED", createdTime: time, completedTime: null, requestedBy: ADMIN, lastCheckTime: null, lastProviderAnswer: null, providerAnswer: "PENDING", replacedByRefundID: null });
        w.event(o, `Refund ${refundID} requested.`, ADMIN);
      }
      w.event(o, `Order cancelled by ${ADMIN}. A full refund was requested.`, ADMIN);
      o.orderStatus = "CANCELLED";
      message = `Shortage case ${c.shortageCaseID} of order ${o.orderReference} was closed: the order is cancelled. Put the picked units back on the shelf.`;
    }
    db.warehouse.notices.push({ notificationID: nextID("workerNotice"), recipient: c.reportedBy, type: "WORKER_SHORTAGE_DECIDED", message, orderID: o.orderID, createdTime: time, isRead: false });
    return ok(decision === "WAIT_FOR_RESTOCK" ? `Shortage case ${c.shortageCaseID} now waits for restock. ${c.reportedBy} got a notification.` : `Order ${o.orderReference} is cancelled and a full refund is requested. ${c.reportedBy} got a notification.`);
  }, 380);
}

/** As an Admin: the picking task of another worker becomes yours, with its progress and history. */
export function reassignToMe(reference: string): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const o = byReference(reference);
    const s = o ? w.stateOf(o) : null;
    if (!o || !s || !s.task || s.task.taskStatus !== "IN_PROGRESS" || !s.openWorker || s.openWorker === worker) return fail("Choose a task another worker is picking.", { field: "order" });
    const time = now();
    const open = w.openAssignment(s.task)!;
    open.endedTime = time;
    db.pickingAssignments.push({ assignmentID: nextID("assignment"), pickingTaskID: s.task.pickingTaskID, workerUsername: worker, assignedTime: time, endedTime: null, assignedBy: ADMIN, reason: "test: the first worker is not active" });
    w.event(o, `Picking task reassigned to ${worker} by ${ADMIN}.`, ADMIN);
    w.audit(ADMIN, "PICKING_TASK_REASSIGNED", "PICKING_TASK", s.task.pickingTaskID, { workerUsername: open.workerUsername }, { workerUsername: worker });
    db.warehouse.notices.push({ notificationID: nextID("workerNotice"), recipient: worker, type: "WORKER_PICKING_TASK_ASSIGNED", message: workerNoticeMessage("WORKER_PICKING_TASK_ASSIGNED", o.orderReference), orderID: o.orderID, createdTime: time, isRead: false });
    db.warehouse.notices.push({ notificationID: nextID("workerNotice"), recipient: open.workerUsername, type: "WORKER_PICKING_TASK_REMOVED", message: workerNoticeMessage("WORKER_PICKING_TASK_REMOVED", o.orderReference), orderID: o.orderID, createdTime: time, isRead: false });
    return ok(`The picking task of order ${o.orderReference} is now yours, with its saved progress. You got a notification.`);
  }, 380);
}

/** As a Delivery Worker: claim an open pickup list (no package changes hands yet). */
export function claimList(listID: string, driver: string): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const list = db.warehouse.lists.find((l) => String(l.pickupListID) === listID && l.status === "OPEN");
    if (!list) return fail("Choose an open pickup list.", { field: "list" });
    if (!DRIVERS.includes(driver)) return fail("Choose a Delivery Worker.", { field: "driver" });
    list.status = "CLAIMED";
    list.claimedBy = driver;
    list.claimedTime = now();
    const base = db.pickupLists.find((l) => l.pickupListID === list.pickupListID);
    if (base) {
      base.status = "CLAIMED";
      base.claimedBy = driver;
    }
    return ok(`Pickup list ${list.pickupListID} is claimed by ${driver}. Its packages wait for collection.`);
  }, 320);
}

/** As the Delivery Worker of the list: collect one package (it leaves the warehouse) or record Cannot collect. */
export function collectPackage(value: string, outcome: "COLLECTED" | "CANNOT_COLLECT", reason: string): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const [listID, packageID] = value.split(":").map(Number);
    const item = db.warehouse.listItems.find((i) => i.pickupListID === listID && i.packageID === packageID && i.outcome === "PENDING");
    const list = db.warehouse.lists.find((l) => l.pickupListID === listID && l.status === "CLAIMED");
    if (!item || !list) return fail("Choose a package that waits for collection.", { field: "package" });
    const pkg = db.packages.find((p) => p.packageID === packageID)!;
    const o = w.orderOfID(pkg.orderID);
    const driver = list.claimedBy!;
    const time = now();
    item.outcomeTime = time;
    item.outcomeBy = driver;
    if (outcome === "CANNOT_COLLECT") {
      if (!CANNOT_COLLECT_REASONS.some((r) => r.value === reason)) return fail("Choose a reason.", { field: "reason" });
      item.outcome = "CANNOT_COLLECT";
      item.cannotCollectReason = reason as "VEHICLE_FULL";
      item.note = reason === "OTHER" ? "test: the driver could not take it" : null;
      return ok(`${driver} could not collect package ${pkg.packageCode} (${reasonWords(reason).toLowerCase()}). It is a collection problem on Pickup lists.`);
    }
    item.outcome = "COLLECTED";
    pkg.location = "DELIVERY";
    pkg.heldBy = driver;
    pkg.responsibleWorker = pkg.responsibleWorker ?? driver;
    // Accepted pickup reduces physical and reserved stock together (PROJECT_DETAILS 6.1).
    for (const i of w.itemsOf(o)) {
      const p = w.productOf(i.productID);
      p.physicalStock = Math.max(0, p.physicalStock - i.quantity);
      p.reservedStock = Math.max(0, p.reservedStock - i.quantity);
    }
    w.event(o, "Package event: Picked up.", driver);
    clientNotice(o, "SHIPPED");
    o.orderStatus = "SHIPPED";
    return ok(`${driver} collected package ${pkg.packageCode}. Order ${o.orderReference} is now Shipped.`);
  }, 380);
}

/** As the Delivery Worker who holds the package: report its return (after a failed attempt, or before any). */
export function reportReturn(reference: string): Promise<ActionResult> {
  return request(() => {
    const worker = me();
    if (typeof worker !== "string") return worker;
    const o: Order | null = byReference(reference);
    const pkg = o ? w.packageOf(o) : null;
    if (!o || !pkg || pkg.location !== "DELIVERY" || (o.orderStatus !== "OUT_FOR_DELIVERY" && o.orderStatus !== "SHIPPED")) return fail("Choose an order whose package is with a Delivery Worker.", { field: "order" });
    const driver = pkg.heldBy ?? "dl_driver_01";
    const time = now();
    let failed = false;
    let reason = "The box was dented in the van. Contents not checked.";
    if (o.orderStatus === "OUT_FOR_DELIVERY") {
      const attempt = db.attempts.find((a) => a.orderID === o.orderID && a.endedTime === null);
      if (attempt) {
        attempt.endedTime = time;
        attempt.outcome = "FAILED";
        attempt.reason = "Client not home";
        attempt.note = "test note the client never sees";
      }
      w.event(o, "Delivery attempt ended: Failed. Reason: Client not home.", driver);
      clientNotice(o, "DELIVERY_FAILED", failureCode("Client not home"));
      o.orderStatus = "DELIVERY_FAILED";
      failed = true;
      reason = "Client not home";
    }
    db.warehouse.returns.push({ returnID: nextID("returnReceipt"), packageID: pkg.packageID, orderID: o.orderID, reportedBy: driver, reportedTime: time, reason, failedAttempt: failed, status: "AWAITING_WAREHOUSE", receivedBy: null, receivedTime: null, lines: null, packaging: null, note: null, discrepancy: false });
    w.event(o, "Package event: Return requested.", driver);
    return ok(`${driver} reported the return of package ${pkg.packageCode}${failed ? " after a failed delivery" : ""}. It waits on Returns.`);
  }, 380);
}
