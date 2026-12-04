// The Warehouse API. Each function is one Spring Boot endpoint of the Warehouse Worker (method and path in its comment; W
// numbers as in BACKEND_CHANGES_FOR_CODEX.md 6.1), answers with the same fields, and follows the same rules. What packing, a
// return check, Cancel picking and the stock actions change is in src/sample/fulfilment.ts, which every role shares. Pages never
// touch the sample world directly: they read and act only through this file.

import { commit, db, nextID, respond } from "../../sample/store";
import type { Order, OrderItem, PickingTask as TaskRow, Product, User } from "../../sample/types";
import { assignWaitingPackages, cancelPicking as cancelOrderPicking, checkReturn as checkOrderReturn, moveStock, packageOf, packOrder, waitsForCollection, type StockChange } from "../../sample/fulfilment";
import type { ReturnReceipt } from "../../sample/warehouseWorld";
import { noticeMessage } from "../../sample/clientWorld";
import { restartSessionTimer } from "../../shared/session";
import { now, startOfToday } from "../../shared/lib/clock";
import { plural, TIME } from "../../shared/lib/format";
import { displayCode, hidePrivateValue } from "../../shared/lib/privacy";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { statusLook } from "../../shared/lib/status";
import { WAREHOUSE_LIVE } from "../../shared/liveMode";
import { liveWarehouse } from "./live";
import type {
  Activity,
  ActivityRow,
  BrokenReason,
  CancelPickingInput,
  CheckReturnAnswer,
  CheckReturnInput,
  NewOrderRow,
  Notices,
  OrderList,
  OrderRow,
  OrderView,
  PackingEvent,
  PackingView,
  PickingFailure,
  PickingTask,
  ReadyPackages,
  ReturnLine,
  ReturnRow,
  Returns,
  ScanAnswerData,
  StockAnswer,
  StockHistory,
  StockList,
  StockMove,
  StockRow,
  Summary,
  TaskLine,
  WarehouseResourceId,
  WarehouseWork,
} from "./types";

// ----- session, requests and common reads --------------------------------------------------------------------

function guard(): { user: User } | { refusal: ActionResult<never> } {
  const session = db.session;
  if (!session) return { refusal: fail("Your session has ended. Please log in again.", { status: 401, code: "SHARED_SESSION_ENDED" }) };
  if (session.mustChangePassword) return { refusal: fail("Choose your own password first.", { status: 403, code: "SHARED_PASSWORD_CHANGE_REQUIRED" }) };
  const user = db.users.find((u) => u.userID === session.userID);
  if (!user || session.role !== "WAREHOUSE_WORKER") return { refusal: fail("You are not allowed to open that page.", { status: 403, code: "SHARED_ACCESS_DENIED" }) };
  return { user };
}

/** A read: answers after a short wait and restarts the session timer, like every answered request. */
function read<T>(work: (user: User) => ActionResult<T>, delayMs = 140): Promise<ActionResult<T>> {
  const g = guard();
  const result = "refusal" in g ? (g.refusal as ActionResult<T>) : work(g.user);
  if (db.session) restartSessionTimer();
  return respond(result, delayMs);
}

/** A change: runs, tells every page, restarts the session timer and answers after a short wait. */
function change<T>(work: (user: User) => ActionResult<T>, delayMs = 300): Promise<ActionResult<T>> {
  const g = guard();
  const result = "refusal" in g ? (g.refusal as ActionResult<T>) : work(g.user);
  commit();
  if (db.session) restartSessionTimer();
  return respond(result, delayMs);
}

const LIST_LIMIT = 200;
const HISTORY_LIMIT = 500;
const NEW_ORDER_DAYS = 7;

const productOf = (id: number): Product => db.products.find((p) => p.productID === id)!;
const itemsOf = (o: Order): OrderItem[] => db.orderItems.filter((i) => i.orderID === o.orderID).sort((a, b) => a.orderItemID - b.orderItemID);
const orderOfID = (id: number): Order => db.orders.find((o) => o.orderID === id)!;
const taskOf = (o: Order): TaskRow | null =>
  db.pickingTasks.filter((t) => t.orderID === o.orderID && t.taskStatus !== "CANCELLED").at(-1) ?? null;
