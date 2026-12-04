// The fulfilment rules that the stand-ins of all roles share (CHANGE_PLAN.md 4.1, 4.3 and 4.6 to 4.8): stock movements, who
// collects a package, collecting it, handing it back, the return check, Cancel picking and an Admin's status change. These
// functions only change the sample world. The API of each role checks who may do what, and calls commit().

import type { Database } from "./store";
import type { BrokenReason, DeliveryPackage, NotificationType, Order, OrderItem, OrderStatus, PickingFailureReason, PickingTask } from "./types";
import { noticeMessage, PAYMENT_WINDOW } from "./clientWorld";
import { activeDrivers, type DeliveryNoticeType } from "./deliveryWorld";
import { workerNoticeMessage, type ReturnReceipt, type ReturnResult, type StockMove, type WorkerNoticeType } from "./warehouseWorld";
import { statusLook } from "../shared/lib/status";

const ON_THE_ROAD: OrderStatus[] = ["SHIPPED", "OUT_FOR_DELIVERY", "DELIVERY_FAILED", "AWAITING_WAREHOUSE"];
const NOT_PAID: OrderStatus[] = ["AWAITING_PAYMENT", "CANCELLED"];

function take(db: Database, kind: string): number {
  const value = db.nextID[kind] ?? 1;
  db.nextID[kind] = value + 1;
  return value;
}

// ----- rows --------------------------------------------------------------------------------------------------

export const itemsOf = (db: Database, o: Order): OrderItem[] => db.orderItems.filter((i) => i.orderID === o.orderID);
const orderOf = (db: Database, pkg: DeliveryPackage): Order => db.orders.find((o) => o.orderID === pkg.orderID)!;
const packageRow = (db: Database, o: Order): DeliveryPackage | null => db.packages.find((p) => p.orderID === o.orderID) ?? null;

/** The package of an order. An emptied one counts as none. */
export function packageOf(db: Database, o: Order): DeliveryPackage | null {
  const pkg = packageRow(db, o);
  return pkg && !pkg.emptied ? pkg : null;
}

const taskOf = (db: Database, o: Order): PickingTask | null => db.pickingTasks.filter((t) => t.orderID === o.orderID && t.taskStatus !== "CANCELLED").at(-1) ?? null;
const openReturn = (db: Database, o: Order): ReturnReceipt | null => db.warehouse.returns.find((r) => r.orderID === o.orderID && r.status === "AWAITING_WAREHOUSE") ?? null;
const lastPickup = (db: Database, o: Order): number => Math.max(0, ...db.events.filter((e) => e.orderID === o.orderID && e.text === "Package event: Picked up.").map((e) => e.time));
export const waitsForCollection = (o: Order) => o.orderStatus === "READY_FOR_PICKUP" || o.orderStatus === "READY_FOR_REDELIVERY";

function event(db: Database, o: Order, time: number, text: string, actor: string | null): void {
  db.events.push({ eventID: take(db, "event"), orderID: o.orderID, time, text, actor });
}

function tellClient(db: Database, o: Order, time: number, type: NotificationType): void {
  db.notifications.push({ notificationID: take(db, "notification"), clientUserID: o.clientUserID, type, message: noticeMessage(type), orderID: o.orderID, createdTime: time, isRead: false });
}

function tellDriver(db: Database, worker: string, o: Order, time: number, type: DeliveryNoticeType, message: string): void {
  db.delivery.notices.push({ notificationID: take(db, "deliveryNotice"), recipient: worker, type, message, orderID: o.orderID, createdTime: time, isRead: false });
}

function tellPicker(db: Database, worker: string, o: Order, time: number, type: WorkerNoticeType, message: string): void {
  db.warehouse.notices.push({ notificationID: take(db, "workerNotice"), recipient: worker, type, message, orderID: o.orderID, createdTime: time, isRead: false });
}

// ----- stock (4.1): physical stock is what is in the warehouse, on the shelf or packed -----------------------

