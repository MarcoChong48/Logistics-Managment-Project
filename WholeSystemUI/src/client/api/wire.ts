import { ApiError } from "../../shared/api/http";
import { isOrderReference } from "../lib/orderReference";
import type {
  Checkout, ClientAccount, ClientProduct, CreatedOrder, DeliveryDefaults, DeliveryAttemptRow, Notice,
  NoticesPage, OrderDeliveryDetails, OrderDetails, OrdersPage, OrderTracking, PaymentAttemptRow, TestPaymentAnswer, TrackingEvent,
} from "./types";

const MAX_ID = 9223372036854775807n;
const instantFormat = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

export function invalidResponse(): ApiError {
  return new ApiError("Could not read the server’s answer.", 0, "CLIENT_RESPONSE_INVALID");
}

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw invalidResponse();
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw invalidResponse();
  return value;
}

function flag(value: unknown): boolean {
  if (typeof value !== "boolean") throw invalidResponse();
  return value;
}

export function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw invalidResponse();
  return value;
}

function amount(value: unknown): number {
  if (typeof value !== "number" || value < 0 || value > 9_999_999_999.99
    || Math.round(value * 100) / 100 !== value) throw invalidResponse();
  return value;
}

function time(value: unknown): number {
  if (typeof value !== "string" || !instantFormat.test(value)) throw invalidResponse();
  const millis = Date.parse(value);
  if (!Number.isFinite(millis) || new Date(millis).toISOString().slice(0, 19) !== value.slice(0, 19)) {
    throw invalidResponse();
  }
  return millis;
}

function nullable<T>(value: unknown, parse: (input: unknown) => T): T | null {
  return value === null ? null : parse(value);
}

function list<T>(value: unknown, parse: (input: unknown) => T): T[] {
  if (!Array.isArray(value)) throw invalidResponse();
  return value.map(parse);
}

export function isDecimalId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= MAX_ID;
}

function decimalId(value: unknown): string {
  if (!isDecimalId(value)) throw invalidResponse();
  return value;
}

function reference(value: unknown): string {
  if (!isOrderReference(value)) throw invalidResponse();
  return value;
}

/** Preserve Java long IDs before JSON numbers round, with a token-aware fallback for older browsers. */
export function parseNumericIds(source: string, property: string): unknown {
  let needsFallback = false;
  const result: unknown = JSON.parse(source, (key, value, context?: { source?: string }) => {
    if (key !== property) return value;
    if (typeof value !== "number") throw invalidResponse();
    if (context?.source) return decimalId(context.source);
    if (Number.isSafeInteger(value)) return decimalId(String(value));
    needsFallback = true;
    return value;
  });
  if (!needsFallback) return result;

  // Match complete JSON string tokens so a product name containing JSON-looking text remains untouched.
  const tokens = /"(?:[^"\\]|\\[\s\S])*"(?:(\s*:\s*)(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?))?/g;
  return JSON.parse(source.replace(tokens, (token: string, separator?: string, number?: string) => {
    if (separator === undefined || number === undefined) return token;
    const key = token.slice(0, -(number.length + separator.length));
    return JSON.parse(key) === property ? key + separator + JSON.stringify(decimalId(number)) : token;
  }));
}

export function defaults(value: unknown): DeliveryDefaults {
  const row = record(value);
  return {
    recipientName: nullable(row.recipientName, text),
    contactPhone: nullable(row.contactPhone, text),
    deliveryAddress: nullable(row.deliveryAddress, text),
  };
}

export function account(value: unknown): ClientAccount {
  const row = record(value);
  return { userId: decimalId(row.userId), username: text(row.username), createdAt: time(row.createdAt), deliveryDefaults: defaults(row.deliveryDefaults) };
}

export function products(value: unknown): ClientProduct[] {
  const result = list(value, (item) => {
    const row = record(item);
    const availableStock = count(row.availableStock);
    if (availableStock > 2147483647) throw invalidResponse();
    return {
      productId: decimalId(row.productId), sku: text(row.sku), name: text(row.name),
      currentPriceHkd: amount(row.currentPriceHkd), availableStock,
    };
  });
  if (new Set(result.map((product) => product.productId)).size !== result.length) throw invalidResponse();
  return result;
}

export function createdOrder(value: unknown): CreatedOrder {
  const row = record(value);
  if (row.orderStatus !== "AWAITING_PAYMENT") throw invalidResponse();
  return {
    orderReference: reference(row.orderReference), orderStatus: row.orderStatus,
    totalAmount: amount(row.totalAmount), paymentDeadline: time(row.paymentDeadline),
  };
}

function orderHeader(row: Record<string, unknown>) {
  return {
    orderReference: reference(row.orderReference),
    createdAt: time(row.createdAt),
    orderStatus: text(row.orderStatus),
    paymentDeadline: nullable(row.paymentDeadline, time),
    totalAmountHkd: amount(row.totalAmountHkd),
  };
}

export function ordersPage(value: unknown): OrdersPage {
  const row = record(value);
  return {
    orders: list(row.orders, (item) => {
      const summary = record(item);
      const header = orderHeader(summary);
      const items = record(summary.itemSummary);
      return {
        ...header,
        itemSummary: { productCount: count(items.productCount), totalQuantity: count(items.totalQuantity) },
        clientStep: header.orderStatus === "AWAITING_PAYMENT" && (header.paymentDeadline ?? 0) > Date.now() ? "PAY" : null,
        stepNote: null,
      };
    }),
    nextCursor: nullable(row.nextCursor, reference),
  };
}