const assignmentsOf = (task: TaskRow) => db.pickingAssignments.filter((a) => a.pickingTaskID === task.pickingTaskID).sort((a, b) => a.assignedTime - b.assignedTime || a.assignmentID - b.assignmentID);
const openAssignment = (task: TaskRow | null) => (task ? (assignmentsOf(task).find((a) => a.endedTime === null) ?? null) : null);
const lastAssignment = (task: TaskRow | null) => (task ? (assignmentsOf(task).at(-1) ?? null) : null);
const unitsOf = (o: Order) => itemsOf(o).reduce((sum, i) => sum + i.quantity, 0);
const pickedOf = (o: Order) => itemsOf(o).reduce((sum, i) => sum + i.pickedQuantity, 0);
const acceptedPaymentTime = (o: Order) =>
  db.payments.filter((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED").reduce<number | null>((max, p) => (p.endedTime && (!max || p.endedTime > max) ? p.endedTime : max), null);
const openShortages = (o: Order) => db.shortageCases.filter((c) => c.orderID === o.orderID && (c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK"));

function event(o: Order, text: string, actor: string | null) {
  db.events.push({ eventID: nextID("event"), orderID: o.orderID, time: now(), text, actor });
}

function audit(actor: string, action: string, target: "PICKING_TASK" | "PACKAGE" | "PRODUCT" | "ORDER" | "SHORTAGE_CASE", id: number | string, oldValue: unknown, newValue: unknown) {
  db.auditLog.push({
    auditLogID: nextID("audit"),
    time: now(),
    actorUsername: actor,
    action,
    targetType: target,
    targetID: String(id),
    oldValue: oldValue === null ? null : JSON.stringify(oldValue),
    newValue: newValue === null ? null : JSON.stringify(newValue),
    isTest: false,
  });
}

/** A client notice, in the same shape as the Client API's addNotice (the Client pages read it). */
export function clientNotice(o: Order, type: "SHIPPED" | "DELIVERY_FAILED" | "PAYMENT_CONFIRMED", failure: string | null = null) {
  db.notifications.push({ notificationID: nextID("notification"), clientUserID: o.clientUserID, type, message: noticeMessage(type, failure), orderID: o.orderID, createdTime: now(), isRead: false });
}

function findOrder(reference: string): Order | null {
  const ref = (reference ?? "").trim();
  return db.orders.find((o) => o.orderReference === ref && o.orderStatus !== "AWAITING_PAYMENT") ?? null;
}

const notFound = (reference: string) => fail<never>(`No order with ID ${displayCode(reference)}.`, { status: 404, code: "WAREHOUSE_ORDER_NOT_FOUND" });

// ----- task state (WarehousePickingService Section 6) -------------------------------------------------------

interface TaskState {
  order: Order;
  task: TaskRow | null;
  openWorker: string | null;
  lastWorker: string | null;
}

const stateOf = (o: Order): TaskState => {
  const task = taskOf(o);
  return { order: o, task, openWorker: openAssignment(task)?.workerUsername ?? null, lastWorker: lastAssignment(task)?.workerUsername ?? null };
};
const isAvailable = (s: TaskState) => s.order.orderStatus === "READY_FOR_PICKING" && (!s.task || s.task.startedTime === null) && s.openWorker === null;
const isMineActive = (s: TaskState, me: string) => s.order.orderStatus === "PICKING" && s.task?.taskStatus === "IN_PROGRESS" && s.openWorker === me;
const isOwnPacked = (s: TaskState, me: string) => s.openWorker === null && s.lastWorker === me && s.task?.taskStatus === "PACKED";

/** An Admin changed the order behind an open page, so the next action says so (contract 5.6). */
function changedByAdmin(o: Order): ActionResult<never> | null {
  if (!o.adminStatus || o.adminStatus !== o.orderStatus) return null;
  return fail(`An Admin changed order ${o.orderReference} to ${statusLook(o.orderStatus).label}.`, { status: 409, code: "WAREHOUSE_ORDER_CHANGED" });
}

function refuseChange(s: TaskState, me: string): ActionResult<never> {
  const changed = changedByAdmin(s.order);
  if (changed) return changed;
  if (s.openWorker !== null && s.openWorker !== me) return fail(`Order ${s.order.orderReference} is being picked by another worker.`, { status: 403, code: "WAREHOUSE_TASK_NOT_YOURS" });
  return fail(`Order ${s.order.orderReference} is not open for picking.`, { status: 409, code: "WAREHOUSE_TASK_CLOSED" });
}

const linesOf = (o: Order): TaskLine[] =>
  itemsOf(o).map((i) => {
    const p = productOf(i.productID);
    return { orderItemID: i.orderItemID, sku: p.SKU, productName: p.name, orderedQuantity: i.quantity, pickedQuantity: i.pickedQuantity };
  });

const returnLines = (o: Order, r: ReturnReceipt): ReturnLine[] =>
  itemsOf(o).map((i) => {
    const p = productOf(i.productID);
    const check = r.lines?.find((l) => l.productID === i.productID);
    return { orderItemID: i.orderItemID, sku: p.SKU, productName: p.name, quantity: i.quantity, goodUnits: check ? check.received - check.damaged : null, brokenUnits: check?.damaged ?? null, missingUnits: check ? check.expected - check.received : null };
  });

const returnsOf = (o: Order) => db.warehouse.returns.filter((r) => r.orderID === o.orderID);
const CUSTODY_EVENT: Record<string, PackingEvent["kind"]> = { "Package event: Picked up.": "COLLECTED", "Package event: Return requested.": "HANDED_BACK", "Package event: Return received.": "RETURN_CHECKED" };

/** Everything that happened to the package since it was packed. */
function packingView(o: Order): PackingView | null {
  const pkg = packageOf(db, o);
  const task = taskOf(o);
  if (!pkg || !task?.packedTime) return null;
  const packed = task.packedTime;
  const eventList = db.events
    .filter((e) => e.orderID === o.orderID && e.time >= packed && CUSTODY_EVENT[e.text])
    .sort((a, b) => a.time - b.time)
    .map((e) => {
      const kind = CUSTODY_EVENT[e.text];
      const row = returnsOf(o).find((r) => r.reportedTime === e.time);
      return { kind, time: e.time, username: e.actor, reason: kind === "HANDED_BACK" ? hidePrivateValue(row?.reason ?? null) : null };
    });
  const waits = waitsForCollection(o);
  const check = returnsOf(o).filter((r) => r.status === "RECEIVED" && r.result && (r.receivedTime ?? 0) >= packed).at(-1);
  return {
    packageID: String(pkg.packageID),
    packageCode: pkg.packageCode,
    packedBy: lastAssignment(task)?.workerUsername ?? null,
    packedTime: packed,
    isRedelivery: eventList.some((e) => e.kind === "COLLECTED"),
    waitsForCollection: waits,
    readyTime: waits ? (pkg.readySince ?? null) : null,
    assignedDeliveryWorker: pkg.assignedTo ?? null,
    assignedTime: pkg.assignedTime ?? null,
    heldBy: pkg.location === "DELIVERY" ? pkg.heldBy : null,
    eventList,
    returnCheck: check ? { result: check.result!, checkedBy: check.receivedBy!, checkedTime: check.receivedTime!, note: hidePrivateValue(check.note), lineList: returnLines(o, check) } : null,
  };
}

function failureView(o: Order): PickingFailure | null {
  const failure = o.orderStatus === "PICKING_FAILED" ? taskOf(o)?.failure : null;
  if (!failure) return null;
  const lineList = failure.units.map((u) => {
    const line = linesOf(o).find((l) => l.orderItemID === u.orderItemID)!;
    return { orderItemID: u.orderItemID, sku: line.sku, productName: line.productName, units: u.units };
  });
  return { reason: failure.reason, note: hidePrivateValue(failure.note), failedBy: failure.failedBy, failedTime: failure.failedTime, lineList };
}

function canCancelPicking(s: TaskState, me: string): boolean {
  if (s.order.orderStatus === "READY_FOR_PICKING") return s.openWorker === null;
  return s.order.orderStatus === "PICKING" ? isMineActive(s, me) : waitsForCollection(s.order);
}

function taskView(o: Order, me: string): PickingTask {
  const s = stateOf(o);
  const lines = linesOf(o);
  const mineActive = isMineActive(s, me);
  const hasOpenShortage = openShortages(o).length > 0;
  const complete = lines.length > 0 && lines.every((l) => l.pickedQuantity === l.orderedQuantity);
  const open = openAssignment(s.task);
  const reassigned = open && open.workerUsername === me && open.assignedBy ? { from: assignmentsOf(s.task!).filter((a) => a.assignmentID !== open.assignmentID).at(-1)?.workerUsername ?? "-", by: open.assignedBy, time: open.assignedTime } : null;
  return {
    orderReference: o.orderReference,
    orderStatus: o.orderStatus,
    taskStatus: s.task?.taskStatus === "FAILED" ? "FAILED" : !s.task || s.task.startedTime === null ? "PENDING" : (s.task.taskStatus as "PACKED"),
    assignedUsername: s.openWorker ?? s.lastWorker,
    isMine: s.openWorker === me || (s.openWorker === null && s.lastWorker === me),
    canScan: isAvailable(s) || mineActive,
    canConfirmPacking: mineActive && complete && !hasOpenShortage,
    canCancelPicking: canCancelPicking(s, me),
    hasOpenShortage,
    startTime: s.task?.startedTime ?? null,
    confirmPackingTime: s.task?.packedTime ?? null,
    lineList: lines,
    packing: packingView(o),
    pickingFailure: failureView(o),
    reassigned,
  };
}

// ----- saved changes (WarehousePickingCommands, warehouse_command) and the lost-answer switch ------------------------

/** One saved result per worker, target and request ID. A refusal changes nothing, so it is not saved and may be sent again. */
function command<T>(me: string, target: string, requestId: string | undefined, payload: unknown[], work: () => ActionResult<T>): ActionResult<T> {
  if (!requestId) return fail("Provide a request ID before modifying picking.", { status: 400, code: "WAREHOUSE_REQUEST_ID_REQUIRED" });
  const key = `${me}:${target}:${requestId}`;
  const payloadKey = JSON.stringify(payload);
  const saved = db.warehouse.commands.find((c) => c.key === key);
  if (saved) {
    if (saved.payloadKey !== payloadKey) return fail("This request ID was already used for a different picking change.", { status: 409, code: "WAREHOUSE_REQUEST_ID_REUSED" });
    return saved.result as ActionResult<T>;
  }
  const result = work();
  if (!result.ok) return result;
  db.warehouse.commands.push({ key, payloadKey, result: result as ActionResult<unknown> });
  return maybeLose(result);
}

/** When the Test tools switch is on, the change above is saved but its answer never reaches the page. */
function maybeLose<T>(result: ActionResult<T>): ActionResult<T> {
  if (!result.ok || !db.switches.loseNextPickingAnswer) return result;
  db.switches.loseNextPickingAnswer = false;
  return fail("The answer did not arrive.", { status: 0, code: "ANSWER_LOST" });
}

// ----- orders, lists and the picking task ------------------------------------------------------------------------

/** GET /api/warehouse/summary */
export function readSummary(): Promise<ActionResult<Summary>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readSummary();
  return read((user) => {
    const available = availableRows().length;
    const mine = myRows(user.username).length;
    const unread = db.warehouse.notices.filter((n) => n.recipient === user.username && !n.isRead).length;
    return ok("", { availableOrderCount: available, myTaskCount: mine, unreadAdminNotificationCount: unread, newOrderReferenceList: newOrderRows(user.username).map((r) => r.orderReference) });
  }, 90);
}

function availableRows(): OrderRow[] {
  return db.orders
    .filter((o) => isAvailable(stateOf(o)))
    .sort((a, b) => a.createdTime - b.createdTime || a.orderReference.localeCompare(b.orderReference))
    .slice(0, LIST_LIMIT)
    .map((o) => ({ orderReference: o.orderReference, orderStatus: o.orderStatus, createdTime: o.createdTime, unitsOrdered: unitsOf(o), unitsPicked: pickedOf(o), isMine: false, remainingItemText: null }));
}

function myRows(me: string): OrderRow[] {
  const rows: Array<OrderRow & { sort: number }> = [];
  for (const o of db.orders) {
    const s = stateOf(o);
    if (!isMineActive(s, me)) continue;
    const next = itemsOf(o).find((i) => i.pickedQuantity < i.quantity);
    const p = next ? productOf(next.productID) : null;
    const assigned = openAssignment(s.task)!.assignedTime;
    rows.push({
      orderReference: o.orderReference,
      orderStatus: o.orderStatus,
      createdTime: o.createdTime,
      unitsOrdered: unitsOf(o),
      unitsPicked: pickedOf(o),
      isMine: true,
      remainingItemText: p ? `${p.SKU} ${p.name}` : null,
      hasOpenShortage: openShortages(o).length > 0,
      assignedTime: assigned,
      sort: assigned,
    });
  }
  return rows.sort((a, b) => a.sort - b.sort || a.orderReference.localeCompare(b.orderReference)).slice(0, LIST_LIMIT).map(({ sort: _sort, ...row }) => row);
}

/** GET /api/warehouse/orders/available: ready for picking, nobody started, oldest first. */
export function readAvailableOrders(): Promise<ActionResult<OrderList>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readAvailableOrders();
  return read(() => {
    const rows = availableRows();
    return ok("", { orderRowList: rows, isLimited: rows.length >= LIST_LIMIT });
  });
}

/** GET /api/warehouse/orders/mine: this worker's tasks in progress, in the order they were assigned. */
export function readMyOrders(): Promise<ActionResult<OrderList>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readMyOrders();
  return read((user) => {
    const rows = myRows(user.username);
    return ok("", { orderRowList: rows, isLimited: rows.length >= LIST_LIMIT });
  });
}

/** GET /api/warehouse/orders: orders from the warehouse stage onward, newest first, at most 500. */
export function readOrderHistory(): Promise<ActionResult<OrderList>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readOrderHistory();
  return read((user) => {
    const rows = db.orders
      .filter((o) => o.orderStatus !== "AWAITING_PAYMENT")
      .sort((a, b) => b.createdTime - a.createdTime || b.orderReference.localeCompare(a.orderReference))
      .slice(0, HISTORY_LIMIT)
      .map((o) => ({ orderReference: o.orderReference, orderStatus: o.orderStatus, createdTime: o.createdTime, unitsOrdered: unitsOf(o), unitsPicked: pickedOf(o), isMine: stateOf(o).openWorker === user.username, remainingItemText: null }));
    return ok("", { orderRowList: rows, isLimited: rows.length >= HISTORY_LIMIT });
  });
}