export interface StockChange {
  productID: number;
  kind: StockMove["kind"];
  /** The units of the record (a count: the counted number). */
  units: number;
  physical: number;
  reserved: number;
  by: string;
  time: number;
  reason?: BrokenReason | null;
  note?: string | null;
  orderID?: number | null;
}

/** Changes a product's stock and writes one movement. Physical stock never goes below 0. */
export function moveStock(db: Database, c: StockChange): void {
  const p = db.products.find((x) => x.productID === c.productID)!;
  const before = p.physicalStock;
  p.physicalStock = Math.max(0, before + c.physical);
  hold(db, c.productID, c.reserved);
  db.warehouse.stockMoves.push({ moveID: take(db, "stockMove"), productID: c.productID, kind: c.kind, units: c.units, before, after: p.physicalStock, by: c.by, time: c.time, reason: c.reason ?? null, note: c.note ?? null, orderID: c.orderID ?? null });
}

/** Holds more or fewer units for orders. This alone is no stock movement. */
function hold(db: Database, productID: number, units: number): void {
  const p = db.products.find((x) => x.productID === productID)!;
  p.reservedStock = Math.max(0, p.reservedStock + units);
}

// ----- who collects a package (4.6) --------------------------------------------------------------------------

const openPackages = (db: Database, worker: string) =>
  db.packages.filter((p) => (p.location === "DELIVERY" ? p.heldBy === worker : p.assignedTo === worker && !p.emptied && waitsForCollection(orderOf(db, p)))).length;

/** The workload rule: the fewest open packages, then the lower user ID. `leftOut` is chosen only when nobody else is active. */
export function nextDeliveryWorker(db: Database, leftOut: string | null): string | null {
  const drivers = activeDrivers(db);
  return [...drivers].sort((a, b) => Number(a === leftOut) - Number(b === leftOut) || openPackages(db, a) - openPackages(db, b) || drivers.indexOf(a) - drivers.indexOf(b))[0] ?? null;
}

/** The Delivery Worker collects this waiting package, and is told. */
export function assignPackage(db: Database, pkg: DeliveryPackage, worker: string, time: number): void {
  const o = orderOf(db, pkg);
  Object.assign(pkg, { assignedTo: worker, assignedTime: time });
  tellDriver(db, worker, o, time, "WORKER_PACKAGE_TO_COLLECT", `Package ${pkg.packageID} of order ${o.orderReference} is assigned to you. Collect it at the warehouse.`);
}

/** An Admin gives a waiting package to another Delivery Worker. */
export function changeDeliveryWorker(db: Database, pkg: DeliveryPackage, worker: string, time: number): void {
  const o = orderOf(db, pkg);
  if (pkg.assignedTo) tellDriver(db, pkg.assignedTo, o, time, "WORKER_PACKAGE_MOVED", `Package ${pkg.packageID} of order ${o.orderReference} was moved to another Delivery Worker. You no longer collect it.`);
  assignPackage(db, pkg, worker, time);
}

/** Gives every waiting package without an active Delivery Worker one, the longest wait first. Call it before each read. */
export function assignWaitingPackages(db: Database, time: number): void {
  const drivers = activeDrivers(db);
  const waiting = db.packages.filter((p) => !p.emptied && p.location === "WAREHOUSE" && waitsForCollection(orderOf(db, p)) && (!p.assignedTo || !drivers.includes(p.assignedTo)));
  for (const pkg of waiting) pkg.readySince ??= Math.max(taskOf(db, orderOf(db, pkg))?.packedTime ?? time, pkg.returnedTime ?? 0);
  waiting.sort((a, b) => a.readySince! - b.readySince! || a.packageID - b.packageID);
  for (const pkg of waiting) {
    const o = orderOf(db, pkg);
    const failedBy = o.orderStatus === "READY_FOR_REDELIVERY" ? (db.attempts.filter((a) => a.orderID === o.orderID && a.outcome === "FAILED").at(-1)?.workerUsername ?? null) : null;
    const worker = nextDeliveryWorker(db, failedBy);
    if (worker) assignPackage(db, pkg, worker, time);
    else Object.assign(pkg, { assignedTo: null, assignedTime: null });
  }
}

