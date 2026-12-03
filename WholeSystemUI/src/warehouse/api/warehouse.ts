// The Warehouse API. Each function of Part 1 is one Spring Boot endpoint of the Warehouse Worker
// (method and path in its comment, from WarehouseController.java and WarehousePickupListController.java),
// answers with the same fields, and follows the same rules (WarehousePickingService.java,
// WarehouseOrderService.java, WarehousePickupListService.java). Part 2 holds the agreed Warehouse functions of
// PROJECT_DETAILS that the live backend does not have yet: they work here and are marked GAP in the migration
// file. Pages never touch the sample world directly: they read and act only through this file.

import { commit, db, nextID, respond } from "../../sample/store";
import type { DeliveryPackage, Order, OrderItem, PickingTask as TaskRow, Product, User } from "../../sample/types";
import { listCodeFor, workerNoticeMessage, type PickupListItem, type PickupListRow } from "../../sample/warehouseWorld";
import { noticeMessage } from "../../sample/clientWorld";
import { restartSessionTimer } from "../../shared/session";
import { now, startOfToday } from "../../shared/lib/clock";
import { TIME } from "../../shared/lib/format";
import { displayCode, hidePrivateValue } from "../../shared/lib/privacy";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { WAREHOUSE_LIVE } from "../../shared/liveMode";
import { liveWarehouse } from "./live";
import type {
  Activity,
  ActivityRow,
  CollectionProblem,
  NewOrderRow,
  Notices,
  OrderList,
  OrderPickupList,
  OrderRow,
  OrderView,
  PickingTask,
  PickupListView,
  PickupWork,
  ReadyPackage,
  ReturnCheckInput,
  ReturnRow,
  ScanAnswerData,
  ShortageView,
  StockRow,
  Summary,
  TaskLine,
  WarehouseResourceId,
  WarehouseWork,
} from "./types";

/**
 * Which agreed functions this API can do. The stand-in does them all; the live adapter sets the GAP ones to
 * false until their endpoints exist, and the pages then block their buttons with NOT_CONNECTED.
 */
export const connected = {
  reportShortage: !WAREHOUSE_LIVE,
  resolveShortage: !WAREHOUSE_LIVE,
  pickupListsPage: !WAREHOUSE_LIVE,
  multiPackageLists: !WAREHOUSE_LIVE,
  collectionProblems: !WAREHOUSE_LIVE,
  returns: !WAREHOUSE_LIVE,
  stock: !WAREHOUSE_LIVE,
  shortageInRows: true,
};

export const NOT_CONNECTED = "This is not connected to the live system yet.";

function notConnected<T>(): Promise<ActionResult<T>> {
  return Promise.resolve(fail(NOT_CONNECTED, { code: "WAREHOUSE_NOT_CONNECTED" }));
}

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
const packageOf = (o: Order): DeliveryPackage | null => db.packages.find((p) => p.orderID === o.orderID) ?? null;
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

function refuseChange(s: TaskState, me: string): ActionResult<never> {
  if (s.openWorker !== null && s.openWorker !== me) return fail(`Order ${s.order.orderReference} is being picked by another worker.`, { status: 403, code: "WAREHOUSE_TASK_NOT_YOURS" });
  return fail(`Order ${s.order.orderReference} is not open for picking.`, { status: 409, code: "WAREHOUSE_TASK_CLOSED" });
}

const linesOf = (o: Order): TaskLine[] =>
  itemsOf(o).map((i) => {
    const p = productOf(i.productID);
    return { orderItemID: i.orderItemID, sku: p.SKU, productName: p.name, orderedQuantity: i.quantity, pickedQuantity: i.pickedQuantity };
  });

function shortageViews(o: Order): ShortageView[] {
  return db.shortageCases
    .filter((c) => c.orderID === o.orderID)
    .sort((a, b) => a.reportedTime - b.reportedTime)
    .map((c) => {
      const p = productOf(c.productID);
      return {
        shortageCaseID: c.shortageCaseID,
        sku: p.SKU,
        productName: p.name,
        missingQuantity: c.missingQuantity,
        orderedQuantity: c.orderedQuantity,
        caseStatus: c.caseStatus,
        reportedBy: c.reportedBy,
        reportedTime: c.reportedTime,
        note: hidePrivateValue(c.note),
        decision: c.decision,
        decidedTime: c.decidedTime,
      };
    });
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
    taskStatus: !s.task || s.task.startedTime === null ? "PENDING" : s.task.taskStatus,
    assignedUsername: s.openWorker ?? s.lastWorker,
    isMine: s.openWorker === me || (s.openWorker === null && s.lastWorker === me),
    canScan: isAvailable(s) || mineActive,
    canConfirmPacking: mineActive && complete && !hasOpenShortage,
    hasOpenShortage,
    startTime: s.task?.startedTime ?? null,
    confirmPackingTime: s.task?.packedTime ?? null,
    lineList: lines,
    shortageCases: shortageViews(o),
    reassigned,
  };
}

