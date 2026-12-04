import { isDecimalId, parseNumericIds } from "../../client/api/wire";
import { ApiError, requestJson, type RequestOptions } from "../../shared/api/http";
import { displayCode, hidePrivateValue } from "../../shared/lib/privacy";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { handleLiveAccessError } from "../../shared/liveSession";
import { scanAnswerText } from "../lib/words";
import type {
  Activity, ActivityRow, BrokenReason, CancelPickingInput, CheckReturnAnswer, CheckReturnInput, NewOrderRow, NoticeRow, Notices,
  OrderList, OrderRow, OrderView, PackingEvent, PackingView, PickingFailure, PickingTask, ReadyPackage, ReadyPackages, ReturnCheck,
  ReturnLine, ReturnRow, Returns, ScanAnswerData, StockAnswer, StockHistory, StockList, StockMove, StockRow, Summary,
  WarehouseResourceId, WarehouseWork,
} from "./types";

const API = "/api/warehouse";
const REQUEST_TIMEOUT_MS = 30_000;
const ANSWER_LOST = "WAREHOUSE_ANSWER_LOST";
const UNKNOWN_CODE = "[unknown code]";
const LIST_CODE = /^PL-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type WithWireDates<T, K extends keyof T> = Omit<T, K> & {
  [P in K]: null extends T[P] ? string | null : string;
};

type WireActivityRow = WithWireDates<Omit<ActivityRow, "scanned">, "time">;
type WireActivity = { activityRowList: WireActivityRow[]; scanErrorRowList: WireActivityRow[] };
type WireOrders = Omit<OrderList, "orderRowList"> & { orderRowList: WithWireDates<OrderRow, "createdTime">[] };
type WireOrder = WithWireDates<Omit<OrderView, "timelineRowList">, "createdTime"> & { timelineRowList: WireActivityRow[] };
type WirePacking = Omit<WithWireDates<PackingView, "packedTime" | "readyTime" | "assignedTime">, "eventList" | "returnCheck"> & {
  eventList: WithWireDates<PackingEvent, "time">[];
  returnCheck: WithWireDates<ReturnCheck, "checkedTime"> | null;
};
type WireTask = Omit<WithWireDates<PickingTask, "startTime" | "confirmPackingTime">, "packing" | "pickingFailure" | "reassigned"> & {
  packing: WirePacking | null;
  pickingFailure: WithWireDates<PickingFailure, "failedTime"> | null;
};
type WirePickingChange = Omit<ScanAnswerData, "task"> & { task: WireTask };
type WireReadyPackages = Omit<ReadyPackages, "packageRowList"> & { packageRowList: WithWireDates<ReadyPackage, "readyTime" | "assignedTime">[] };
type WireReturn = WithWireDates<ReturnRow, "handedBackTime" | "checkedTime">;
type WireReturns = { waitingRowList: WireReturn[]; checkedRowList: WireReturn[] };
type WireMove = WithWireDates<StockMove, "time">;
type WireProduct = Omit<StockRow, "lastMove"> & { lastMove: WireMove | null };
type WireNotices = {
  adminRowList: WithWireDates<NoticeRow, "createdTime">[];
  newOrderRowList: WithWireDates<NewOrderRow, "readyTime">[];
};

/** The field that a refusal is about. The stand-in names the same ones. */
const FIELD_OF: Record<string, string> = {
  WAREHOUSE_PICKED_QUANTITY_INVALID: "quantity",
  WAREHOUSE_REVERSAL_REASON_INVALID: "reason",
  WAREHOUSE_CANCEL_REASON_INVALID: "reason",
  WAREHOUSE_CANCEL_NOTE_INVALID: "note",
  WAREHOUSE_CANCEL_UNITS_INVALID: "units",
  WAREHOUSE_RETURN_CODE_WRONG: "packageCode",
  WAREHOUSE_RETURN_UNITS_INVALID: "units",
  WAREHOUSE_UNITS_INVALID: "units",
  WAREHOUSE_COUNT_INVALID: "units",
  WAREHOUSE_REASON_INVALID: "reason",
  WAREHOUSE_NOTE_INVALID: "note",
};

