// The Warehouse test tools of the stand-in (test mode only, page "Test tools"): they do what a client, an Admin or a Delivery
// Worker would do, so every Warehouse page state can be seen without their pages. They change the shared sample world with the
// same rules as the pages of those roles. On the live backend none of them exists for a Warehouse session.

import { db, nextID } from "../../sample/store";
import type { Order, OrderStatus } from "../../sample/types";
import { workerNoticeMessage } from "../../sample/warehouseWorld";
import { activeDrivers } from "../../sample/deliveryWorld";
import { failureCode } from "../../sample/clientWorld";
import { collectPackage, handBack, nextDeliveryWorker, packageOf, setOrderStatus, waitsForCollection } from "../../sample/fulfilment";
import { request } from "../../shared/auth";
import { now } from "../../shared/lib/clock";
import { plural } from "../../shared/lib/format";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { ORDER_STATUSES, statusLook } from "../../shared/lib/status";
import { clientNotice, warehouseWorld as w } from "./warehouse";

const ADMIN = "admin_main";

/** Runs a tool in test mode, as the Warehouse Worker who is logged in. */
function tool(work: (me: string) => ActionResult, delay = 380): Promise<ActionResult> {
  return request(() => {
    const session = db.session;
    if (!session || session.role !== "WAREHOUSE_WORKER") return fail("Log in as a Warehouse Worker to use the test tools.", { status: 401 });
    if (!db.testModeIsEnabled) return fail("Test tools work only in test mode.", { status: 403 });
    return work(session.username);
  }, delay);
}

const byReference = (reference: string) => db.orders.find((o) => o.orderReference === reference) ?? null;
const word = (status: string) => statusLook(status).label;
const oldestFirst = (a: Order, b: Order) => a.createdTime - b.createdTime;

type Options = Array<{ value: string; label: string }>;

// ----- options of the tool fields -----------------------------------------------------------------------------

export function unpaidOrders(): Options {
  return db.orders
    .filter((o) => o.orderStatus === "AWAITING_PAYMENT")
    .sort(oldestFirst)
    .map((o) => ({ value: o.orderReference, label: `${o.orderReference}, ${plural(w.itemsOf(o).reduce((s, i) => s + i.quantity, 0), "unit")}` }));
}

export function othersTasks(): Options {
  const mine = db.session?.username;
  return db.orders
    .filter((o) => o.orderStatus === "PICKING")
    .map((o) => ({ o, s: w.stateOf(o) }))
    .filter(({ s }) => s.openWorker && s.openWorker !== mine)
    .map(({ o, s }) => ({ value: o.orderReference, label: `${o.orderReference}, picked by ${s.openWorker}` }));
}

/** Every open order, and the newest finished ones. */
export function ordersToChange(): Options {
  const finished = (o: Order) => o.orderStatus === "DELIVERED" || o.orderStatus === "CANCELLED";
  return [...db.orders.filter((o) => !finished(o)), ...db.orders.filter(finished).slice(-8)].sort((a, b) => b.createdTime - a.createdTime).map((o) => ({ value: o.orderReference, label: `${o.orderReference}, ${word(o.orderStatus)}` }));
}

export const statuses = (): Options => ORDER_STATUSES.map((s) => ({ value: s, label: word(s) }));

export function packagesToCollect(): Options {
  return db.orders
    .filter((o) => waitsForCollection(o) && packageOf(db, o)?.assignedTo)
    .sort(oldestFirst)
    .map((o) => ({ value: o.orderReference, label: `Package ${packageOf(db, o)!.packageID} of ${o.orderReference}, ${packageOf(db, o)!.assignedTo}` }));
}

export function ordersToHandBack(): Options {
  return db.orders
    .filter((o) => ["SHIPPED", "OUT_FOR_DELIVERY", "DELIVERY_FAILED"].includes(o.orderStatus) && packageOf(db, o)?.heldBy)
    .sort(oldestFirst)
    .map((o) => ({ value: o.orderReference, label: `${o.orderReference}, ${word(o.orderStatus).toLowerCase()} with ${packageOf(db, o)!.heldBy}` }));
}

// ----- the tools --------------------------------------------------------------------------------------------------

/** As the order's client: the payment is accepted, so the order becomes Ready for picking. */
export function payOrder(reference: string): Promise<ActionResult> {
  return tool(() => {
    const o = byReference(reference);
    if (!o || o.orderStatus !== "AWAITING_PAYMENT") return fail("Choose an order that waits for payment.", { field: "order" });
    const time = now();
    const pending = db.payments.find((p) => p.orderID === o.orderID && p.paymentStatus === "PENDING");
    if (pending) Object.assign(pending, { paymentStatus: "ACCEPTED", endedTime: time });
    else db.payments.push({ paymentID: nextID("payment"), orderID: o.orderID, amount: o.totalAmount, paymentStatus: "ACCEPTED", createdTime: time, endedTime: time });
    w.event(o, "Payment accepted.", null);
    clientNotice(o, "PAYMENT_CONFIRMED");
    o.orderStatus = "READY_FOR_PICKING";
    o.paymentDeadline = null;
    return ok(`Order ${o.orderReference} is paid and ready for picking. It is now at the end of Available orders.`);
  });
}