// ----- saved picking commands (WarehousePickingCommands) and the lost-answer switch ---------------------------

function command<T>(o: Order, me: string, requestId: string | undefined, payload: unknown[], work: () => ActionResult<T>): ActionResult<T> {
  if (!requestId) return fail("Provide a request ID before modifying picking.", { status: 400, code: "WAREHOUSE_REQUEST_ID_REQUIRED" });
  const payloadKey = JSON.stringify(payload);
  const saved = db.warehouse.commands.find((c) => c.orderID === o.orderID && c.worker === me && c.requestId === requestId);
  if (saved) {
    if (saved.payloadKey !== payloadKey) return fail("This request ID was already used for a different picking change.", { status: 409, code: "WAREHOUSE_REQUEST_ID_REUSED" });
    return saved.result as ActionResult<T>;
  }
  const result = work();
  // Only a recorded change is saved (a refusal changes nothing and may be sent again).
  if (result.ok) db.warehouse.commands.push({ orderID: o.orderID, worker: me, requestId, payloadKey, result: result as ActionResult<unknown> });
  return result;
}

/** When the Test tools switch is on, the change above is saved but its answer never reaches the page. */
function maybeLose<T>(result: ActionResult<T>): ActionResult<T> {
  if (!result.ok || !db.switches.loseNextPickingAnswer) return result;
  db.switches.loseNextPickingAnswer = false;
  return fail("The answer did not arrive.", { status: 0, code: "ANSWER_LOST" });
}

// =============================================================================================================
// Part 1. Live endpoints
// =============================================================================================================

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

/** GET /api/warehouse/orders/{orderReference}: items and milestones (without who did them). */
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
    timeline.sort((a, b) => a.time - b.time);
    return ok("", { orderReference: o.orderReference, orderStatus: o.orderStatus, createdTime: o.createdTime, lineList: linesOf(o), timelineRowList: timeline });
  });
}

/** GET /api/warehouse/orders/{orderReference}/picking-task: another worker's active task is refused. */
export function readPickingTask(reference: string): Promise<ActionResult<PickingTask>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readPickingTask(reference);
  return read((user) => {
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    const s = stateOf(o);
    if (!(isAvailable(s) || isMineActive(s, user.username) || isOwnPacked(s, user.username))) return refuseChange(s, user.username);
    return ok("", taskView(o, user.username));
  });
}

/** POST /api/warehouse/orders/{orderReference}/picking-task/scans { scannedIdentifier, requestId } */
export function recordScan(reference: string, scannedIdentifier: string, requestId: string): Promise<ActionResult<ScanAnswerData>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.recordScan(reference, scannedIdentifier, requestId);
  return change((user) => {
    const me = user.username;
    if (!scannedIdentifier || !scannedIdentifier.trim()) return fail("Scan or enter a SKU.", { status: 400, code: "WAREHOUSE_SCAN_EMPTY" });
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    const stored = scannedIdentifier.slice(0, 160);
    return maybeLose(
      command(o, me, requestId, ["scan", scannedIdentifier], () => {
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
      }),
    );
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

/** POST /api/warehouse/orders/{ref}/picking-task/items/{orderItemID}/picked-quantity { pickedQuantity, reason, requestId } */
export function lowerPickedQuantity(reference: string, orderItemID: WarehouseResourceId, pickedQuantity: number, reason: string, requestId: string): Promise<ActionResult<ScanAnswerData>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.lowerPickedQuantity(reference, orderItemID, pickedQuantity, reason, requestId);
  return change((user) => {
    const me = user.username;
    if (!Number.isInteger(pickedQuantity)) return fail("Provide a lower picked quantity.", { status: 400, code: "WAREHOUSE_PICKED_QUANTITY_INVALID", field: "quantity" });
    const why = (reason ?? "").trim();
    if (!why || why.length > 300) return fail("Give a reversal reason of up to 300 characters.", { status: 400, code: "WAREHOUSE_REVERSAL_REASON_INVALID", field: "reason" });
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    return maybeLose(
      command(o, me, requestId, ["reverse", orderItemID, pickedQuantity, why], () => {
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
      }),
    );
  }, 260);
}

/** POST /api/warehouse/orders/{ref}/picking-task/confirm-packing (no request ID: a second call answers "already confirmed"). */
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
    if (packageOf(o)) return fail(`Order ${o.orderReference} already has a package.`, { status: 409, code: "WAREHOUSE_PACKAGE_EXISTS" });
    const task = s.task!;
    task.taskStatus = "PACKED";
    task.packedTime = now();
    const open = openAssignment(task);
    if (open) open.endedTime = now();
    db.packages.push({ packageID: nextID("package"), packageCode: `PKG-${o.orderReference.slice(4)}`, orderID: o.orderID, location: "WAREHOUSE", heldBy: null, responsibleWorker: null, lastReassignedTime: null, lastReassignedBy: null, returnedTime: null, lastReminderTime: null });
    o.orderStatus = "READY_FOR_PICKUP";
    event(o, "Packing confirmed.", me);
    audit(me, "PACKING_CONFIRMED", "PICKING_TASK", task.pickingTaskID, { orderStatus: "PICKING", taskStatus: "IN_PROGRESS" }, { orderStatus: "READY_FOR_PICKUP", taskStatus: "PACKED", custodyStatus: "WAREHOUSE" });
    const message = `Packing confirmed for order ${o.orderReference}.`;
    return maybeLose(ok(message, { result: "PACKED" as const, message, task: taskView(o, me) }));
  }, 360);
}