/** The package no longer waits for a collection. */
const stopWaiting = (pkg: DeliveryPackage) => Object.assign(pkg, { assignedTo: null, assignedTime: null, readySince: null });

/** The package waits at the warehouse from now on. Set the order's status first. `chosen` goes before the workload rule. */
function startWaiting(db: Database, pkg: DeliveryPackage, time: number, chosen: string | null = null): void {
  stopWaiting(pkg);
  pkg.readySince = time;
  if (chosen && activeDrivers(db).includes(chosen)) assignPackage(db, pkg, chosen, time);
  else assignWaitingPackages(db, time);
}

/** An order has one package row for life, so its package ID stays when it is packed again. */
function ensurePackage(db: Database, o: Order): DeliveryPackage {
  const row = packageRow(db, o);
  if (row) {
    row.emptied = false;
    return row;
  }
  const pkg: DeliveryPackage = { packageID: take(db, "package"), packageCode: `PKG-${o.orderReference.slice(4)}`, orderID: o.orderID, location: "WAREHOUSE", heldBy: null, responsibleWorker: null, lastReassignedTime: null, lastReassignedBy: null, returnedTime: null, lastReminderTime: null };
  db.packages.push(pkg);
  return pkg;
}

/** Confirm packing: the order is Ready for pickup and its package gets a Delivery Worker (`chosen` only in the test tools). */
export function packOrder(db: Database, o: Order, time: number, chosen: string | null = null): DeliveryPackage {
  const pkg = ensurePackage(db, o);
  o.orderStatus = "READY_FOR_PICKUP";
  startWaiting(db, pkg, time, chosen);
  return pkg;
}

/** The Delivery Worker takes the package: its units leave the warehouse and the order is Shipped. */
export function collectPackage(db: Database, pkg: DeliveryPackage, worker: string, time: number): void {
  const o = orderOf(db, pkg);
  for (const i of itemsOf(db, o)) moveStock(db, { productID: i.productID, kind: "PICKUP", units: i.quantity, physical: -i.quantity, reserved: -i.quantity, by: worker, time, orderID: o.orderID });
  Object.assign(pkg, { location: "DELIVERY", heldBy: worker, responsibleWorker: worker, assignedTo: worker, readySince: null });
  o.orderStatus = "SHIPPED";
  event(db, o, time, "Package event: Picked up.", worker);
  tellClient(db, o, time, "SHIPPED");
}

// ----- the way back (4.7) ------------------------------------------------------------------------------------

/** The Delivery Worker hands the package back and stays responsible until the Warehouse checks it. */
export function handBack(db: Database, o: Order, worker: string, reason: string, time: number, recordedByAdmin = false): ReturnReceipt {
  const pkg = packageRow(db, o)!;
  const row: ReturnReceipt = { returnID: take(db, "returnReceipt"), packageID: pkg.packageID, orderID: o.orderID, reportedBy: worker, reportedTime: time, reason, failedAttempt: o.orderStatus === "DELIVERY_FAILED", status: "AWAITING_WAREHOUSE", receivedBy: null, receivedTime: null, lines: null, packaging: null, note: null, discrepancy: false, result: null, recordedByAdmin };
  db.warehouse.returns.push(row);
  event(db, o, time, "Package event: Return requested.", worker);
  if (o.orderStatus !== "CANCELLED") o.orderStatus = "AWAITING_WAREHOUSE";
  for (const u of db.users.filter((x) => x.role === "WAREHOUSE_WORKER" && x.accountStatus === "ACTIVE"))
    tellPicker(db, u.username, o, time, "WAREHOUSE_RETURN_COMING", `Package ${pkg.packageID} of order ${o.orderReference} is on its way back. Check it when it arrives.`);
  return row;
}