/** The next change is saved, but its answer never reaches the page. */
export function loseNextPickingAnswer(): Promise<ActionResult> {
  return tool(() => {
    db.switches.loseNextPickingAnswer = true;
    return ok("The answer of your next change will be lost. Scan a code or record a restock to see the retry.");
  }, 260);
}

/** As an Admin: the picking task of another worker becomes yours, with its progress and history. */
export function reassignToMe(reference: string): Promise<ActionResult> {
  return tool((me) => {
    const o = byReference(reference);
    const s = o ? w.stateOf(o) : null;
    if (!o || !s?.task || o.orderStatus !== "PICKING" || !s.openWorker || s.openWorker === me) return fail("Choose a task another worker is picking.", { field: "order" });
    const time = now();
    const open = w.openAssignment(s.task)!;
    open.endedTime = time;
    db.pickingAssignments.push({ assignmentID: nextID("assignment"), pickingTaskID: s.task.pickingTaskID, workerUsername: me, assignedTime: time, endedTime: null, assignedBy: ADMIN, reason: "test: the first worker is not active" });
    w.event(o, `Picking task reassigned to ${me} by ${ADMIN}.`, ADMIN);
    w.audit(ADMIN, "PICKING_TASK_REASSIGNED", "PICKING_TASK", s.task.pickingTaskID, { workerUsername: open.workerUsername }, { workerUsername: me });
    for (const [recipient, type] of [[me, "WORKER_PICKING_TASK_ASSIGNED"], [open.workerUsername, "WORKER_PICKING_TASK_REMOVED"]] as const)
      db.warehouse.notices.push({ notificationID: nextID("workerNotice"), recipient, type, message: workerNoticeMessage(type, o.orderReference), orderID: o.orderID, createdTime: time, isRead: false });
    return ok(`The picking task of order ${o.orderReference} is now yours, with its saved progress. You got a notification.`);
  });
}

/** As an Admin: any order to any status. The worker who has the task or the package now keeps it. */
export function setStatus(reference: string, status: string): Promise<ActionResult> {
  return tool((me) => {
    const o = byReference(reference);
    if (!o) return fail("Choose an order.", { field: "order" });
    if (o.orderStatus === status) return fail(`Order ${reference} is already ${word(status)}.`, { field: "status" });
    const worker = status === "PICKING" ? (w.stateOf(o).openWorker ?? me) : (packageOf(db, o)?.heldBy ?? nextDeliveryWorker(db, null));
    if (!worker) return fail("No Delivery Worker is active.", { field: "status" });
    setOrderStatus(db, o, status as OrderStatus, worker, ADMIN, "test: set by the Warehouse test tools", now());
    return ok(`An Admin set order ${reference} to ${word(status)}.`);
  });
}

/** As the assigned Delivery Worker: the package leaves the warehouse and the order is Shipped. */
export function collect(reference: string): Promise<ActionResult> {
  return tool(() => {
    const o = byReference(reference);
    const pkg = o ? packageOf(db, o) : null;
    if (!o || !pkg?.assignedTo || !waitsForCollection(o)) return fail("Choose a package that waits for collection.", { field: "order" });
    collectPackage(db, pkg, pkg.assignedTo, now());
    return ok(`${pkg.assignedTo} collected package ${pkg.packageID}. Order ${o.orderReference} is now Shipped.`);
  });
}

/** As the Delivery Worker who has the package: a delivery on the way fails first, then the package comes back. */
export function bringBack(reference: string): Promise<ActionResult> {
  return tool(() => {
    const o = byReference(reference);
    const driver = o ? packageOf(db, o)?.heldBy : null;
    if (!o || !driver || !["SHIPPED", "OUT_FOR_DELIVERY", "DELIVERY_FAILED"].includes(o.orderStatus)) return fail("Choose an order whose package is with a Delivery Worker.", { field: "order" });
    const time = now();
    if (o.orderStatus === "OUT_FOR_DELIVERY") {
      const attempt = db.attempts.find((a) => a.orderID === o.orderID && a.endedTime === null);
      if (attempt) Object.assign(attempt, { endedTime: time, outcome: "FAILED", reason: "Client not home", note: "test note the client never sees" });
      w.event(o, "Delivery attempt ended: Failed. Reason: Client not home.", driver);
      clientNotice(o, "DELIVERY_FAILED", failureCode("Client not home"));
      o.orderStatus = "DELIVERY_FAILED";
    }
    const { packageID } = handBack(db, o, driver, o.orderStatus === "SHIPPED" ? "The box was dented in the van." : "Nobody was home.", time);
    return ok(`${driver} handed package ${packageID} back. It waits on Returns.`);
  });
}

let sentHome: string[] = [];

/** Nobody delivers today, so a packed package waits for a Delivery Worker. The second use brings them back. */
export function switchDeliveryWorkers(): Promise<ActionResult> {
  return tool(() => {
    const active = activeDrivers(db);
    const names = active.length > 0 ? active : sentHome;
    for (const u of db.users.filter((x) => names.includes(x.username))) u.accountStatus = active.length > 0 ? "INACTIVE" : "ACTIVE";
    if (active.length > 0) sentHome = active;
    return ok(active.length > 0 ? "No Delivery Worker is active now. Packages wait for one." : "The Delivery Workers are active again. They get the packages that wait.");
  });
}