/** GET /api/warehouse/orders/{ref}/package: the package QR code of a packed order. */
export function readPackage(reference: string): Promise<ActionResult<{ packageQrCode: string }>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readPackage(reference);
  return read(() => {
    const o = findOrder(reference);
    const pkg = o ? packageOf(o) : null;
    const task = o ? taskOf(o) : null;
    if (!o || !pkg || task?.taskStatus !== "PACKED") return fail("No packed package matches this order.", { status: 404, code: "WAREHOUSE_PACKAGE_NOT_FOUND" });
    return ok("", { packageQrCode: pkg.packageCode });
  });
}

const activeListOf = (pkg: DeliveryPackage): PickupListRow | null => {
  const items = db.warehouse.listItems.filter((i) => i.packageID === pkg.packageID);
  return (
    db.warehouse.lists
      .filter((l) => (l.status === "OPEN" || l.status === "CLAIMED") && items.some((i) => i.pickupListID === l.pickupListID && i.outcome !== "RELEASED"))
      .sort((a, b) => b.pickupListID - a.pickupListID)[0] ?? null
  );
};

/** GET /api/warehouse/orders/{ref}/pickup-list: {} or { pickupListId, listQrCode } of the active list. */
export function readOrderPickupList(reference: string): Promise<ActionResult<OrderPickupList>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.readOrderPickupList(reference);
  return read(() => {
    const o = findOrder(reference);
    const pkg = o ? packageOf(o) : null;
    const list = pkg ? activeListOf(pkg) : null;
    return ok("", list ? { pickupListId: String(list.pickupListID), listQrCode: list.listCode } : {});
  });
}

/** Why a package cannot go on a new pickup list now, or null when it can. */
function notReadyForList(pkg: DeliveryPackage): string | null {
  const o = orderOfID(pkg.orderID);
  if (o.orderStatus !== "READY_FOR_PICKUP" && o.orderStatus !== "READY_FOR_REDELIVERY") return `Order ${o.orderReference} is not ready for pickup.`;
  if (pkg.location !== "WAREHOUSE" || pkg.heldBy !== null) return `Package ${pkg.packageCode} is not in the warehouse.`;
  if (openShortages(o).length > 0) return `A shortage case of order ${o.orderReference} waits for an Admin decision.`;
  if (db.warehouse.returns.some((r) => r.packageID === pkg.packageID && r.status === "AWAITING_WAREHOUSE")) return `Package ${pkg.packageCode} waits for its return check.`;
  if (db.warehouse.listItems.some((i) => i.packageID === pkg.packageID && (i.outcome === "PENDING" || i.outcome === "CANNOT_COLLECT") && db.warehouse.lists.some((l) => l.pickupListID === i.pickupListID && l.status !== "CLOSED")))
    return `Package ${pkg.packageCode} is still on an active pickup list.`;
  return null;
}

function makeList(me: string, packages: DeliveryPackage[]): PickupListRow {
  const id = nextID("pickupList");
  const list: PickupListRow = { pickupListID: id, listCode: listCodeFor(id), createdBy: me, createdTime: now(), status: "OPEN", claimedBy: null, claimedTime: null, closedTime: null };
  db.warehouse.lists.push(list);
  db.pickupLists.push({ pickupListID: id, claimedBy: null, status: "OPEN" });
  for (const pkg of packages) {
    db.warehouse.listItems.push({ pickupListID: id, packageID: pkg.packageID, outcome: "PENDING", outcomeTime: null, outcomeBy: null, cannotCollectReason: null, note: null, settledBy: null, settledTime: null });
  }
  audit(me, "WAREHOUSE_CREATE_PICKUP_LIST", "PACKAGE", id, null, { packageIDs: packages.map((p) => p.packageID) });
  return list;
}

const listCommands = new Map<string, ActionResult<OrderPickupList>>();