function paymentAttempt(value: unknown): PaymentAttemptRow {
  const row = record(value);
  return {
    status: text(row.status),
    createdAt: time(row.createdAt),
    acceptedAt: nullable(row.acceptedAt, time),
    refunds: list(row.refunds, (refund) => {
      const r = record(refund);
      return {
        status: text(r.status), amountHkd: amount(r.amountHkd),
        requestedAt: time(r.requestedAt), completedAt: nullable(r.completedAt, time),
      };
    }),
  };
}

export function deliveryDetails(value: unknown): OrderDeliveryDetails {
  const row = record(value);
  return { version: count(row.version), recipientName: text(row.recipientName), phone: text(row.phone), address: text(row.address) };
}

export function orderDetails(value: unknown, expectedReference: string): OrderDetails {
  const row = record(value);
  const header = orderHeader(row);
  if (header.orderReference !== expectedReference) throw invalidResponse();
  return {
    ...header,
    items: list(row.items, (item) => {
      const entry = record(item);
      const { labelSource } = entry;
      if (labelSource !== "CURRENT_CATALOGUE" && labelSource !== "UNAVAILABLE") throw invalidResponse();
      return {
        sku: nullable(entry.sku, text), name: nullable(entry.name, text), labelSource,
        quantity: count(entry.quantity), unitPriceHkd: amount(entry.unitPriceHkd),
      };
    }),
    deliveryDetails: nullable(row.deliveryDetails, deliveryDetails),
    paymentAttempts: list(row.paymentAttempts, paymentAttempt),
    canCancel: flag(row.canCancel),
  };
}

function trackingEvent(value: unknown): TrackingEvent {
  const row = record(value);
  return {
    type: text(row.type), occurredAt: time(row.occurredAt),
    attemptNumber: nullable(row.attemptNumber, count), cycleNumber: nullable(row.cycleNumber, count),
  };
}

function deliveryAttempt(value: unknown): DeliveryAttemptRow {
  const row = record(value);
  return {
    attemptNumber: count(row.attemptNumber), cycleNumber: nullable(row.cycleNumber, count),
    deliveryAddressVersion: count(row.deliveryAddressVersion),
    startedAt: time(row.startedAt), endedAt: nullable(row.endedAt, time),
    outcome: text(row.outcome), failureReason: nullable(row.failureReason, text),
  };
}

export function tracking(value: unknown, expectedReference: string): OrderTracking {
  const row = record(value);
  if (row.orderReference !== expectedReference) throw invalidResponse();
  return {
    orderReference: expectedReference, orderStatus: text(row.orderStatus), statusLabel: text(row.statusLabel),
    currentStatusSince: nullable(row.currentStatusSince, time), historyComplete: flag(row.historyComplete),
    progression: list(row.progression, trackingEvent), deliveryAttempts: list(row.deliveryAttempts, deliveryAttempt),
    paymentAttempts: list(row.paymentAttempts, paymentAttempt), canChangeDeliveryDetails: flag(row.canChangeDeliveryDetails),
  };
}

export function cancelledOrder(value: unknown, expectedReference: string): { orderReference: string; orderStatus: "CANCELLED" } {
  const row = record(value);
  if (row.orderReference !== expectedReference || row.orderStatus !== "CANCELLED") throw invalidResponse();
  return { orderReference: expectedReference, orderStatus: row.orderStatus };
}

export function checkout(value: unknown, expectedReference: string): Checkout {
  const row = record(value);
  if (row.orderReference !== expectedReference) throw invalidResponse();
  const providerCheckoutAvailable = flag(row.providerCheckoutAvailable);
  const checkoutProvider = !providerCheckoutAvailable ? undefined : row.checkoutProvider === "TEST" ? "TEST" : "STRIPE";
  let checkoutUrl: string | undefined;
  if (checkoutProvider === "STRIPE") {
    checkoutUrl = text(row.checkoutUrl);
    const url = new URL(checkoutUrl);
    if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com" || url.username || url.password) {
      throw invalidResponse();
    }
  }
  return {
    checkoutId: decimalId(row.checkoutId), orderReference: expectedReference, amountHkd: amount(row.amountHkd),
    checkoutExpiresAt: time(row.checkoutExpiresAt), providerCheckoutAvailable, checkoutProvider, checkoutUrl,
  };
}

export function testPayment(value: unknown): TestPaymentAnswer {
  const row = record(value);
  return { orderReference: reference(row.orderReference), accepted: flag(row.accepted) };
}

function notice(value: unknown): Notice {
  const row = record(value);
  const orderReference = nullable(row.orderReference, text);
  return {
    notificationId: decimalId(row.notificationId), type: text(row.type), message: text(row.message),
    orderReference: isOrderReference(orderReference) ? orderReference : null,
    createdAt: time(row.createdAt), isRead: flag(row.isRead),
  };
}

export function notices(value: unknown): NoticesPage {
  const row = record(value);
  return { notifications: list(row.notifications, notice), nextCursor: nullable(row.nextCursor, decimalId) };
}

export function unreadCount(value: unknown): number {
  return count(record(value).unreadCount);
}

export function notificationRead(value: unknown, expectedId: string) {
  const row = record(value);
  if (row.notificationId !== expectedId || row.isRead !== true) throw invalidResponse();
}

export function markedCount(value: unknown): number {
  return count(record(value).markedRead);
}