/** The Warehouse counted a returned package. The three numbers of each line add up to its quantity. */
export function checkReturn(db: Database, row: ReturnReceipt, lines: Array<{ orderItemID: number; good: number; broken: number; missing: number }>, note: string | null, worker: string, time: number): ReturnResult {
  const o = db.orders.find((x) => x.orderID === row.orderID)!;
  const pkg = packageRow(db, o)!;
  const cancelled = o.orderStatus === "CANCELLED";
  const bad = lines.some((l) => l.broken + l.missing > 0);
  // An Admin can choose the next Delivery Worker while somebody still has the package.
  const chosen = pkg.lastReassignedTime && pkg.lastReassignedTime >= lastPickup(db, o) ? pkg.responsibleWorker : null;
  const result: ReturnResult = cancelled ? "CANCELLED" : bad ? "RETURN_DAMAGED" : "READY_FOR_REDELIVERY";
  row.lines = lines.map((l) => {
    const item = db.orderItems.find((i) => i.orderItemID === l.orderItemID)!;
    const base = { productID: item.productID, by: worker, time, orderID: o.orderID };
    if (l.good > 0) moveStock(db, { ...base, kind: "PUT_BACK", units: l.good, physical: l.good, reserved: cancelled ? 0 : l.good });
    // Broken and missing units left physical stock at the collection, so only the record is new.
    if (l.broken > 0) moveStock(db, { ...base, kind: "BROKEN", units: l.broken, physical: 0, reserved: 0, reason: "BROKEN", note });
    if (l.missing > 0) moveStock(db, { ...base, kind: "BROKEN", units: l.missing, physical: 0, reserved: 0, reason: "MISSING", note });
    item.lostQuantity = l.broken + l.missing;
    return { productID: item.productID, expected: item.quantity, received: l.good + l.broken, damaged: l.broken };
  });
  Object.assign(row, { status: "RECEIVED", receivedBy: worker, receivedTime: time, packaging: bad ? "DAMAGED" : "INTACT", note, discrepancy: bad, result });
  Object.assign(pkg, { location: "WAREHOUSE", heldBy: null, returnedTime: time, emptied: cancelled });
  event(db, o, time, "Package event: Return received.", worker);
  stopWaiting(pkg);
  if (result !== "CANCELLED") o.orderStatus = result;
  if (result === "READY_FOR_REDELIVERY") {
    startWaiting(db, pkg, time, chosen);
    tellClient(db, o, time, "READY_FOR_REDELIVERY");
  }
  return result;
}

// ----- Cancel picking (4.8) ----------------------------------------------------------------------------------

function newTask(db: Database, o: Order): PickingTask {
  const task: PickingTask = { pickingTaskID: take(db, "pickingTask"), orderID: o.orderID, taskStatus: "IN_PROGRESS", startedTime: null, packedTime: null };
  db.pickingTasks.push(task);
  return task;
}

const openAssignment = (db: Database, task: PickingTask | null) => (task ? db.pickingAssignments.find((a) => a.pickingTaskID === task.pickingTaskID && a.endedTime === null) : undefined);

/** The broken or missing units leave the stock and the order's hold; the good ones stay held until an Admin decides. */
export function cancelPicking(db: Database, o: Order, input: { reason: PickingFailureReason; note: string | null; units: Array<{ orderItemID: number; units: number }> }, worker: string, time: number): void {
  const task = taskOf(db, o) ?? newTask(db, o);
  const open = openAssignment(db, task);
  if (open) open.endedTime = time;
  const units = input.units.filter((u) => u.units > 0);
  task.taskStatus = "FAILED";
  task.failure = { reason: input.reason, note: input.note, failedBy: worker, failedTime: time, units };
  const reason: BrokenReason = input.reason === "ITEMS_DAMAGED" ? "BROKEN" : input.reason === "ITEMS_MISSING" ? "MISSING" : "OTHER";
  for (const u of units) {
    const item = db.orderItems.find((i) => i.orderItemID === u.orderItemID)!;
    item.lostQuantity = u.units;
    moveStock(db, { productID: item.productID, kind: "BROKEN", units: u.units, physical: -u.units, reserved: -u.units, by: worker, time, reason, note: input.note, orderID: o.orderID });
  }
  const pkg = packageOf(db, o);
  if (pkg) stopWaiting(pkg);
  o.orderStatus = "PICKING_FAILED";
  event(db, o, time, "Picking cancelled.", worker);
}