/** POST /api/warehouse/orders/{ref}/pickup-list { requestId }: a list that holds this one packed package. */
export function createOrderPickupList(reference: string, requestId: string): Promise<ActionResult<OrderPickupList>> {
  if (WAREHOUSE_LIVE) return liveWarehouse.createOrderPickupList(reference, requestId);
  return change((user) => {
    if (!requestId) return fail("Provide a request ID before creating a pickup list.", { status: 400, code: "WAREHOUSE_REQUEST_ID_REQUIRED" });
    const key = `${user.username}:${requestId}`;
    const saved = listCommands.get(key);
    if (saved) return saved;
    const o = findOrder(reference);
    const pkg = o ? packageOf(o) : null;
    const task = o ? taskOf(o) : null;
    // The live service lists only a package that is ready for its first pickup.
    const firstPickup = pkg && !db.warehouse.returns.some((r) => r.packageID === pkg.packageID);
    if (!o || !pkg || task?.taskStatus !== "PACKED" || o.orderStatus !== "READY_FOR_PICKUP" || !firstPickup || notReadyForList(pkg))
      return fail("This order does not have a packed package ready for first pickup.", { status: 409, code: "WAREHOUSE_HANDOFF_NOT_READY" });
    const list = makeList(user.username, [pkg]);
    const result = maybeLose(ok(`Pickup list ${list.pickupListID} created.`, { pickupListId: String(list.pickupListID), listQrCode: list.listCode }));
    listCommands.set(key, result.ok ? result : ok(`Pickup list ${list.pickupListID} created.`, { pickupListId: String(list.pickupListID), listQrCode: list.listCode }));
    return result;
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

/** GET /api/warehouse/activity: this worker's picking activity today and every refused scan. */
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
      if (task.taskStatus !== "PACKED" || !task.packedTime || task.packedTime < today) continue;
      if (lastAssignment(task)?.workerUsername !== user.username) continue;
      activity.push({ time: task.packedTime, orderReference: ref(task.orderID), kind: "PACKED", text: "Packing confirmed. Order ready for delivery pickup." });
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

// =============================================================================================================
// Part 2. Agreed Warehouse functions without a live endpoint yet (GAP in the migration file)
// =============================================================================================================

/** GAP: counts of the Warehouse work that the summary does not hold (menu counters, Overview). */
export function readWarehouseWork(): Promise<ActionResult<WarehouseWork>> {
  if (WAREHOUSE_LIVE) {
    return Promise.resolve(ok("", { readyForList: 0, collectionProblems: 0, returnsToReceive: 0, lowStock: 0, shortfall: 0, openShortages: 0 }));
  }
  return read(() => {
    const work = pickupWork();
    const returns = db.warehouse.returns.filter((r) => r.status === "AWAITING_WAREHOUSE").length;
    const low = db.products.filter((p) => p.listingStatus === "ACTIVE" && Math.max(0, p.physicalStock - p.reservedStock) < p.lowStockThreshold).length;
    const shortfall = db.products.filter((p) => p.reservedStock > p.physicalStock).length;
    const open = db.shortageCases.filter((c) => c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK").filter((c) => orderOfID(c.orderID).orderStatus !== "AWAITING_PAYMENT" && orderOfID(c.orderID).orderStatus !== "CANCELLED").length;
    return ok("", { readyForList: work.ready.length, collectionProblems: work.problems.length, returnsToReceive: returns, lowStock: low, shortfall, openShortages: open });
  }, 90);
}

/** GAP: a missing or damaged item found while picking (PROJECT_DETAILS 6.3 and 8). */
export function reportShortage(reference: string, input: { orderItemID: number; quantity: number; kind: string; note: string }, requestId: string): Promise<ActionResult<{ shortageCaseID: number }>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return change((user) => {
    const me = user.username;
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    return command(o, me, requestId, ["shortage", input.orderItemID, input.quantity, input.kind, input.note], () => {
      const s = stateOf(o);
      const packedAndListed = o.orderStatus === "READY_FOR_PICKUP" || o.orderStatus === "READY_FOR_REDELIVERY" || o.orderStatus === "DELIVERY_FAILED";
      if (!isMineActive(s, me) && !packedAndListed) return refuseChange(s, me);
      const item = itemsOf(o).find((i) => i.orderItemID === input.orderItemID);
      if (!item) return fail("Choose an item of this order.", { field: "item", status: 400 });
      const p = productOf(item.productID);
      if (openShortages(o).some((c) => c.productID === item.productID)) {
        const c = openShortages(o).find((x) => x.productID === item.productID)!;
        return fail(`Shortage case ${c.shortageCaseID} for ${p.SKU} already waits for a decision.`, { field: "item", status: 409 });
      }
      const most = isMineActive(s, me) ? item.quantity - item.pickedQuantity : item.quantity;
      if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > most)
        return fail(most < 1 ? `Every unit of ${p.SKU} is picked. Reverse a damaged unit first, then report it.` : `Type a number from 1 to ${most}.`, { field: "quantity", status: 400 });
      if (!["MISSING", "DAMAGED", "WRONG_LABEL"].includes(input.kind)) return fail("Choose what is wrong.", { field: "kind", status: 400 });
      const note = input.note.trim();
      if (note.length > 300) return fail("Use at most 300 characters.", { field: "note", status: 400 });
      const words = { MISSING: "missing from the shelf", DAMAGED: "damaged", WRONG_LABEL: "label does not match the product" }[input.kind as "MISSING"];
      const id = nextID("shortageCase");
      db.shortageCases.push({
        shortageCaseID: id,
        orderID: o.orderID,
        productID: item.productID,
        missingQuantity: input.quantity,
        orderedQuantity: item.quantity,
        caseStatus: "OPEN",
        reportedTime: now(),
        reportedBy: me,
        note: note ? `${words}: ${note}` : words,
        decision: null,
        decidedBy: null,
        decidedTime: null,
        decisionReason: null,
        refundNote: null,
      });
      event(o, `Shortage reported: ${input.quantity} of ${p.SKU}.`, me);
      audit(me, "SHORTAGE_REPORTED", "SHORTAGE_CASE", id, null, { orderReference: o.orderReference, sku: p.SKU, missingQuantity: input.quantity });
      return ok(`Shortage case ${id} of order ${o.orderReference} is reported. An Admin decides next.`, { shortageCaseID: id });
    });
  });
}

/** GAP: a case that waits for restock is resolved once the restocked units are on the shelf. */
export function resolveShortage(reference: string, shortageCaseID: number): Promise<ActionResult> {
  if (WAREHOUSE_LIVE) return notConnected();
  return change((user) => {
    const o = findOrder(reference);
    if (!o) return notFound(reference);
    const c = db.shortageCases.find((x) => x.shortageCaseID === shortageCaseID && x.orderID === o.orderID);
    if (!c) return fail("This shortage case could not be found.", { status: 404 });
    if (c.caseStatus !== "WAITING_RESTOCK") return fail("Only a case waiting for restock can be marked resolved.", { status: 409 });
    c.caseStatus = "RESOLVED";
    event(o, `Shortage case ${c.shortageCaseID} resolved after restock.`, user.username);
    audit(user.username, "SHORTAGE_RESOLVED", "SHORTAGE_CASE", c.shortageCaseID, { caseStatus: "WAITING_RESTOCK" }, { caseStatus: "RESOLVED" });
    return ok(`Shortage case ${c.shortageCaseID} of order ${o.orderReference} is resolved. Picking can go on.`);
  });
}

// ----- pickup lists (GAP for lists of several packages, collection problems and the list pages) ----------------

const REASON_WORDS: Record<string, string> = { VEHICLE_FULL: "Vehicle full", PACKAGING_DAMAGED: "Packaging damaged", GOODS_DAMAGED: "Goods damaged or missing", OTHER: "Other" };
export const reasonWords = (reason: string | null) => (reason ? (REASON_WORDS[reason] ?? reason) : "-");

function listView(list: PickupListRow): PickupListView {
  const items = db.warehouse.listItems.filter((i) => i.pickupListID === list.pickupListID);
  return {
    pickupListID: list.pickupListID,
    listCode: list.listCode,
    status: list.status,
    createdBy: list.createdBy,
    createdTime: list.createdTime,
    claimedBy: list.claimedBy,
    claimedTime: list.claimedTime,
    closedTime: list.closedTime,
    packages: items.map((i: PickupListItem) => {
      const pkg = db.packages.find((p) => p.packageID === i.packageID)!;
      return {
        packageID: pkg.packageID,
        packageCode: pkg.packageCode,
        orderReference: orderOfID(pkg.orderID).orderReference,
        outcome: i.outcome,
        outcomeTime: i.outcomeTime,
        outcomeBy: i.outcomeBy,
        reason: i.cannotCollectReason ? reasonWords(i.cannotCollectReason) : null,
        note: hidePrivateValue(i.note),
        settledBy: i.settledBy,
        settledTime: i.settledTime,
      };
    }),
  };
}

function pickupWork(): PickupWork {
  const ready: ReadyPackage[] = db.packages
    .filter((pkg) => notReadyForList(pkg) === null)
    .map((pkg) => {
      const o = orderOfID(pkg.orderID);
      return { packageID: pkg.packageID, packageCode: pkg.packageCode, orderReference: o.orderReference, orderStatus: o.orderStatus, packedTime: taskOf(o)?.packedTime ?? null, units: unitsOf(o), redelivery: o.orderStatus === "READY_FOR_REDELIVERY" };
    })
    .sort((a, b) => (a.packedTime ?? 0) - (b.packedTime ?? 0));
  const problems: CollectionProblem[] = db.warehouse.listItems
    .filter((i) => i.outcome === "CANNOT_COLLECT" && i.settledTime === null)
    .map((i) => {
      const pkg = db.packages.find((p) => p.packageID === i.packageID)!;
      return { pickupListID: i.pickupListID, packageID: i.packageID, packageCode: pkg.packageCode, orderReference: orderOfID(pkg.orderID).orderReference, reason: reasonWords(i.cannotCollectReason), note: hidePrivateValue(i.note), recordedBy: i.outcomeBy, recordedTime: i.outcomeTime };
    });
  const lists = db.warehouse.lists.slice().sort((a, b) => b.createdTime - a.createdTime).map(listView);
  return { ready, problems, lists };
}

/** GAP (the live backend has only the per-order list of Part 1): ready packages, collection problems and lists. */
export function readPickupWork(): Promise<ActionResult<PickupWork>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return read(() => ok("", pickupWork()));
}

/** GAP (live: GET .../pickup-list/{listId}/qr-code per order only): one pickup list with its packages. */
export function readPickupList(id: number): Promise<ActionResult<PickupListView>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return read(() => {
    const list = db.warehouse.lists.find((l) => l.pickupListID === id);
    if (!list) return fail("This pickup list could not be found.", { status: 404, code: "WAREHOUSE_LIST_NOT_FOUND" });
    return ok("", listView(list));
  });
}

