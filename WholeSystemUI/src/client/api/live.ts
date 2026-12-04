import { ApiError, requestJson, type RequestOptions } from "../../shared/api/http";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { handleLiveAccessError, readLiveSession } from "../../shared/liveSession";
import { isOrderReference } from "../lib/orderReference";
import { afterFailureOf } from "./afterFailure";
import type { CreateOrderPayload, DeliveryDefaults, DeliveryDetailsInput, OrderSummary } from "./types";
import * as wire from "./wire";

const CLIENT = "/api/client";
const ACCOUNT = CLIENT + "/account";
const ORDERS = CLIENT + "/orders";
const NOTIFICATIONS = CLIENT + "/notifications";
const TEST_PAYMENTS = CLIENT + "/test-payments";
const ACTION_WAIT_MS = 30_000;
const ORDER_UNAVAILABLE = "This order is unavailable.";

type Identity = Pick<NonNullable<ReturnType<typeof readLiveSession>>, "username" | "userID">;

interface ActionOptions {
  timeout?: ApiError;
  refresh?: "success" | "review";
  message?: (error: ApiError) => string;
}

let dataVersion = 0;
const dataListeners = new Set<() => void>();

export function getClientDataVersion() {
  return dataVersion;
}

export function subscribeToClientDataChanges(listener: () => void) {
  dataListeners.add(listener);
  return () => { dataListeners.delete(listener); };
}

export function notifyClientDataChanged() {
  dataVersion += 1;
  for (const listener of dataListeners) listener();
}

function sessionEnded() {
  return new ApiError("Your session has ended. Please log in again.", 401, "SHARED_SESSION_ENDED");
}

function stillCurrent(identity: Identity): boolean {
  const current = readLiveSession();
  return current?.username === identity.username && current.userID === identity.userID;
}

function orderUrl(reference: string): string {
  if (!isOrderReference(reference)) throw new ApiError(ORDER_UNAVAILABLE, 404, "CLIENT_ORDER_NOT_FOUND");
  return ORDERS + "/" + encodeURIComponent(reference);
}

function pageUrl(path: string, cursor: string | null, limit: number): string {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor !== null) query.set("cursor", cursor);
  return path + "?" + query;
}

async function verifyAccount(identity: Identity, signal?: AbortSignal) {
  if (!stillCurrent(identity)) throw sessionEnded();
  const account = wire.account(await requestJson("GET", ACCOUNT, { signal }));
  if (!stillCurrent(identity) || account.username !== identity.username
    || (identity.userID !== null && account.userId !== identity.userID)) {
    throw sessionEnded();
  }
  return account;
}

async function readBound(identity: Identity, path: string, signal?: AbortSignal) {
  const answer = await requestJson("GET", path, { signal });
  await verifyAccount(identity, signal);
  return answer;
}

async function writeBound(identity: Identity, method: string, path: string, options: RequestOptions = {}) {
  const answer = await requestJson(method, path, {
    ...options,
    // Token acquisition or a CSRF retry can see another tab's new session cookie.
    beforeSend: async () => { await verifyAccount(identity, options.signal); },
  });
  await verifyAccount(identity, options.signal);
  return answer;
}