let dataVersion = 0;
const listeners = new Set<() => void>();

export const getWarehouseDataVersion = () => dataVersion;

export function subscribeToWarehouseDataChanges(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function invalidate() {
  dataVersion += 1;
  listeners.forEach((listener) => listener());
}

async function withDeadline<T>(send: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new ApiError("The server’s answer timed out.", 0, ANSWER_LOST));
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([send(controller.signal), deadline]);
  } finally {
    clearTimeout(timeout);
  }
}

function invalidResponse(): never {
  throw new ApiError("Could not read the server’s answer.", 0, "WAREHOUSE_RESPONSE_INVALID");
}

function asFailure<T>(error: unknown, write: boolean): ActionResult<T> {
  const apiError = error instanceof ApiError
    ? error
    : new ApiError("Could not read the server’s answer.", 0, "WAREHOUSE_RESPONSE_INVALID");
  const { message, status, code, field } = apiError;
  handleLiveAccessError({ status, code });
  if (write && (status === 0 || status >= 500 || code === "SHARED_UNEXPECTED_ERROR")) {
    return fail("The answer did not arrive.", { code: ANSWER_LOST, status: 0 });
  }
  return fail(message, { status, code, field: field ?? FIELD_OF[code ?? ""] });
}

async function call<TWire, T>(
  method: "GET" | "POST", path: string, options: RequestOptions, map: (answer: TWire) => ActionResult<T>,
): Promise<ActionResult<T>> {
  try {
    const answer = await withDeadline((signal) => requestJson<TWire>(method, path, { ...options, signal }));
    if (!answer || typeof answer !== "object" || Array.isArray(answer) || "code" in answer) invalidResponse();
    const result = map(answer);
    if (method === "POST") invalidate();
    return result;
  } catch (error) {
    return asFailure(error, method === "POST");
  }
}

function toTime(value: string): number {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) invalidResponse();
  return time;
}

const toOptionalTime = (value: string | null | undefined) => value === null || value === undefined ? null : toTime(value);
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;
const orderPath = (reference: string) => `${API}/orders/${encodeURIComponent(reference)}`;
const taskPath = (reference: string) => `${orderPath(reference)}/picking-task`;
const returnPath = (returnID: string) => `${API}/returns/${encodeURIComponent(returnID)}`;
const stockPath = (productID: string) => `${API}/stock/${encodeURIComponent(productID)}`;
const orderItemIds = (text: string) => parseNumericIds(text, "orderItemID");
const notificationIds = (text: string) => parseNumericIds(text, "notificationID");

function readOrderList(path: string) {
  return call<WireOrders, OrderList>("GET", path, {}, ({ orderRowList, isLimited }) =>
    ok("", { orderRowList: orderRowList.map((row) => ({ ...row, createdTime: toTime(row.createdTime) })), isLimited }));
}

function toTask(wire: WireTask): PickingTask {
  if (!Array.isArray(wire?.lineList) || typeof wire.orderReference !== "string" ||
      typeof wire.canScan !== "boolean" || typeof wire.canConfirmPacking !== "boolean" ||
      typeof wire.hasOpenShortage !== "boolean" || typeof wire.canCancelPicking !== "boolean" ||
      !["PENDING", "IN_PROGRESS", "PACKED", "FAILED"].includes(wire.taskStatus) ||
      wire.lineList.some((line) => !line || !isDecimalId(line.orderItemID) || typeof line.sku !== "string" ||
        typeof line.productName !== "string" || !Number.isInteger(line.orderedQuantity) || !Number.isInteger(line.pickedQuantity))) {
    invalidResponse();
  }
  const { packing, pickingFailure } = wire;
  return {
    ...wire,
    startTime: toOptionalTime(wire.startTime),
    confirmPackingTime: toOptionalTime(wire.confirmPackingTime),
    packing: packing ? toPacking(packing) : null,
    pickingFailure: pickingFailure ? { ...pickingFailure, failedTime: toTime(pickingFailure.failedTime) } : null,
  };
}