const multiCommands = new Map<string, ActionResult<{ pickupListID: number }>>();

/** GAP: a pickup list of the chosen ready packages (PROJECT_DETAILS 9.1: Warehouse selects ready packages). */
export function createPickupList(packageIDs: number[], requestId: string): Promise<ActionResult<{ pickupListID: number }>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return change((user) => {
    const key = `${user.username}:${requestId}`;
    const saved = multiCommands.get(key);
    if (saved) return saved;
    const distinct = [...new Set(packageIDs)];
    if (distinct.length === 0) return fail("Choose at least one package.", { status: 400 });
    if (distinct.length !== packageIDs.length) return fail("A package can only appear once per pickup list.", { status: 400 });
    const packages = distinct.map((id) => db.packages.find((p) => p.packageID === id)).filter((p): p is DeliveryPackage => Boolean(p));
    for (const pkg of packages) {
      const why = notReadyForList(pkg);
      if (why) return fail(`${why} Refresh the page to see the packages that are ready.`, { status: 409, code: "WAREHOUSE_HANDOFF_NOT_READY" });
    }
    const list = makeList(user.username, packages);
    const words = packages.length === 1 ? "1 package" : `${packages.length} packages`;
    const result = ok(`Pickup list ${list.pickupListID} with ${words} is ready for a Delivery Worker to claim.`, { pickupListID: list.pickupListID });
    multiCommands.set(key, result);
    return result;
  });
}