const PACKED_STATUSES: string[] = ["READY_FOR_PICKUP", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERY_FAILED", "AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY", "RETURN_DAMAGED"];

/** W12 GET /api/warehouse/orders/{orderReference}: items and milestones (without who did them). */
export function readOrder(reference: string): Promise<ActionResult<OrderView>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readOrder(reference);
  return read(() => {
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    const task = taskOf(o);
    const ready = acceptedPaymentTime(o);
    const timeline: ActivityRow[] = [{ time: o.createdTime, orderReference: o.orderReference, kind: "CREATED", text: "Order created." }];
    if (ready) timeline.push({ time: ready, orderReference: o.orderReference, kind: "READY_FOR_PICKING", text: "Order ready for picking." });
    if (task?.startedTime) timeline.push({ time: task.startedTime, orderReference: o.orderReference, kind: "PICKING_STARTED", text: "Picking started." });
    if (task?.packedTime) timeline.push({ time: task.packedTime, orderReference: o.orderReference, kind: "PACKED", text: "Packing confirmed. Order ready for delivery pickup." });
    for (const e of db.events.filter((x) => x.orderID === o.orderID)) {
      const kind = e.text === "Picking cancelled." ? "PICKING_FAILED" : CUSTODY_EVENT[e.text];
      if (!kind) continue;
      const bad = returnsOf(o).find((r) => r.receivedTime === e.time)?.discrepancy;
      const text = { PICKING_FAILED: "Picking cancelled.", COLLECTED: "Collected for delivery.", HANDED_BACK: "Handed back to the warehouse.", RETURN_CHECKED: bad ? "Return checked: items broken or missing." : "Return checked: all items good." }[kind];
      timeline.push({ time: e.time, orderReference: o.orderReference, kind, text });
    }
    for (const a of db.attempts.filter((x) => x.orderID === o.orderID && x.outcome === "DELIVERED" && x.endedTime)) timeline.push({ time: a.endedTime!, orderReference: o.orderReference, kind: "DELIVERED", text: "Delivered." });
    timeline.sort((a, b) => a.time - b.time);
    const canViewPacking = PACKED_STATUSES.includes(o.orderStatus) || (o.orderStatus === "PICKING_FAILED" && Boolean(task?.packedTime));
    return ok("", { orderReference: o.orderReference, orderStatus: o.orderStatus, createdTime: o.createdTime, lineList: linesOf(o), timelineRowList: timeline, canViewPacking });
  });
}