async function withinDeadline<T>(work: (signal: AbortSignal) => Promise<T>, timeout: ApiError): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(timeout);
      reject(timeout);
    }, ACTION_WAIT_MS);
  });
  try {
    return await Promise.race([work(controller.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
}

async function runAction<T>(
  work: (identity: Identity, signal?: AbortSignal) => Promise<ActionResult<T>>,
  options: ActionOptions = {},
): Promise<ActionResult<T>> {
  const identity = readLiveSession();
  try {
    if (!identity) throw sessionEnded();
    const result = options.timeout
      ? await withinDeadline((signal) => work(identity, signal), options.timeout)
      : await work(identity);
    if (!stillCurrent(identity)) throw sessionEnded();
    if (options.refresh) notifyClientDataChanged();
    return result;
  } catch (failure) {
    const error = failure instanceof ApiError ? failure : wire.invalidResponse();
    if (identity ? stillCurrent(identity) : readLiveSession() === null) {
      const accessError = handleLiveAccessError(error);
      if (!accessError && options.refresh === "review") notifyClientDataChanged();
    }
    return fail(options.message?.(error) ?? error.message, { status: error.status, code: error.code, field: error.field });
  }
}

const timeoutError = (message: string, code: string) => new ApiError(message, 0, code);

function createOrderJson(payload: CreateOrderPayload): string {
  const { items, recipientName, contactPhone, deliveryAddress } = payload;
  const rawJSON = (JSON as typeof JSON & { rawJSON?: (value: string) => unknown }).rawJSON;
  const serializedItems = items.map(({ productId, quantity }) => {
    if (!wire.isDecimalId(productId)) {
      throw new ApiError("Use whole numbers within range for product IDs and quantities.", 400, "CLIENT_ORDER_INVALID");
    }
    if (BigInt(productId) <= BigInt(Number.MAX_SAFE_INTEGER)) {
      return JSON.stringify({ productId: Number(productId), quantity });
    }
    if (rawJSON) return JSON.stringify({ productId: rawJSON(productId), quantity });
    // Validated positive decimal digits can be emitted as a numeric token without rounding.
    return '{"productId":' + productId + ',"quantity":' + JSON.stringify(quantity) + '}';
  });
  const fields = JSON.stringify({ recipientName, contactPhone, deliveryAddress });
  return '{"items":[' + serializedItems.join(",") + "]," + fields.slice(1);
}

function readClientAccount() {
  return runAction(async (identity) => ok("", await verifyAccount(identity)));
}

function saveDeliveryDefaults(input: DeliveryDefaults) {
  return runAction(async (identity) => {
    const saved = wire.defaults(await writeBound(identity, "PUT", ACCOUNT + "/delivery-defaults", { body: input }));
    const cleared = !saved.recipientName && !saved.contactPhone && !saved.deliveryAddress;
    return ok(cleared ? "Your saved delivery details are cleared." : "Your delivery details are saved. New orders fill them in.", saved);
  }, { refresh: "success" });
}

function readClientProducts(name: string) {
  return runAction(async () => {
    const query = new URLSearchParams({ name });
    const response = await requestJson("GET", CLIENT + "/products?" + query, {
      parse: (source) => wire.parseNumericIds(source, "productId"),
    });
    return ok("", wire.products(response));
  });
}

function createClientOrder(payload: CreateOrderPayload, key: string) {
  return runAction(async (identity, signal) => {
    const created = wire.createdOrder(await writeBound(identity, "POST", ORDERS, {
      serializedBody: createOrderJson(payload), idempotencyKey: key, signal,
    }));
    return ok("Order " + created.orderReference + " is placed.", created);
  }, {
    refresh: "success",
    timeout: timeoutError("The server's answer did not arrive. Retry the same order to check whether it was placed.", "CLIENT_ORDER_RESPONSE_TIMEOUT"),
  });
}

function readClientOrders(cursor: string | null = null, limit = 20) {
  return runAction(async (identity) => ok("", wire.ordersPage(await readBound(identity, pageUrl(ORDERS, cursor, limit)))));
}

function readAllClientOrders() {
  return runAction(async (identity) => {
    const rows: OrderSummary[] = [];
    const cursors = new Set<string>();
    let cursor: string | null = null;
    do {
      const page = wire.ordersPage(await readBound(identity, pageUrl(ORDERS, cursor, 50)));
      rows.push(...page.orders);
      cursor = page.nextCursor;
      if (cursor !== null) {
        if (cursors.has(cursor) || page.orders.length === 0) {
          throw new ApiError("Your orders could not be loaded. Refresh to try again.", 0, "CLIENT_RESPONSE_INVALID");
        }
        cursors.add(cursor);
      }
    } while (cursor !== null);
    return ok("", rows);
  });
}

function readClientOrder(reference: string) {
  return runAction(async (identity) => ok("", wire.orderDetails(await readBound(identity, orderUrl(reference)), reference)));
}

async function orderTracking(identity: Identity, reference: string) {
  return wire.tracking(await readBound(identity, orderUrl(reference) + "/tracking"), reference);
}

function readClientOrderTracking(reference: string) {
  return runAction(async (identity) => ok("", await orderTracking(identity, reference)));
}

function cancelClientOrder(reference: string) {
  return runAction(async (identity, signal) => {
    const path = orderUrl(reference);
    const order = wire.orderDetails(await readBound(identity, path, signal), reference);
    const cancelled = wire.cancelledOrder(await writeBound(identity, "POST", path + "/cancel", { signal }), reference);
    let message = "Order " + reference + " is cancelled.";
    if (order.orderStatus === "READY_FOR_PICKING") {
      message += " What you paid is refunded in full.";
    } else if (order.orderStatus === "AWAITING_PAYMENT" && order.paymentAttempts.some((attempt) => attempt.status === "PENDING")) {
      message += " If a payment still arrives, it is refunded in full.";
    }
    return ok(message, cancelled);
  }, {
    refresh: "review",
    timeout: timeoutError("The cancellation request timed out. Review the refreshed order status before trying again.", "CLIENT_ORDER_CANCELLATION_TIMEOUT"),
    message(error) {
      if (error.status === 404) return ORDER_UNAVAILABLE;
      if (error.status === 409 && error.code === "CLIENT_ORDER_CANCELLATION_NOT_ALLOWED") {
        return "This order can no longer be cancelled here, because the warehouse has started picking it. Refresh to see where it is.";
      }
      return error.message;
    },
  });
}

function startCheckout(reference: string) {
  return runAction(async (identity) => {
    const response = await writeBound(identity, "POST", orderUrl(reference) + "/checkout", {
      parse: (source) => wire.parseNumericIds(source, "checkoutId"),
    });
    return ok("", wire.checkout(response, reference));
  }, { refresh: "success" });
}

/** C1. The same answer comes again for a repeat, so a lost answer can be asked for once more. */
function answerTestPayment(checkoutId: string, outcome: "PAY" | "DECLINE") {
  return runAction(async (identity, signal) => {
    const response = await writeBound(identity, "POST", TEST_PAYMENTS + "/" + encodeURIComponent(checkoutId), { body: { outcome }, signal });
    return ok("", wire.testPayment(response));
  }, {
    refresh: "review",
    timeout: timeoutError("", "CLIENT_TEST_PAYMENT_RESPONSE_TIMEOUT"),
    message: (error) => error.status === 0 ? "The answer did not arrive. Try again: you pay only once." : error.message,
  });
}

function readClientNotifications(cursor: string | null = null, limit = 20) {
  return runAction(async (identity) => ok("", wire.notices(await readBound(identity, pageUrl(NOTIFICATIONS, cursor, limit)))));
}

function readClientUnreadCount() {
  return runAction(async (identity) => ok("", wire.unreadCount(await readBound(identity, NOTIFICATIONS + "/unread-count"))));
}

const notificationOptions: ActionOptions = {
  refresh: "review",
  timeout: timeoutError("The read action could not be confirmed. Review the refreshed inbox before trying again.", "CLIENT_NOTIFICATION_RESPONSE_TIMEOUT"),
  message: (error) => error.status === 404 ? "This notification is unavailable." : error.message,
};

function markClientNotificationRead(id: string): Promise<ActionResult> {
  return runAction(async (identity, signal) => {
    if (!wire.isDecimalId(id)) throw new ApiError("This notification is unavailable.", 404, "CLIENT_NOTIFICATION_NOT_FOUND");
    const response = await writeBound(identity, "POST", NOTIFICATIONS + "/" + encodeURIComponent(id) + "/read", { signal });
    wire.notificationRead(response, id);
    return ok("The notification is marked as read.");
  }, notificationOptions);
}

function markAllClientNotificationsRead() {
  return runAction(async (identity, signal) => {
    const marked = wire.markedCount(await writeBound(identity, "POST", NOTIFICATIONS + "/read-all", { signal }));
    return ok(marked === 1 ? "1 notification is marked as read." : marked + " notifications are marked as read.", marked);
  }, notificationOptions);
}

function readAfterFailure(reference: string) {
  return runAction(async (identity) => ok("", afterFailureOf(await orderTracking(identity, reference))));
}

/** C5 */
function changeOrderDeliveryDetails(reference: string, input: DeliveryDetailsInput) {
  return runAction(async (identity, signal) => {
    const response = await writeBound(identity, "POST", orderUrl(reference) + "/delivery-details", { body: input, signal });
    return ok("", wire.deliveryDetails(response));
  }, {
    refresh: "review",
    timeout: timeoutError("", "CLIENT_ORDER_DETAILS_RESPONSE_TIMEOUT"),
    message(error) {
      if (error.status === 0) return "The answer did not arrive. Save the delivery details again.";
      return error.code === "CLIENT_ORDER_INVALID" ? "Check the recipient name, the contact phone and the address, then save again." : error.message;
    },
  });
}

export const liveClientApi = {
  readClientAccount, saveDeliveryDefaults, readClientProducts, createClientOrder, readClientOrders,
  readAllClientOrders, readClientOrder, readClientOrderTracking, cancelClientOrder, startCheckout,
  answerTestPayment, readClientNotifications, readClientUnreadCount, markClientNotificationRead,
  markAllClientNotificationsRead, readAfterFailure, changeOrderDeliveryDetails,
};