/** GAP: a package that could not be collected goes back to "Ready for a list" (vehicle full, repacked). */
export function releaseForNewList(pickupListID: number, packageID: number): Promise<ActionResult> {
  if (WAREHOUSE_LIVE) return notConnected();
  return change((user) => {
    const item = db.warehouse.listItems.find((i) => i.pickupListID === pickupListID && i.packageID === packageID);
    if (!item || item.outcome !== "CANNOT_COLLECT" || item.settledTime !== null) return fail("This collection problem was already settled. Refresh the page.", { status: 409 });
    item.outcome = "RELEASED";
    item.settledBy = user.username;
    item.settledTime = now();
    const pkg = db.packages.find((p) => p.packageID === packageID)!;
    audit(user.username, "PICKUP_PACKAGE_RELEASED", "PACKAGE", packageID, { outcome: "CANNOT_COLLECT" }, { outcome: "RELEASED" });
    return ok(`Package ${pkg.packageCode} is released. It is ready for a new pickup list.`);
  });
}

/** GAP: goods damaged or missing at collection follow the shortage process (PROJECT_DETAILS 9.2). */
export function reportCollectionShortage(pickupListID: number, packageID: number, input: { orderItemID: number; quantity: number; kind: string; note: string }, requestId: string): Promise<ActionResult<{ shortageCaseID: number }>> {
  if (WAREHOUSE_LIVE) return notConnected();
  const item = db.warehouse.listItems.find((i) => i.pickupListID === pickupListID && i.packageID === packageID);
  const pkg = db.packages.find((p) => p.packageID === packageID);
  if (!item || !pkg || item.outcome !== "CANNOT_COLLECT" || item.settledTime !== null) return respond(fail("This collection problem was already settled. Refresh the page.", { status: 409 }));
  const reference = orderOfID(pkg.orderID).orderReference;
  return reportShortage(reference, input, requestId).then((result) => {
    if (result.ok && db.session) {
      item.outcome = "RELEASED";
      item.settledBy = db.session.username;
      item.settledTime = now();
      commit();
    }
    return result;
  });
}

// ----- returns (GAP: PROJECT_DETAILS 8.9 and 10.1; the live backend records the report only) ------------------

function returnView(r: (typeof db.warehouse.returns)[number]): ReturnRow {
  const o = orderOfID(r.orderID);
  const pkg = db.packages.find((p) => p.packageID === r.packageID)!;
  return {
    returnID: r.returnID,
    packageCode: pkg.packageCode,
    orderReference: o.orderReference,
    orderStatus: o.orderStatus,
    reportedBy: r.reportedBy,
    reportedTime: r.reportedTime,
    reason: hidePrivateValue(r.reason) ?? "",
    failedAttempt: r.failedAttempt,
    status: r.status,
    receivedBy: r.receivedBy,
    receivedTime: r.receivedTime,
    discrepancy: r.discrepancy,
    lines: itemsOf(o).map((i) => {
      const p = productOf(i.productID);
      const check = r.lines?.find((l) => l.productID === i.productID);
      return { productID: i.productID, sku: p.SKU, productName: p.name, expected: i.quantity, received: check?.received ?? null, damaged: check?.damaged ?? null };
    }),
    packaging: r.packaging,
    note: hidePrivateValue(r.note),
  };
}