/** W13 GET /api/warehouse/orders/{orderReference}/picking-task: refused while another worker picks it, and once it is over. */
export function readPickingTask(reference: string): Promise<ActionResult<PickingTask>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readPickingTask(reference);
  return read((user) => {
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    const s = stateOf(o);
    if (o.orderStatus === "DELIVERED" || o.orderStatus === "CANCELLED" || (o.orderStatus === "PICKING" && s.openWorker !== user.username)) return refuseChange(s, user.username);
    assignWaitingPackages(db, now());
    return ok("", taskView(o, user.username));
  });
}

/** W14 POST /api/warehouse/orders/{orderReference}/picking-task/scans { scannedIdentifier, requestId } */
export function recordScan(reference: string, scannedIdentifier: string, requestId: string): Promise<ActionResult<ScanAnswerData>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.recordScan(reference, scannedIdentifier, requestId);
  return change((user) => {
    const me = user.username;
    if (!scannedIdentifier || !scannedIdentifier.trim()) return fail("Scan or enter a SKU.", { status: 400, code: "WAREHOUSE_SCAN_EMPTY" });
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    const stored = scannedIdentifier.slice(0, 160);
    return command(me, o.orderReference, requestId, ["scan", scannedIdentifier], () => {
      const s = stateOf(o);
      const available = isAvailable(s);
      if (!available && !isMineActive(s, me)) return refuseChange(s, me);
      if (!acceptedPaymentTime(o)) return fail("Picking and packing require an accepted payment and matching held reservations.", { status: 409, code: "WAREHOUSE_PAYMENT_OR_HOLDS_UNRESOLVED" });
      const item = itemsOf(o).find((i) => productOf(i.productID).SKU === scannedIdentifier);
      const scan = (result: "ACCEPTED" | "REJECTED", sku: string | null, reason: string | null) =>
        db.pickingScans.push({ scanID: nextID("scan"), time: now(), orderID: o.orderID, workerUsername: me, scannedText: stored, productSKU: sku, result, reason, originalScanID: null });
      if (!item) {
        const quoted = displayCode(stored);
        scan("REJECTED", null, `Wrong product. ${quoted} is not on this order. No unit was added.`);
        return ok(`${quoted} is not on this order. Check the product label.`, { result: "REJECTED" as const, message: `${quoted} is not on this order. Check the product label.`, task: taskView(o, me) });
      }
      const p = productOf(item.productID);
      if (item.pickedQuantity >= item.quantity) {
        scan("REJECTED", p.SKU, `Extra unit. All ${item.quantity} units of ${p.SKU} ${p.name} were already picked. No unit was added.`);
        const message = `${p.SKU}: all ordered units have already been picked.`;
        return ok(message, { result: "REJECTED" as const, message, task: taskView(o, me) });
      }
      if (available) startPicking(o, me);
      scan("ACCEPTED", p.SKU, null);
      item.pickedQuantity += 1;
      const task = taskView(o, me);
      const complete = task.lineList.every((l) => l.pickedQuantity === l.orderedQuantity);
      const message = `Picked 1 unit of ${p.SKU}. ${item.pickedQuantity} of ${item.quantity} picked for this item.${complete ? " All units picked." : ""}`;
      return ok(message, { result: "ACCEPTED" as const, message, task });
    });
  }, 220);
}

function startPicking(o: Order, me: string) {
  let task = db.pickingTasks.find((t) => t.orderID === o.orderID && t.taskStatus !== "CANCELLED" && t.startedTime === null) ?? null;
  if (!task) {
    task = { pickingTaskID: nextID("pickingTask"), orderID: o.orderID, taskStatus: "IN_PROGRESS", startedTime: now(), packedTime: null };
    db.pickingTasks.push(task);
  } else {
    task.taskStatus = "IN_PROGRESS";
    task.startedTime = now();
  }
  db.pickingAssignments.push({ assignmentID: nextID("assignment"), pickingTaskID: task.pickingTaskID, workerUsername: me, assignedTime: now(), endedTime: null, assignedBy: null, reason: null });
  o.orderStatus = "PICKING";
  // The same event texts as the seed, so the Client's tracking and the Admin's timeline read them.
  event(o, `Picking task assigned to ${me}.`, me);
  event(o, "Picking started.", me);
  audit(me, "PICKING_STARTED", "PICKING_TASK", task.pickingTaskID, { orderStatus: "READY_FOR_PICKING", taskStatus: "PENDING" }, { orderStatus: "PICKING", taskStatus: "IN_PROGRESS" });
}