// ----- an Admin sets the status (4.3), in a simple form for the test tools ------------------------------------

/** Every payment that counts is refunded, because a client can have paid twice. One that an Admin recorded just ends. */
function setPayments(db: Database, o: Order, status: OrderStatus, admin: string, time: number): NotificationType | null {
  const paid = !NOT_PAID.includes(status);
  const hadRefund = db.refunds.some((r) => r.orderID === o.orderID);
  for (const p of db.payments.filter((x) => x.orderID === o.orderID && x.paymentStatus === "PENDING")) {
    p.paymentStatus = "FAILED";
    p.endedTime = time;
    for (const h of p.holds ?? []) {
      if (!h.released) hold(db, h.productID, -h.quantity);
      h.released = true;
    }
  }
  const counting = db.payments.filter((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED" && !db.refunds.some((r) => r.paymentID === p.paymentID));
  if (paid) {
    if (counting.length === 0) db.payments.push({ paymentID: take(db, "payment"), orderID: o.orderID, amount: o.totalAmount, paymentStatus: "ACCEPTED", createdTime: time, endedTime: time, recordedBy: admin });
    return null;
  }
  const toRefund = counting.filter((p) => !p.recordedBy);
  for (const p of toRefund)
    db.refunds.push({ refundID: take(db, "refund"), paymentID: p.paymentID, orderID: o.orderID, amount: p.amount, refundStatus: "REQUESTED", createdTime: time, completedTime: null, requestedBy: admin, lastCheckTime: null, lastProviderAnswer: null, providerAnswer: "PENDING", replacedByRefundID: null });
  for (const p of counting.filter((x) => x.recordedBy)) p.paymentStatus = "FAILED";
  if (status === "AWAITING_PAYMENT") return toRefund.length > 0 ? "CLIENT_PAYMENT_REFUNDED" : null;
  if (toRefund.length > 0) return "CLIENT_ORDER_CANCELLED";
  if (hadRefund) return "CLIENT_ORDER_CANCELLED_REFUND_EXISTS";
  return counting.length > 0 ? "CLIENT_ORDER_CANCELLED_RECORDED" : "CLIENT_ORDER_CANCELLED_UNPAID";
}

/** The order's units: held for it, free for any order, or out of the warehouse. */
function setUnits(db: Database, o: Order, target: "HELD" | "FREE" | "OUT", isOut: boolean, admin: string, time: number): void {
  for (const i of itemsOf(db, o)) {
    const held = isOut || NOT_PAID.includes(o.orderStatus) ? 0 : i.quantity - (i.lostQuantity ?? 0);
    const physical = (isOut ? i.quantity : 0) - (target === "OUT" ? i.quantity : 0);
    const reserved = (target === "HELD" ? i.quantity : 0) - held;
    if (physical === 0) hold(db, i.productID, reserved);
    else moveStock(db, { productID: i.productID, kind: physical > 0 ? "PUT_BACK" : "PICKUP", units: i.quantity, physical, reserved, by: admin, time, orderID: o.orderID });
    i.lostQuantity = 0;
  }
}

function setTask(db: Database, o: Order, status: OrderStatus, worker: string | null, admin: string, reason: string, time: number): void {
  const items = itemsOf(db, o);
  const open = openAssignment(db, taskOf(db, o));
  const keeps = status === "PICKING" && open?.workerUsername === worker;
  if (open && !keeps) {
    open.endedTime = time;
    tellPicker(db, open.workerUsername, o, time, "WORKER_ORDER_CHANGED", changedWords(o, status));
  }
  if (NOT_PAID.includes(status) || status === "READY_FOR_PICKING") {
    const task = taskOf(db, o);
    if (task) task.taskStatus = "CANCELLED";
    if (status !== "CANCELLED") items.forEach((i) => (i.pickedQuantity = 0));
    return;
  }
  const task = taskOf(db, o) ?? newTask(db, o);
  const assign = (to: string, ended: number | null) => db.pickingAssignments.push({ assignmentID: take(db, "assignment"), pickingTaskID: task.pickingTaskID, workerUsername: to, assignedTime: time, endedTime: ended, assignedBy: admin, reason });
  task.startedTime ??= time;
  task.failure = null;
  if (status === "PICKING") {
    task.taskStatus = "IN_PROGRESS";
    task.packedTime = null;
    if (keeps || !worker) return;
    assign(worker, null);
    tellPicker(db, worker, o, time, "WORKER_PICKING_TASK_ASSIGNED", workerNoticeMessage("WORKER_PICKING_TASK_ASSIGNED", o.orderReference));
  } else if (status === "PICKING_FAILED") {
    task.taskStatus = "FAILED";
    task.failure = { reason: "OTHER", note: reason, failedBy: admin, failedTime: time, units: [] };
  } else {
    task.taskStatus = "PACKED";
    if (!task.packedTime) assign(admin, time);
    task.packedTime ??= time;
    items.forEach((i) => (i.pickedQuantity = i.quantity));
  }
}

const changedWords = (o: Order, status: OrderStatus) => `An Admin changed order ${o.orderReference} to ${statusLook(status).label}. You have no more work on it.`;

function setPackage(db: Database, o: Order, status: OrderStatus, worker: string | null, admin: string, reason: string, time: number): void {
  const onRoad = ON_THE_ROAD.includes(status);
  const failed = status === "DELIVERY_FAILED" || status === "AWAITING_WAREHOUSE";
  const row = packageRow(db, o);
  const wasOut = row?.location === "DELIVERY";
  const driver = wasOut ? row.heldBy : null;
  const back = openReturn(db, o);

  const trip = db.attempts.find((a) => a.orderID === o.orderID && a.endedTime === null);
  if (trip) Object.assign(trip, { endedTime: time, outcome: failed ? "FAILED" : status === "DELIVERED" ? "DELIVERED" : "STOPPED", reason: failed ? "Other" : null, note: "Recorded by an Admin." });

  if (status === "CANCELLED" && wasOut) {
    // The goods stay with the client, or the Delivery Worker brings the package back.
    o.orderStatus = status;
    if (driver && !back) handBack(db, o, driver, "The order was cancelled.", time, true);
    if (driver) tellDriver(db, driver, o, time, "WORKER_BRING_BACK", `Order ${o.orderReference} was cancelled. Bring package ${row.packageID} back to the warehouse.`);
    return;
  }

  // An open return ends, unless this worker's return goes on.
  const goesOn = status === "AWAITING_WAREHOUSE" && back !== null && back.reportedBy === worker;
  if (goesOn) Object.assign(back, { reason, failedAttempt: true, recordedByAdmin: true });
  else if (back) {
    const checked = status === "READY_FOR_REDELIVERY" || status === "RETURN_DAMAGED";
    Object.assign(back, { status: checked ? "RECEIVED" : "CLOSED", receivedBy: admin, receivedTime: time, result: checked ? status : null, lines: checked ? itemsOf(db, o).map((i) => ({ productID: i.productID, expected: i.quantity, received: i.quantity, damaged: 0 })) : null });
  }

  const empty = NOT_PAID.includes(status) || status === "READY_FOR_PICKING" || status === "PICKING";
  const pkg = empty || status === "PICKING_FAILED" ? row : ensurePackage(db, o);
  if (!pkg) {
    o.orderStatus = status;
    return;
  }
  stopWaiting(pkg);
  if (empty) pkg.emptied = true;
  if (onRoad) {
    if (driver !== worker) {
      event(db, o, time, "Package event: Picked up.", worker);
      if (worker) tellDriver(db, worker, o, time, "WORKER_PACKAGE_WITH_YOU", `An Admin recorded that you have package ${pkg.packageID} of order ${o.orderReference}.`);
    }
    Object.assign(pkg, { location: "DELIVERY", heldBy: worker, responsibleWorker: worker, assignedTo: worker });
  } else if (status === "DELIVERED") Object.assign(pkg, { location: "DELIVERY", heldBy: null });
  else {
    if (wasOut) {
      pkg.returnedTime = time;
      event(db, o, time, "Package event: Return received.", admin);
    }
    Object.assign(pkg, { location: "WAREHOUSE", heldBy: null });
  }

  const wanted = failed ? "FAILED" : status === "DELIVERED" ? "DELIVERED" : null;
  const trips = db.attempts.filter((a) => a.orderID === o.orderID && (status === "DELIVERED" || a.startedTime >= lastPickup(db, o)));
  if (status === "OUT_FOR_DELIVERY" || (wanted && trips.at(-1)?.outcome !== wanted))
    db.attempts.push({ attemptID: take(db, "attempt"), orderID: o.orderID, workerUsername: worker ?? driver ?? admin, startedTime: time, endedTime: wanted ? time : null, outcome: wanted, reason: wanted === "FAILED" ? "Other" : null, note: "Recorded by an Admin." });
  o.orderStatus = status;
  if (status === "AWAITING_WAREHOUSE" && !goesOn && worker) handBack(db, o, worker, reason, time, true).failedAttempt = true;
  if (waitsForCollection(o)) startWaiting(db, pkg, time);
}

/** The Delivery Worker who has the order's package, or collects it next. */
function driverOf(db: Database, o: Order): string | null {
  const pkg = packageOf(db, o);
  return (pkg?.location === "DELIVERY" ? pkg.heldBy : waitsForCollection(o) ? pkg?.assignedTo : null) ?? null;
}

/** Brings the whole order in line with the new status, so the next role can carry on from there. */
export function setOrderStatus(db: Database, o: Order, status: OrderStatus, worker: string | null, admin: string, reason: string, time: number): void {
  const from = o.orderStatus;
  const before = driverOf(db, o);
  const isOut = packageRow(db, o)?.location === "DELIVERY";
  const out = ON_THE_ROAD.includes(status) || status === "DELIVERED" || (status === "CANCELLED" && isOut);
  const words = setPayments(db, o, status, admin, time);
  setUnits(db, o, out ? "OUT" : NOT_PAID.includes(status) ? "FREE" : "HELD", isOut, admin, time);
  setTask(db, o, status, worker, admin, reason, time);
  setPackage(db, o, status, worker, admin, reason, time);
  for (const c of db.shortageCases.filter((x) => x.orderID === o.orderID && (x.caseStatus === "OPEN" || x.caseStatus === "WAITING_RESTOCK"))) Object.assign(c, { caseStatus: status === "CANCELLED" ? "CANCELLED" : "RESOLVED", decisionReason: reason });
  if (status === "AWAITING_PAYMENT") o.paymentDeadline = time + PAYMENT_WINDOW;
  o.adminStatus = status;
  o.adminTookFrom = before !== driverOf(db, o) ? before : null;
  if (o.adminTookFrom) tellDriver(db, o.adminTookFrom, o, time, "WORKER_ORDER_CHANGED", changedWords(o, status));
  event(db, o, time, `Status changed from ${statusLook(from).label} to ${statusLook(status).label}. Reason: ${reason}`, admin);
  const notice = status === "SHIPPED" || status === "DELIVERY_FAILED" || status === "READY_FOR_REDELIVERY" || status === "DELIVERED" ? status : words;
  if (notice) tellClient(db, o, time, notice);
}