/** GAP: the returns that wait for the warehouse, and those received in the last 7 days. */
export function readReturns(): Promise<ActionResult<{ waiting: ReturnRow[]; received: ReturnRow[] }>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return read(() => {
    const since = now() - 7 * TIME.DAY;
    const waiting = db.warehouse.returns.filter((r) => r.status === "AWAITING_WAREHOUSE").sort((a, b) => a.reportedTime - b.reportedTime).map(returnView);
    const received = db.warehouse.returns.filter((r) => r.status === "RECEIVED" && (r.receivedTime ?? 0) >= since).sort((a, b) => (b.receivedTime ?? 0) - (a.receivedTime ?? 0)).map(returnView);
    return ok("", { waiting, received });
  });
}

export function readReturn(id: number): Promise<ActionResult<ReturnRow>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return read(() => {
    const r = db.warehouse.returns.find((x) => x.returnID === id);
    if (!r) return fail("This return could not be found.", { status: 404 });
    return ok("", returnView(r));
  });
}

/** GAP: the warehouse checks a returned package (units and condition) and takes it back into custody. */
export function confirmReturnReceipt(id: number, input: ReturnCheckInput): Promise<ActionResult<{ discrepancy: boolean; shortageCaseID: number | null }>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return change((user) => {
    const me = user.username;
    const r = db.warehouse.returns.find((x) => x.returnID === id);
    if (!r) return fail("This return could not be found.", { status: 404 });
    if (r.status !== "AWAITING_WAREHOUSE") return fail("This return was already received. Refresh the page.", { status: 409 });
    const pkg = db.packages.find((p) => p.packageID === r.packageID)!;
    const o = orderOfID(r.orderID);
    if (input.packageCode.trim() !== pkg.packageCode) return fail(`Scan the code of package ${pkg.packageCode}.`, { field: "package", status: 400 });
    const items = itemsOf(o);
    const lines = [];
    for (const i of items) {
      const given = input.lines.find((l) => l.productID === i.productID);
      const p = productOf(i.productID);
      if (!given || !Number.isInteger(given.received) || given.received < 0 || given.received > i.quantity) return fail(`Units received of ${p.SKU}: type a number from 0 to ${i.quantity}.`, { field: `received-${i.productID}`, status: 400 });
      if (!Number.isInteger(given.damaged) || given.damaged < 0 || given.damaged > given.received) return fail(`Damaged units of ${p.SKU}: type a number from 0 to ${given.received}.`, { field: `damaged-${i.productID}`, status: 400 });
      lines.push({ productID: i.productID, expected: i.quantity, received: given.received, damaged: given.damaged });
    }
    const discrepancy = lines.some((l) => l.received < l.expected || l.damaged > 0);
    const note = input.note.trim();
    if (discrepancy && note.length < 5) return fail("Describe what does not match in at least 5 characters.", { field: "note", status: 400 });
    if (note.length > 300) return fail("Use at most 300 characters.", { field: "note", status: 400 });
    r.status = "RECEIVED";
    r.receivedBy = me;
    r.receivedTime = now();
    r.lines = lines;
    r.packaging = input.packaging;
    r.note = note || null;
    r.discrepancy = discrepancy;
    pkg.location = "WAREHOUSE";
    pkg.heldBy = null;
    pkg.returnedTime = now();
    // The same event text as the seed, so the Client's tracking shows "Back at the warehouse".
    event(o, "Package event: Return received.", me);
    // Intact units still allocated to the order come back to physical and reserved stock (PROJECT_DETAILS 6.1).
    for (const l of lines) {
      const good = l.received - l.damaged;
      if (good <= 0) continue;
      const p = productOf(l.productID);
      const before = p.physicalStock;
      p.physicalStock += good;
      p.reservedStock += good;
      db.warehouse.stockMoves.push({ moveID: nextID("stockMove"), productID: p.productID, kind: "RETURN", before, after: p.physicalStock, by: me, time: now(), note: `Return of ${pkg.packageCode}` });
    }
    let shortageCaseID: number | null = null;
    if (discrepancy) {
      const first = lines.find((l) => l.received < l.expected || l.damaged > 0)!;
      shortageCaseID = nextID("shortageCase");
      db.shortageCases.push({
        shortageCaseID,
        orderID: o.orderID,
        productID: first.productID,
        missingQuantity: first.expected - (first.received - first.damaged),
        orderedQuantity: first.expected,
        caseStatus: "OPEN",
        reportedTime: now(),
        reportedBy: me,
        note,
        decision: null,
        decidedBy: null,
        decidedTime: null,
        decisionReason: null,
        refundNote: null,
      });
      event(o, `Shortage reported: ${first.expected - (first.received - first.damaged)} of ${productOf(first.productID).SKU}.`, me);
    }
    // A return before any delivery attempt puts the packed order back in the queue for a new pickup list.
    if (!r.failedAttempt && o.orderStatus === "SHIPPED") o.orderStatus = "READY_FOR_PICKUP";
    audit(me, "RETURN_RECEIVED", "PACKAGE", pkg.packageID, { status: "AWAITING_WAREHOUSE" }, { status: "RECEIVED", discrepancy });
    return ok(
      discrepancy
        ? `Package ${pkg.packageCode} is back in the warehouse. Shortage case ${shortageCaseID} reports what did not match; an Admin decides next.`
        : `Package ${pkg.packageCode} is back in the warehouse, all units intact.`,
      { discrepancy, shortageCaseID },
    );
  }, 380);
}

