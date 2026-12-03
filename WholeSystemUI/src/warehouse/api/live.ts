import { isDecimalId, parseNumericIds } from "../../client/api/wire";
import { ApiError, requestJson, type RequestOptions } from "../../shared/api/http";
import { displayCode, hidePrivateValue } from "../../shared/lib/privacy";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { handleLiveAccessError } from "../../shared/liveSession";
import { scanAnswerText } from "../lib/words";
import type {
  Activity, ActivityRow, NewOrderRow, NoticeRow, Notices, OrderList, OrderPickupList, OrderRow, OrderView,
  PickingTask, ScanAnswerData, Summary, WarehouseResourceId,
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
type WireTask = WithWireDates<Omit<PickingTask, "shortageCases" | "reassigned">, "startTime" | "confirmPackingTime">;
type WirePickingChange = Omit<ScanAnswerData, "task"> & { task: WireTask };
type WireNotices = {
  adminRowList: WithWireDates<NoticeRow, "createdTime">[];
  newOrderRowList: WithWireDates<NewOrderRow, "readyTime">[];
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
  const knownField = code === "WAREHOUSE_PICKED_QUANTITY_INVALID"
    ? "quantity"
    : code === "WAREHOUSE_REVERSAL_REASON_INVALID" ? "reason" : undefined;
  return fail(message, { status, code, field: field ?? knownField });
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

const toOptionalTime = (value: string | null) => value === null ? null : toTime(value);
const orderPath = (reference: string) => `${API}/orders/${encodeURIComponent(reference)}`;
const taskPath = (reference: string) => `${orderPath(reference)}/picking-task`;
const pickupListPath = (reference: string) => `${orderPath(reference)}/pickup-list`;
const orderItemIds = (text: string) => parseNumericIds(text, "orderItemID");
const notificationIds = (text: string) => parseNumericIds(text, "notificationID");

function readOrderList(path: string) {
  return call<WireOrders, OrderList>("GET", path, {}, ({ orderRowList, isLimited }) =>
    ok("", { orderRowList: orderRowList.map((row) => ({ ...row, createdTime: toTime(row.createdTime) })), isLimited }));
}

function toTask(wire: WireTask): PickingTask {
  if (!Array.isArray(wire?.lineList) || typeof wire.orderReference !== "string" ||
      typeof wire.canScan !== "boolean" || typeof wire.canConfirmPacking !== "boolean" ||
      typeof wire.hasOpenShortage !== "boolean" || !["PENDING", "IN_PROGRESS", "PACKED"].includes(wire.taskStatus) ||
      wire.lineList.some((line) => !line || !isDecimalId(line.orderItemID) || typeof line.sku !== "string" ||
        typeof line.productName !== "string" || !Number.isInteger(line.orderedQuantity) || !Number.isInteger(line.pickedQuantity))) {
    invalidResponse();
  }
  return { ...wire, startTime: toOptionalTime(wire.startTime), confirmPackingTime: toOptionalTime(wire.confirmPackingTime) };
}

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

function readPickupListAnswer(answer: OrderPickupList, required: boolean): OrderPickupList {
  if (!required && Object.keys(answer).length === 0) return {};
  if (!isDecimalId(answer.pickupListId) || typeof answer.listQrCode !== "string" || !LIST_CODE.test(answer.listQrCode)) {
    invalidResponse();
  }
  return { pickupListId: answer.pickupListId, listQrCode: answer.listQrCode };
}

async function readOrderPickupList(reference: string): Promise<ActionResult<OrderPickupList>> {
  const result = await call<OrderPickupList, OrderPickupList>("GET", pickupListPath(reference), {}, (answer) =>
    ok("", readPickupListAnswer(answer, false)));
  if (result.status === 404) return fail("Pickup list creation is unavailable on this server.", { code: result.code, status: 404 });
  return result;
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
  readOrderPickupList,
  createOrderPickupList: (reference: string, requestId: string) =>
    call<OrderPickupList, OrderPickupList>("POST", pickupListPath(reference), { body: { requestId } }, (answer) => ok("", readPickupListAnswer(answer, true))),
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