/** W15 POST /api/warehouse/orders/{ref}/picking-task/items/{orderItemID}/picked-quantity { pickedQuantity, reason, requestId } */
export function lowerPickedQuantity(reference: string, orderItemID: WarehouseResourceId, pickedQuantity: number, reason: string, requestId: string): Promise<ActionResult<ScanAnswerData>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.lowerPickedQuantity(reference, orderItemID, pickedQuantity, reason, requestId);
  return change((user) => {
    const me = user.username;
    if (!Number.isInteger(pickedQuantity)) return fail("Provide a lower picked quantity.", { status: 400, code: "WAREHOUSE_PICKED_QUANTITY_INVALID", field: "quantity" });
    const why = (reason ?? "").trim();
    if (!why || why.length > 300) return fail("Give a reversal reason of up to 300 characters.", { status: 400, code: "WAREHOUSE_REVERSAL_REASON_INVALID", field: "reason" });
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    return command(me, o.orderReference, requestId, ["reverse", orderItemID, pickedQuantity, why], () => {
      const s = stateOf(o);
      if (!isMineActive(s, me)) return refuseChange(s, me);
      const item = itemsOf(o).find((i) => String(i.orderItemID) === String(orderItemID));
      if (!item) return fail(`This item is not on order ${o.orderReference}.`, { status: 404, code: "WAREHOUSE_ITEM_NOT_FOUND" });
      if (pickedQuantity < 0 || pickedQuantity >= item.pickedQuantity) return fail(`Choose a quantity lower than the ${item.pickedQuantity} already picked.`, { status: 400, code: "WAREHOUSE_PICKED_QUANTITY_INVALID", field: "quantity" });
      const p = productOf(item.productID);
      const reversedIDs = new Set(db.pickingScans.filter((r) => r.result === "REVERSED" && r.originalScanID).map((r) => r.originalScanID));
      const accepted = db.pickingScans
        .filter((r) => r.orderID === o.orderID && r.result === "ACCEPTED" && r.productSKU === p.SKU && !reversedIDs.has(r.scanID))
        .sort((a, b) => b.time - a.time || b.scanID - a.scanID);
      const count = item.pickedQuantity - pickedQuantity;
      for (const original of accepted.slice(0, count)) {
        db.pickingScans.push({ scanID: nextID("scan"), time: now(), orderID: o.orderID, workerUsername: me, scannedText: p.SKU, productSKU: p.SKU, result: "REVERSED", reason: why, originalScanID: original.scanID });
      }
      audit(me, "PICKED_QUANTITY_LOWERED", "PICKING_TASK", s.task?.pickingTaskID ?? 0, { orderItemID, pickedQuantity: item.pickedQuantity }, { orderItemID, pickedQuantity });
      item.pickedQuantity = pickedQuantity;
      return ok("Picked quantity updated.", { result: "REVERSED" as const, message: "Picked quantity updated.", task: taskView(o, me) });
    });
  }, 260);
}

/** W16 POST /api/warehouse/orders/{ref}/picking-task/confirm-packing (no request ID: a second call answers "already confirmed"). */
export function confirmPacking(reference: string): Promise<ActionResult<ScanAnswerData>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.confirmPacking(reference);
  return change((user) => {
    const me = user.username;
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    const s = stateOf(o);
    if (isOwnPacked(s, me)) return ok("Packing was already confirmed.", { result: "PACKED" as const, message: "Packing was already confirmed.", task: taskView(o, me) });
    if (!isMineActive(s, me)) return refuseChange(s, me);
    if (!acceptedPaymentTime(o)) return fail("Picking and packing require an accepted payment and matching held reservations.", { status: 409, code: "WAREHOUSE_PAYMENT_OR_HOLDS_UNRESOLVED" });
    const items = itemsOf(o);
    if (items.length === 0 || items.some((i) => i.pickedQuantity !== i.quantity)) return fail("Confirmation requires every ordered unit to be picked.", { status: 409, code: "WAREHOUSE_PICKING_INCOMPLETE" });
    if (openShortages(o).length > 0) return fail("A shortage case for this order is waiting for an Admin decision.", { status: 409, code: "WAREHOUSE_SHORTAGE_OPEN" });
    if (packageOf(db, o)) return fail(`Order ${o.orderReference} already has a package.`, { status: 409, code: "WAREHOUSE_PACKAGE_EXISTS" });
    const task = s.task!;
    task.taskStatus = "PACKED";
    task.packedTime = now();
    const open = openAssignment(task);
    if (open) open.endedTime = now();
    packOrder(db, o, now());
    event(o, "Packing confirmed.", me);
    audit(me, "PACKING_CONFIRMED", "PICKING_TASK", task.pickingTaskID, { orderStatus: "PICKING", taskStatus: "IN_PROGRESS" }, { orderStatus: "READY_FOR_PICKUP", taskStatus: "PACKED", custodyStatus: "WAREHOUSE" });
    const message = `Packing confirmed for order ${o.orderReference}.`;
    return maybeLose(ok(message, { result: "PACKED" as const, message, task: taskView(o, me) }));
  }, 360);
}

const CANCEL_REASONS = ["ITEMS_DAMAGED", "ITEMS_MISSING", "OTHER"];

/** W2 POST /api/warehouse/orders/{ref}/picking-task/cancel { reason, note, lines, requestId } */
export function cancelPicking(reference: string, input: CancelPickingInput, requestId: string): Promise<ActionResult<ScanAnswerData>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.cancelPicking(reference, input, requestId);
  return change((user) => {
    const me = user.username;
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    return command(me, o.orderReference, requestId, ["cancel", input], () => {
      const s = stateOf(o);
      if (!canCancelPicking(s, me)) {
        if (o.orderStatus === "PICKING") return refuseChange(s, me);
        return changedByAdmin(o) ?? fail(`Picking of order ${o.orderReference} can no longer be cancelled.`, { status: 409, code: "WAREHOUSE_CANCEL_NOT_ALLOWED" });
      }
      const note = input.note.trim();
      if (!CANCEL_REASONS.includes(input.reason)) return fail("Choose Items damaged, Items missing or Other.", { status: 400, code: "WAREHOUSE_CANCEL_REASON_INVALID", field: "reason" });
      if (input.reason === "OTHER" && (note.length < 5 || note.length > 600)) return fail("Write a note of 5 to 600 characters.", { status: 400, code: "WAREHOUSE_CANCEL_NOTE_INVALID", field: "note" });
      if (note.length > 600) return fail("Use at most 600 characters.", { status: 400, code: "WAREHOUSE_CANCEL_NOTE_INVALID", field: "note" });
      const units = [];
      for (const line of input.lines) {
        const item = itemsOf(o).find((i) => String(i.orderItemID) === String(line.orderItemID));
        if (!item) return fail(`This item is not on order ${o.orderReference}.`, { status: 404, code: "WAREHOUSE_ITEM_NOT_FOUND" });
        if (!Number.isInteger(line.units) || line.units < 0 || line.units > item.quantity) return fail(`Enter 0 to ${item.quantity} units of ${productOf(item.productID).SKU}.`, { status: 400, code: "WAREHOUSE_CANCEL_UNITS_INVALID", field: "units" });
        units.push({ orderItemID: item.orderItemID, units: line.units });
      }
      if (input.reason !== "OTHER" && units.every((u) => u.units === 0)) return fail("Enter at least one damaged or missing unit.", { status: 400, code: "WAREHOUSE_CANCEL_UNITS_INVALID", field: "units" });
      cancelOrderPicking(db, o, { reason: input.reason, note: note || null, units }, me, now());
      audit(me, "PICKING_CANCELLED", "ORDER", o.orderID, null, { reason: input.reason, units });
      const message = `Picking of order ${o.orderReference} is cancelled. An Admin refunds and cancels the order.`;
      return ok(message, { result: "FAILED" as const, message, task: taskView(o, me) });
    });
  }, 360);
}