// ----- stock (GAP: PROJECT_DETAILS 6.1 to 6.3 and 8.8) ------------------------------------------------------------

function stockRow(p: Product): StockRow {
  const move = db.warehouse.stockMoves.filter((m) => m.productID === p.productID).sort((a, b) => b.time - a.time)[0];
  return {
    productID: p.productID,
    sku: p.SKU,
    name: p.name,
    physicalStock: p.physicalStock,
    reservedStock: p.reservedStock,
    availableStock: Math.max(0, p.physicalStock - p.reservedStock),
    lowStockThreshold: p.lowStockThreshold,
    listingStatus: p.listingStatus,
    lastMove: move ? { kind: move.kind, change: move.after - move.before, after: move.after, by: move.by, time: move.time } : null,
  };
}

/** GAP: every product with its physical, reserved and available stock. */
export function readStock(): Promise<ActionResult<StockRow[]>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return read(() => ok("", db.products.slice().sort((a, b) => a.SKU.localeCompare(b.SKU)).map(stockRow)));
}

const stockCommands = new Map<string, ActionResult<StockRow>>();

/** GAP: units received from a supplier add to the physical stock. */
export function recordRestock(productID: number, units: number, note: string, requestId: string): Promise<ActionResult<StockRow>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return change((user) => {
    const key = `${user.username}:${requestId}`;
    if (stockCommands.has(key)) return stockCommands.get(key)!;
    const p = db.products.find((x) => x.productID === productID);
    if (!p) return fail("This product could not be found.", { status: 404 });
    if (!Number.isInteger(units) || units < 1 || units > 9999) return fail("Type a number of units from 1 to 9,999.", { field: "units", status: 400 });
    if (note.trim().length > 300) return fail("Use at most 300 characters.", { field: "note", status: 400 });
    const before = p.physicalStock;
    p.physicalStock += units;
    db.warehouse.stockMoves.push({ moveID: nextID("stockMove"), productID, kind: "RESTOCK", before, after: p.physicalStock, by: user.username, time: now(), note: note.trim() || null });
    audit(user.username, "STOCK_RESTOCKED", "PRODUCT", productID, { physicalStock: before }, { physicalStock: p.physicalStock });
    const result = ok(`Restock recorded for ${p.SKU}: ${units} ${units === 1 ? "unit" : "units"} added. Physical stock is now ${p.physicalStock}.`, stockRow(p));
    stockCommands.set(key, result);
    return result;
  });
}

/** GAP: the units counted on the shelves replace the physical stock (a genuine 0 can be recorded). */
export function recordCount(productID: number, counted: number, reason: string, requestId: string): Promise<ActionResult<StockRow>> {
  if (WAREHOUSE_LIVE) return notConnected();
  return change((user) => {
    const key = `${user.username}:${requestId}`;
    if (stockCommands.has(key)) return stockCommands.get(key)!;
    const p = db.products.find((x) => x.productID === productID);
    if (!p) return fail("This product could not be found.", { status: 404 });
    if (!Number.isInteger(counted) || counted < 0 || counted > 99999) return fail("Type the counted units, from 0 to 99,999.", { field: "counted", status: 400 });
    const why = reason.trim();
    if (why.length < 5 || why.length > 300) return fail("Type a reason of 5 to 300 characters.", { field: "reason", status: 400 });
    const before = p.physicalStock;
    p.physicalStock = counted;
    db.warehouse.stockMoves.push({ moveID: nextID("stockMove"), productID, kind: "COUNT", before, after: counted, by: user.username, time: now(), note: why });
    audit(user.username, "STOCK_COUNTED", "PRODUCT", productID, { physicalStock: before }, { physicalStock: counted, reason: why });
    const diff = counted - before;
    const words = diff === 0 ? "no change" : `${diff > 0 ? "+" : ""}${diff}`;
    const result = ok(`Count recorded for ${p.SKU}: physical stock is now ${counted} (${words}).`, stockRow(p));
    stockCommands.set(key, result);
    return result;
  });
}

// ----- shared with the test tools ----------------------------------------------------------------------------

export const warehouseWorld = { stateOf, isMineActive, isAvailable, packageOf, itemsOf, productOf, orderOfID, event, audit, openShortages, taskOf, openAssignment, notReadyForList };
export { workerNoticeMessage };