function checkReturnLines(lines: ReturnLine[]): void {
  if (!Array.isArray(lines) || lines.some((line) => !isDecimalId(line.orderItemID) || typeof line.sku !== "string" || !isCount(line.quantity))) invalidResponse();
}

function toPacking(wire: WirePacking): PackingView {
  if (!isDecimalId(wire.packageID) || typeof wire.packageCode !== "string" || !wire.packageCode || !Array.isArray(wire.eventList)) invalidResponse();
  if (wire.returnCheck) checkReturnLines(wire.returnCheck.lineList);
  return {
    ...wire,
    packedTime: toTime(wire.packedTime),
    readyTime: toOptionalTime(wire.readyTime),
    assignedTime: toOptionalTime(wire.assignedTime),
    eventList: wire.eventList.map((event) => ({ ...event, time: toTime(event.time) })),
    returnCheck: wire.returnCheck ? { ...wire.returnCheck, checkedTime: toTime(wire.returnCheck.checkedTime) } : null,
  };
}

function toReturn(wire: WireReturn): ReturnRow {
  if (!isDecimalId(wire.returnID) || !isDecimalId(wire.packageID)) invalidResponse();
  checkReturnLines(wire.lineList);
  return { ...wire, handedBackTime: toTime(wire.handedBackTime), checkedTime: toOptionalTime(wire.checkedTime) };
}

const toMove = (wire: WireMove): StockMove => ({ ...wire, time: toTime(wire.time) });

function toProduct(wire: WireProduct): StockRow {
  if (!isDecimalId(wire.productID) || typeof wire.sku !== "string" ||
      ![wire.physicalStock, wire.reservedStock, wire.availableStock, wire.shortfall, wire.lowStockThreshold].every(isCount)) invalidResponse();
  return { ...wire, lastMove: wire.lastMove ? toMove(wire.lastMove) : null };
}

const writeStock = (productID: string, action: string, body: object) =>
  call<{ message: string; product: WireProduct }, StockAnswer>("POST", `${stockPath(productID)}/${action}`, { body }, (answer) => {
    if (typeof answer.message !== "string") invalidResponse();
    return ok(answer.message, { message: answer.message, product: toProduct(answer.product) });
  });

function readPickingTask(reference: string) {
  return call<WireTask, PickingTask>("GET", taskPath(reference), { parse: orderItemIds }, (answer) => ok("", toTask(answer)));
}

async function readMyOrders(): Promise<ActionResult<OrderList>> {
  const orders = await readOrderList(`${API}/orders/mine`);
  if (!orders.ok || !orders.data) return orders;

  // The list is capped at 200 and a task can be reassigned before its detail read.
  const rows = orders.data.orderRowList;
  const orderRowList: OrderRow[] = [];
  for (let index = 0; index < rows.length; index += 8) {
    const enriched = await Promise.all(rows.slice(index, index + 8).map(async (row) => {
      const task = await readPickingTask(row.orderReference);
      return { ...row, hasOpenShortage: task.data?.hasOpenShortage };
    }));
    orderRowList.push(...enriched);
  }
  return ok("", { ...orders.data, orderRowList });
}

function writePicking(path: string, options: RequestOptions, expected: ScanAnswerData["result"][], scanned?: string) {
  return call<WirePickingChange, ScanAnswerData>("POST", path, { ...options, parse: orderItemIds }, (answer) => {
    if (!expected.includes(answer.result) || typeof answer.message !== "string") invalidResponse();
    const task = toTask(answer.task);
    const message = scanned === undefined ? answer.message : scanAnswerText(answer.result, scanned, task);
    return ok(message, { result: answer.result, message, task });
  });
}