/** GET /api/warehouse/orders/{ref}/package: the package QR code of a packed order. */
export function readPackage(reference: string): Promise<ActionResult<{ packageQrCode: string }>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readPackage(reference);
  return read(() => {
    const o = findOrder(reference);
    const pkg = o ? packageOf(db, o) : null;
    const task = o ? taskOf(o) : null;
    if (!o || !pkg || task?.taskStatus !== "PACKED") return fail("No packed package matches this order.", { status: 404, code: "WAREHOUSE_PACKAGE_NOT_FOUND" });
    return ok("", { packageQrCode: pkg.packageCode });
  });
}

/** GET /api/warehouse/notifications: this worker's notifications and the new orders of the last 7 days. */
export function readNotifications(): Promise<ActionResult<Notices>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readNotifications();
  return read((user) => {
    const admin = db.warehouse.notices
      .filter((n) => n.recipient === user.username)
      .sort((a, b) => b.createdTime - a.createdTime || b.notificationID - a.notificationID)
      .slice(0, LIST_LIMIT)
      .map((n) => {
        const o = n.orderID ? orderOfID(n.orderID) : null;
        return { notificationID: n.notificationID, type: n.type, message: n.message, createdTime: n.createdTime, isRead: n.isRead, orderReference: o?.orderReference ?? null, orderStatus: o?.orderStatus ?? null };
      });
    return ok("", { adminRowList: admin, newOrderRowList: newOrderRows(user.username) });
  });
}

function newOrderRows(me: string): NewOrderRow[] {
  const since = now() - NEW_ORDER_DAYS * TIME.DAY;
  return db.orders
    .filter((o) => o.orderStatus !== "AWAITING_PAYMENT")
    .map((o) => ({ o, ready: acceptedPaymentTime(o) ?? o.createdTime }))
    .filter(({ ready }) => ready >= since)
    .sort((a, b) => b.ready - a.ready || b.o.orderReference.localeCompare(a.o.orderReference))
    .slice(0, LIST_LIMIT)
    .map(({ o, ready }) => ({ orderReference: o.orderReference, readyTime: ready, unitsOrdered: unitsOf(o), orderStatus: o.orderStatus, isMine: stateOf(o).openWorker === me }));
}

/** POST /api/warehouse/notifications/{notificationID}/read */
export function markNotificationRead(id: WarehouseResourceId): Promise<ActionResult> {
  if (WAREHOUSE_LIVE) return liveWarehouse.markNotificationRead(id);
  return change((user) => {
    const n = db.warehouse.notices.find((x) => String(x.notificationID) === String(id) && x.recipient === user.username);
    if (!n) return fail("This notification could not be found.", { status: 404, code: "WAREHOUSE_NOTIFICATION_NOT_FOUND" });
    n.isRead = true;
    return ok("");
  }, 200);
}

/** POST /api/warehouse/notifications/read-all → { markedCount } */
export function markAllNotificationsRead(): Promise<ActionResult<{ markedCount: number }>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.markAllNotificationsRead();
  return change((user) => {
    const unread = db.warehouse.notices.filter((x) => x.recipient === user.username && !x.isRead);
    unread.forEach((n) => (n.isRead = true));
    return ok("", { markedCount: unread.length });
  }, 220);
}

/** A stored reason as a sentence: a capital first letter and a full stop ("not part of this order" → "Not part of this order."). */
const asSentence = (text: string | null) => {
  const s = text?.trim();
  if (!s) return null;
  return s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? "" : ".");
};

/** A reversal's text: the worker's reason; a system note such as "reverses scan 941" reads as a plain reversal. */
const reversalText = (sku: string | null, reason: string | null) => {
  const why = hidePrivateValue(reason);
  return !why || /^reverses scan \d+$/i.test(why) ? `Pick of ${sku ?? "a product"} reversed.` : `Pick of ${sku ?? "a product"} reversed: ${why}.`;
};

/** W17 GET /api/warehouse/activity: this worker's picking activity today and every refused scan. */
export function readActivity(): Promise<ActionResult<Activity>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readActivity();
  return read((user) => {
    const today = startOfToday();
    const ref = (id: number) => orderOfID(id).orderReference;
    const mine = db.pickingScans.filter((s) => s.workerUsername === user.username);
    const activity: ActivityRow[] = mine
      .filter((s) => (s.result === "ACCEPTED" || s.result === "REVERSED") && s.time >= today)
      .map((s) => ({ time: s.time, orderReference: ref(s.orderID), kind: s.result, text: s.result === "ACCEPTED" ? `Picked 1 unit of ${s.productSKU ?? displayCode(s.scannedText)}.` : reversalText(s.productSKU, s.reason), scanned: s.scannedText }));
    for (const task of db.pickingTasks) {
      // A later Cancel picking does not take a packed order out of today's count.
      if (task.taskStatus !== "CANCELLED" && task.packedTime && task.packedTime >= today && lastAssignment(task)?.workerUsername === user.username)
        activity.push({ time: task.packedTime, orderReference: ref(task.orderID), kind: "PACKED", text: "Packing confirmed. Order ready for delivery pickup." });
      if (task.failure?.failedBy === user.username && task.failure.failedTime >= today)
        activity.push({ time: task.failure.failedTime, orderReference: ref(task.orderID), kind: "PICKING_FAILED", text: "Picking cancelled. An Admin refunds and cancels the order." });
    }
    activity.sort((a, b) => a.time - b.time);
    const errors: ActivityRow[] = mine
      .filter((s) => s.result === "REJECTED")
      .sort((a, b) => b.time - a.time)
      .slice(0, LIST_LIMIT)
      .map((s) => ({ time: s.time, orderReference: ref(s.orderID), kind: "REJECTED", text: asSentence(hidePrivateValue(s.reason)) ?? "Scan rejected.", scanned: s.scannedText }))
      .sort((a, b) => a.time - b.time);
    return ok("", { activityRowList: activity, scanErrorRowList: errors });
  });
}

// ----- counters and the packages that wait for collection --------------------------------------------------------

const readyPackages = () => db.packages.filter((p) => !p.emptied && p.location === "WAREHOUSE" && waitsForCollection(orderOfID(p.orderID)));

/** W1 GET /api/warehouse/work: the counters of the menu and the Overview. */
export function readWarehouseWork(): Promise<ActionResult<WarehouseWork>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readWarehouseWork();
  return read(() => {
    const short = db.products.map(stockRow).filter((p) => p.shortfall > 0).sort((a, b) => b.shortfall - a.shortfall || a.sku.localeCompare(b.sku));
    return ok("", {
      readyForPickup: readyPackages().length,
      returnsToCheck: db.warehouse.returns.filter((r) => r.status === "AWAITING_WAREHOUSE").length,
      shortfall: short.length,
      lowStock: db.products.filter((p) => p.listingStatus === "ACTIVE" && Math.max(0, p.physicalStock - p.reservedStock) < p.lowStockThreshold).length,
      openShortages: db.shortageCases.filter((c) => c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK").length,
      shortfallProducts: short.slice(0, 5).map(({ productID, sku, name, shortfall }) => ({ productID, sku, name, shortfall })),
    });
  }, 90);
}

/** W3 GET /api/warehouse/ready-packages: the longest wait first. */
export function readReadyPackages(): Promise<ActionResult<ReadyPackages>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readReadyPackages();
  return read(() => {
    assignWaitingPackages(db, now());
    const rows = readyPackages()
      .map((p) => {
        const o = orderOfID(p.orderID);
        return { packageID: String(p.packageID), packageCode: p.packageCode, orderReference: o.orderReference, orderStatus: o.orderStatus as "READY_FOR_PICKUP", units: unitsOf(o), readyTime: p.readySince!, assignedDeliveryWorker: p.assignedTo ?? null, assignedTime: p.assignedTime ?? null };
      })
      .sort((a, b) => a.readyTime - b.readyTime || Number(a.packageID) - Number(b.packageID));
    return ok("", { packageRowList: rows.slice(0, LIST_LIMIT), isLimited: rows.length > LIST_LIMIT });
  });
}

// ----- returns (CHANGE_PLAN.md 4.7) ------------------------------------------------------------------------------

function returnView(r: ReturnReceipt): ReturnRow {
  const o = orderOfID(r.orderID);
  return {
    returnID: String(r.returnID),
    packageID: String(r.packageID),
    packageCode: db.packages.find((p) => p.packageID === r.packageID)!.packageCode,
    orderReference: o.orderReference,
    orderStatus: o.orderStatus,
    status: r.status,
    handedBackBy: r.reportedBy,
    handedBackTime: r.reportedTime,
    reason: hidePrivateValue(r.reason) ?? "",
    failedAttempt: r.failedAttempt,
    recordedByAdmin: r.recordedByAdmin ?? false,
    result: r.result ?? null,
    checkedBy: r.receivedBy,
    checkedTime: r.receivedTime,
    note: hidePrivateValue(r.note),
    lineList: returnLines(o, r),
  };
}

const noReturn = () => fail<never>("This return could not be found.", { status: 404, code: "WAREHOUSE_RETURN_NOT_FOUND" });

/** W4 GET /api/warehouse/returns: the ones to check, and those checked in the last 7 days. */
export function readReturns(): Promise<ActionResult<Returns>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readReturns();
  return read(() => {
    const since = now() - 7 * TIME.DAY;
    const waiting = db.warehouse.returns.filter((r) => r.status === "AWAITING_WAREHOUSE").sort((a, b) => a.reportedTime - b.reportedTime);
    const checked = db.warehouse.returns.filter((r) => r.status === "RECEIVED" && (r.receivedTime ?? 0) >= since).sort((a, b) => b.receivedTime! - a.receivedTime!);
    return ok("", { waitingRowList: waiting.map(returnView), checkedRowList: checked.slice(0, 50).map(returnView) });
  });
}

/** W5 GET /api/warehouse/returns/{returnID} */
export function readReturn(returnID: string): Promise<ActionResult<ReturnRow>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readReturn(returnID);
  return read(() => {
    const r = db.warehouse.returns.find((x) => String(x.returnID) === returnID);
    return r ? ok("", returnView(r)) : noReturn();
  });
}

/** W6 POST /api/warehouse/returns/{returnID}/check { packageCode, lines, note, requestId } */
export function checkReturn(returnID: string, input: CheckReturnInput, requestId: string): Promise<ActionResult<CheckReturnAnswer>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.checkReturn(returnID, input, requestId);
  return change((user) =>
    command(user.username, `return ${returnID}`, requestId, [input], () => {
      const r = db.warehouse.returns.find((x) => String(x.returnID) === returnID);
      if (!r) return noReturn();
      const o = orderOfID(r.orderID);
      if (r.status !== "AWAITING_WAREHOUSE") return changedByAdmin(o) ?? fail(r.status === "CLOSED" ? "An Admin closed this return." : "This return was already checked.", { status: 409, code: "WAREHOUSE_RETURN_CHECKED" });
      const code = input.packageCode.trim();
      if (code !== db.packages.find((p) => p.packageID === r.packageID)!.packageCode && code !== String(r.packageID)) return fail("This is not the package of this return.", { status: 400, code: "WAREHOUSE_RETURN_CODE_WRONG", field: "packageCode" });
      const lines = [];
      for (const i of itemsOf(o)) {
        const given = input.lines.find((l) => String(l.orderItemID) === String(i.orderItemID));
        const units = [given?.goodUnits ?? -1, given?.brokenUnits ?? -1, given?.missingUnits ?? -1];
        if (units.some((n) => !Number.isInteger(n) || n < 0) || units[0] + units[1] + units[2] !== i.quantity) return fail(`The good, broken and missing units of ${productOf(i.productID).SKU} must add up to ${i.quantity}.`, { status: 400, code: "WAREHOUSE_RETURN_UNITS_INVALID", field: "units" });
        lines.push({ orderItemID: i.orderItemID, good: units[0], broken: units[1], missing: units[2] });
      }
      const note = input.note.trim();
      if (note.length > 600) return fail("Use at most 600 characters.", { status: 400, code: "WAREHOUSE_NOTE_INVALID", field: "note" });
      const result = checkOrderReturn(db, r, lines, note || null, user.username, now());
      audit(user.username, "RETURN_CHECKED", "PACKAGE", r.packageID, null, { result, lines });
      const message = {
        READY_FOR_REDELIVERY: `All items are good. Order ${o.orderReference} is ready for redelivery.`,
        RETURN_DAMAGED: `Items are broken or missing. An Admin refunds and cancels order ${o.orderReference}.`,
        CANCELLED: `The good items are back in stock. Order ${o.orderReference} stays cancelled.`,
      }[result];
      return ok(message, { result, message, returnRow: returnView(r) });
    }),
  );
}

// ----- stock (CHANGE_PLAN.md 4.1) --------------------------------------------------------------------------------