function toActivity(row: WireActivityRow): ActivityRow {
  const activity = { time: toTime(row.time), kind: row.kind, orderReference: row.orderReference };
  // The accepted and extra-unit templates contain a matched catalogue SKU. A wrong-product
  // reason interpolates the untrusted input, and reversals only supply an unstructured note.
  if (row.kind === "ACCEPTED") {
    const code = /^Picked 1 unit of ([A-Z0-9-]{3,60})\.$/.exec(row.text)?.[1];
    const label = hidePrivateValue(code ?? null) ?? "a product";
    return { ...activity, scanned: code, text: `Picked 1 unit of ${label}.` };
  }
  if (row.kind === "PACKED") return { ...activity, text: "Packing confirmed. Order ready for delivery pickup." };
  if (row.kind === "PICKING_FAILED") return { ...activity, text: "Picking cancelled. An Admin refunds and cancels the order." };
  if (row.kind === "REVERSED") return { ...activity, text: "Pick reversed." };

  const extra = /^Extra unit\. All (\d{1,10}) units of ([A-Z0-9-]{3,60})(?: [\s\S]*?)? were already picked\. No unit was added\.$/.exec(row.text);
  if (extra) {
    const [, count, code] = extra;
    const label = hidePrivateValue(code) ?? "a product";
    return { ...activity, scanned: code, text: `Extra unit. All ${count} units of ${label} were already picked. No unit was added.` };
  }
  const wrong = /^Wrong product\. ([\s\S]*) is not on this order\. No unit was added\.$/.exec(row.text)?.[1];
  if (wrong !== undefined) {
    const recognised = wrong === `${row.orderReference}-PACKAGE` || LIST_CODE.test(wrong);
    const code = recognised && displayCode(wrong.toUpperCase()) !== UNKNOWN_CODE ? wrong : UNKNOWN_CODE;
    return { ...activity, scanned: code, text: `Wrong product. ${code} is not on this order. No unit was added.` };
  }
  return { ...activity, text: "Scan rejected." };
}