const movesOf = (productID: number) => db.warehouse.stockMoves.filter((m) => m.productID === productID).sort((a, b) => b.time - a.time || b.moveID - a.moveID);

const moveView = (m: (typeof db.warehouse.stockMoves)[number]): StockMove => ({
  movementID: String(m.moveID),
  kind: m.kind,
  units: m.units,
  physicalBefore: m.before,
  physicalAfter: m.after,
  username: m.by,
  time: m.time,
  reason: m.reason,
  note: hidePrivateValue(m.note),
  orderReference: m.orderID ? orderOfID(m.orderID).orderReference : null,
});

function stockRow(p: Product): StockRow {
  const last = movesOf(p.productID)[0];
  return {
    productID: String(p.productID),
    sku: p.SKU,
    name: p.name,
    physicalStock: p.physicalStock,
    reservedStock: p.reservedStock,
    availableStock: Math.max(0, p.physicalStock - p.reservedStock),
    shortfall: Math.max(0, p.reservedStock - p.physicalStock),
    lowStockThreshold: p.lowStockThreshold,
    listingStatus: p.listingStatus,
    lastMove: last ? moveView(last) : null,
  };
}

/** W7 GET /api/warehouse/stock: every product by SKU. */
export function readStock(): Promise<ActionResult<StockList>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readStock();
  return read(() => ok("", { productRowList: db.products.slice().sort((a, b) => a.SKU.localeCompare(b.SKU)).map(stockRow), isLimited: false }));
}

/** W8 GET /api/warehouse/stock/{productID}/movements: the last 20, newest first. */
export function readStockHistory(productID: string): Promise<ActionResult<StockHistory>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readStockHistory(productID);
  return read(() => ok("", { movementRowList: movesOf(Number(productID)).slice(0, 20).map(moveView) }));
}

type PlannedMove = Pick<StockChange, "kind" | "units" | "physical" | "reason" | "note"> & { done: (after: number) => string };

/** One stock change of the Warehouse: it checks the input, changes physical stock and writes one movement. */
function changeStock(productID: string, requestId: string, payload: unknown[], action: string, plan: (p: Product) => ActionResult<never> | PlannedMove): Promise<ActionResult<StockAnswer>> {
  return change((user) =>
    command(user.username, `stock ${productID}`, requestId, [action, ...payload], () => {
      const p = db.products.find((x) => String(x.productID) === productID);
      if (!p) return fail("This product could not be found.", { status: 404, code: "WAREHOUSE_PRODUCT_NOT_FOUND" });
      const planned = plan(p);
      if ("ok" in planned) return planned;
      const { done, ...move } = planned;
      const before = p.physicalStock;
      moveStock(db, { ...move, productID: p.productID, reserved: 0, by: user.username, time: now() });
      audit(user.username, action, "PRODUCT", productID, { physicalStock: before }, { physicalStock: p.physicalStock, units: move.units });
      const message = done(p.physicalStock);
      return ok(message, { message, product: stockRow(p) });
    }),
  );
}

const noteTooLong = () => fail<never>("Use at most 300 characters.", { status: 400, code: "WAREHOUSE_NOTE_INVALID", field: "note" });

/** W9 POST /api/warehouse/stock/{productID}/restock { units, note, requestId } */
export function recordRestock(productID: string, units: number, note: string, requestId: string): Promise<ActionResult<StockAnswer>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.recordRestock(productID, units, note, requestId);
  return changeStock(productID, requestId, [units, note], "STOCK_RESTOCKED", (p) => {
    if (!Number.isInteger(units) || units < 1 || units > 100000) return fail("Enter 1 to 100,000 units.", { status: 400, code: "WAREHOUSE_UNITS_INVALID", field: "units" });
    if (note.trim().length > 300) return noteTooLong();
    return { kind: "RESTOCK", units, physical: units, note: note.trim() || null, done: (after) => `Restock recorded: ${plural(units, "unit")} of ${p.SKU}. Physical stock is now ${after}.` };
  });
}

/** W10 POST /api/warehouse/stock/{productID}/count { counted, reason, requestId } */
export function recordCount(productID: string, counted: number, reason: string, requestId: string): Promise<ActionResult<StockAnswer>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.recordCount(productID, counted, reason, requestId);
  return changeStock(productID, requestId, [counted, reason], "STOCK_COUNTED", (p) => {
    if (!Number.isInteger(counted) || counted < 0 || counted > 9999999) return fail("Enter the counted units, 0 or more.", { status: 400, code: "WAREHOUSE_COUNT_INVALID", field: "units" });
    if (reason.trim().length < 5 || reason.trim().length > 300) return fail("Write a reason of 5 to 300 characters.", { status: 400, code: "WAREHOUSE_REASON_INVALID", field: "reason" });
    return { kind: "COUNT", units: counted, physical: counted - p.physicalStock, note: reason.trim(), done: (after) => `Count recorded: physical stock of ${p.SKU} is now ${after}.` };
  });
}

/** W11 POST /api/warehouse/stock/{productID}/broken { units, reason, note, requestId } */
export function recordBrokenItems(productID: string, input: { units: number; reason: BrokenReason; note: string }, requestId: string): Promise<ActionResult<StockAnswer>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.recordBrokenItems(productID, input, requestId);
  return changeStock(productID, requestId, [input], "STOCK_BROKEN_RECORDED", (p) => {
    const { units, reason } = input;
    const note = input.note.trim();
    if (p.physicalStock === 0) return fail(`There is no physical stock of ${p.SKU} to record as broken.`, { status: 409, code: "WAREHOUSE_STOCK_EMPTY" });
    if (!Number.isInteger(units) || units < 1 || units > p.physicalStock) return fail(`Enter 1 to ${p.physicalStock} units.`, { status: 400, code: "WAREHOUSE_UNITS_INVALID", field: "units" });
    if (!["BROKEN", "DAMAGED_IN_STORAGE", "EXPIRED", "OTHER"].includes(reason)) return fail("Choose Broken, Damaged in storage, Expired or Other.", { status: 400, code: "WAREHOUSE_REASON_INVALID", field: "reason" });
    if (reason === "OTHER" && !note) return fail("Write a note for Other.", { status: 400, code: "WAREHOUSE_NOTE_INVALID", field: "note" });
    if (note.length > 300) return noteTooLong();
    return { kind: "BROKEN", units, physical: -units, reason, note: note || null, done: (after) => `Broken items recorded: ${plural(units, "unit")} of ${p.SKU}. Physical stock is now ${after}.` };
  });
}

// ----- shared with the test tools ----------------------------------------------------------------------------

export const warehouseWorld = { stateOf, itemsOf, event, audit, openAssignment };