export const liveWarehouse = {
  readSummary: () => call<Summary, Summary>("GET", `${API}/summary`, {}, (answer) => ok("", answer)),
  readAvailableOrders: () => readOrderList(`${API}/orders/available`),
  readMyOrders,
  readOrderHistory: () => readOrderList(`${API}/orders`),
  readOrder: (reference: string) => call<WireOrder, OrderView>("GET", orderPath(reference), { parse: orderItemIds }, (answer) =>
    ok("", {
      ...answer, createdTime: toTime(answer.createdTime),
      timelineRowList: answer.timelineRowList.map((row) => ({ ...row, time: toTime(row.time) })),
    })),
  readPickingTask,
  // The page normalizes a new scan. A saved scan must keep the exact text that Spring hashed.
  recordScan: (reference: string, scannedIdentifier: string, requestId: string) =>
    writePicking(`${taskPath(reference)}/scans`, { body: { scannedIdentifier, requestId } }, ["ACCEPTED", "REJECTED"], scannedIdentifier),
  lowerPickedQuantity: (reference: string, orderItemID: WarehouseResourceId, pickedQuantity: number, reason: string, requestId: string) =>
    writePicking(`${taskPath(reference)}/items/${encodeURIComponent(orderItemID)}/picked-quantity`, { body: { pickedQuantity, reason, requestId } }, ["REVERSED"]),
  confirmPacking: (reference: string) => writePicking(`${taskPath(reference)}/confirm-packing`, {}, ["PACKED"]),
  readPackage: (reference: string) => call<{ packageQrCode: string }, { packageQrCode: string }>("GET", `${orderPath(reference)}/package`, {}, (answer) => {
    if (typeof answer.packageQrCode !== "string" || !answer.packageQrCode.trim()) invalidResponse();
    return ok("", { packageQrCode: answer.packageQrCode });
  }),
  cancelPicking: (reference: string, input: CancelPickingInput, requestId: string) =>
    writePicking(`${taskPath(reference)}/cancel`, { body: { ...input, requestId } }, ["FAILED"]),
  readWarehouseWork: () => call<WarehouseWork, WarehouseWork>("GET", `${API}/work`, {}, (answer) => {
    if (![answer.readyForPickup, answer.returnsToCheck, answer.shortfall, answer.lowStock].every(isCount) || !Array.isArray(answer.shortfallProducts)) invalidResponse();
    return ok("", answer);
  }),
  readReadyPackages: () => call<WireReadyPackages, ReadyPackages>("GET", `${API}/ready-packages`, {}, (answer) =>
    ok("", { ...answer, packageRowList: answer.packageRowList.map((row) => ({ ...row, readyTime: toTime(row.readyTime), assignedTime: toOptionalTime(row.assignedTime) })) })),
  readReturns: () => call<WireReturns, Returns>("GET", `${API}/returns`, { parse: orderItemIds }, (answer) =>
    ok("", { waitingRowList: answer.waitingRowList.map(toReturn), checkedRowList: answer.checkedRowList.map(toReturn) })),
  readReturn: (returnID: string) => call<WireReturn, ReturnRow>("GET", returnPath(returnID), { parse: orderItemIds }, (answer) => ok("", toReturn(answer))),
  checkReturn: (returnID: string, input: CheckReturnInput, requestId: string) =>
    call<Omit<CheckReturnAnswer, "returnRow"> & { returnRow: WireReturn }, CheckReturnAnswer>("POST", `${returnPath(returnID)}/check`, { body: { ...input, requestId }, parse: orderItemIds }, (answer) => {
      if (!["READY_FOR_REDELIVERY", "RETURN_DAMAGED", "CANCELLED"].includes(answer.result) || typeof answer.message !== "string") invalidResponse();
      return ok(answer.message, { ...answer, returnRow: toReturn(answer.returnRow) });
    }),
  readStock: () => call<Omit<StockList, "productRowList"> & { productRowList: WireProduct[] }, StockList>("GET", `${API}/stock`, {}, (answer) =>
    ok("", { ...answer, productRowList: answer.productRowList.map(toProduct) })),
  readStockHistory: (productID: string) => call<{ movementRowList: WireMove[] }, StockHistory>("GET", `${stockPath(productID)}/movements`, {}, (answer) =>
    ok("", { movementRowList: answer.movementRowList.map(toMove) })),
  recordRestock: (productID: string, units: number, note: string, requestId: string) => writeStock(productID, "restock", { units, note, requestId }),
  recordCount: (productID: string, counted: number, reason: string, requestId: string) => writeStock(productID, "count", { counted, reason, requestId }),
  recordBrokenItems: (productID: string, input: { units: number; reason: BrokenReason; note: string }, requestId: string) =>
    writeStock(productID, "broken", { ...input, requestId }),
  readNotifications: () => call<WireNotices, Notices>("GET", `${API}/notifications`, { parse: notificationIds }, (answer) =>
    ok("", {
      adminRowList: answer.adminRowList.map((row) => ({ ...row, createdTime: toTime(row.createdTime) })),
      newOrderRowList: answer.newOrderRowList.map((row) => ({ ...row, readyTime: toTime(row.readyTime) })),
    })),
  markNotificationRead: (id: WarehouseResourceId) => call<object, undefined>("POST", `${API}/notifications/${encodeURIComponent(id)}/read`, {}, (answer) => {
    if (Object.keys(answer).length !== 0) invalidResponse();
    return ok("");
  }),
  markAllNotificationsRead: () => call<{ markedCount: number }, { markedCount: number }>("POST", `${API}/notifications/read-all`, {}, ({ markedCount }) => {
    if (!Number.isInteger(markedCount) || markedCount < 0) invalidResponse();
    return ok("", { markedCount });
  }),
  readActivity: () => call<WireActivity, Activity>("GET", `${API}/activity`, {}, (answer) =>
    ok("", { activityRowList: answer.activityRowList.map(toActivity), scanErrorRowList: answer.scanErrorRowList.map(toActivity) })),
};
