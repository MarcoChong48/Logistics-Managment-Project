// The stand-in Client API. Each function is one Spring Boot endpoint of the Client (method and path in its
// comment), answers with the same fields, and follows the same rules (CLIENT_README.md and the Java in
// com/lms/backend/client/). The Client API chooses these fixtures for the stand-in build.

import { commit, db, nextID, respond } from "../../sample/store";
import type { NotificationType, Order, Payment, Product, Refund, User } from "../../sample/types";
import { CHECKOUT_WINDOW, failureCode, failureMessage, noticeMessage, PAYMENT_WINDOW } from "../../sample/clientWorld";
import { packageOf } from "../../sample/fulfilment";
import { request } from "../../shared/auth";
import { restartSessionTimer } from "../../shared/session";
import { now } from "../../shared/lib/clock";
import { formatClock, formatMoney } from "../../shared/lib/format";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { detailsCanChange } from "../lib/orderView";
import { afterFailureOf } from "./afterFailure";
import { cleanText, deliveryFieldProblem, FIELD_LABEL, MAX_ORDER_TOTAL, type DeliveryField } from "./rules";
import type {
  Checkout,
  ClientAccount,
  ClientProduct,
  ClientStep,
  CreatedOrder,
  CreateOrderPayload,
  DeliveryDefaults,
  DeliveryDetailsInput,
  NoticesPage,
  OrderDeliveryDetails,
  OrderDetails,
  OrdersPage,
  OrderSummary,
  OrderTracking,
  PaymentAttemptRow,
  TestPaymentAnswer,
  TrackingEvent,
} from "./types";

// ----- session and ownership --------------------------------------------------------------------------

/** The signed-in Client, or the refusal the backend gives (401 without a session, 403 for another role). */
function guard(): { user: User } | { refusal: ActionResult<never> } {
  const session = db.session;
  if (!session) return { refusal: fail("Your session has ended. Please log in again.", { status: 401, code: "SHARED_SESSION_ENDED" }) };
  if (session.mustChangePassword) return { refusal: fail("Choose your own password first.", { status: 403, code: "SHARED_PASSWORD_CHANGE_REQUIRED" }) };
  const user = db.users.find((u) => u.userID === session.userID);
  if (!user || session.role !== "CLIENT") return { refusal: fail("You are not allowed to open that page.", { status: 403, code: "SHARED_ACCESS_DENIED" }) };
  return { user };
}

/** A read: answers after a short wait and restarts the session timer, like every answered request. */
function read<T>(work: () => ActionResult<T>, delayMs = 140): Promise<ActionResult<T>> {
  const result = work();
  if (db.session) restartSessionTimer();
  return respond(result, delayMs);
}

const NOT_FOUND = "This order is unavailable.";

export function orderByReference(reference: string, user: User): Order | null {
  return db.orders.find((o) => o.orderReference === reference && o.clientUserID === user.userID) ?? null;
}

const productByID = (id: number) => db.products.find((p) => p.productID === id) ?? null;
export const availableOf = (p: Product) => Math.max(0, p.physicalStock - p.reservedStock);
const paymentsOf = (o: Order) => db.payments.filter((p) => p.orderID === o.orderID).sort((a, b) => a.createdTime - b.createdTime || a.paymentID - b.paymentID);
const refundsOf = (o: Order) => db.refunds.filter((r) => r.orderID === o.orderID);
const itemsOf = (o: Order) => db.orderItems.filter((i) => i.orderID === o.orderID);
// A cancelled task counts only for a cancelled order: when an Admin sets an order back, its picking starts anew.
const taskOf = (o: Order) => db.pickingTasks.filter((t) => t.orderID === o.orderID && (t.taskStatus !== "CANCELLED" || o.orderStatus === "CANCELLED")).at(-1) ?? null;
const attemptsOf = (o: Order) => db.attempts.filter((a) => a.orderID === o.orderID).sort((a, b) => a.startedTime - b.startedTime);
const newestDetails = (o: Order) => db.deliveryDetails.filter((d) => d.orderID === o.orderID).sort((a, b) => b.version - a.version)[0] ?? null;

// ----- shared changes (also used by the test tools) -----------------------------------------------------

export function orderEvent(o: Order, text: string, actor: string | null = null, time = now()) {
  db.events.push({ eventID: nextID("event"), orderID: o.orderID, time, text, actor });
}

export function addNotice(o: Order, type: NotificationType, failure: string | null = null) {
  db.notifications.push({
    notificationID: nextID("notification"),
    clientUserID: o.clientUserID,
    type,
    message: noticeMessage(type, failure),
    orderID: o.orderID,
    createdTime: now(),
    isRead: false,
  });
}

/** Gives back the items a checkout held (a checkout that ended unpaid, or an order that was cancelled). */
function releaseHolds(payment: Payment) {
  for (const hold of payment.holds ?? []) {
    if (hold.released) continue;
    const product = productByID(hold.productID);
    if (product) product.reservedStock = Math.max(0, product.reservedStock - hold.quantity);
    hold.released = true;
  }
}

/** A full refund request of a payment (REQUESTED until the payment provider confirms it). */
function requestRefund(o: Order, payment: Payment, by: string): Refund {
  const refund: Refund = {
    refundID: nextID("refund"),
    paymentID: payment.paymentID,
    orderID: o.orderID,
    amount: payment.amount,
    refundStatus: "REQUESTED",
    createdTime: now(),
    completedTime: null,
    requestedBy: by,
    lastCheckTime: null,
    lastProviderAnswer: null,
    providerAnswer: "PENDING",
    replacedByRefundID: null,
  };
  db.refunds.push(refund);
  orderEvent(o, `Refund ${refund.refundID} requested (${formatMoney(payment.amount)}).`, by === "system" ? null : by);
  return refund;
}

/**
 * The work of the backend's scheduled jobs, done before each read: a checkout whose 30-minute window ended
 * unpaid is closed (the provider confirms it) and its items are released; an order still unpaid at its
 * deadline is cancelled (ClientOrderExpiryJob). Returns true when it changed something.
 */
function sweep(): boolean {
  const time = now();
  let changed = false;
  for (const payment of db.payments) {
    if (payment.paymentStatus !== "PENDING" || !payment.checkoutExpiresTime || payment.checkoutExpiresTime > time) continue;
    const o = db.orders.find((x) => x.orderID === payment.orderID);
    if (!o || o.orderStatus !== "AWAITING_PAYMENT") continue;
    payment.paymentStatus = "FAILED";
    payment.endedTime = payment.checkoutExpiresTime;
    releaseHolds(payment);
    orderEvent(o, "Checkout ended unpaid. The held items were released.", null, payment.checkoutExpiresTime);
    changed = true;
  }
  for (const o of db.orders) {
    if (o.orderStatus !== "AWAITING_PAYMENT" || !o.paymentDeadline || o.paymentDeadline > time) continue;
    expireOrder(o);
    changed = true;
  }
  if (changed) window.setTimeout(commit, 0);
  return changed;
}

export function expireOrder(o: Order) {
  o.orderStatus = "CANCELLED";
  for (const payment of paymentsOf(o).filter((p) => p.paymentStatus === "PENDING")) {
    payment.paymentStatus = "FAILED";
    payment.endedTime = o.paymentDeadline ?? now();
    releaseHolds(payment);
  }
  orderEvent(o, "Payment deadline passed. Order cancelled.", null, Math.min(now(), o.paymentDeadline ?? now()));
}

// ----- derived states ---------------------------------------------------------------------------------

const clientStepOf = (o: Order): ClientStep => (o.orderStatus === "AWAITING_PAYMENT" && (o.paymentDeadline ?? 0) > now() ? "PAY" : null);

function refundNote(o: Order): string | null {
  const refunds = refundsOf(o).sort((a, b) => a.createdTime - b.createdTime);
  const last = refunds.at(-1);
  if (!last) return null;
  switch (last.refundStatus) {
    case "REFUNDED":
      return `Refunded ${formatMoney(last.amount)}`;
    case "FAILED":
      return "Refund failed, the shop retries it";
    case "PENDING":
      return "Refund pending";
    default:
      return "Refund requested";
  }
}

function stepNoteOf(o: Order): string | null {
  if (o.orderStatus !== "CANCELLED") return null;
  return refundNote(o) ?? (db.events.some((e) => e.orderID === o.orderID && e.text === "Payment deadline passed. Order cancelled.") ? "Payment deadline passed" : null);
}

function canCancelOf(o: Order): boolean {
  if (o.orderStatus === "AWAITING_PAYMENT") return true;
  if (o.orderStatus !== "READY_FOR_PICKING") return false;
  const task = taskOf(o);
  return !task || task.startedTime === null;
}

function paymentAttemptsOf(o: Order): PaymentAttemptRow[] {
  return paymentsOf(o).map((p) => ({
    status: p.paymentStatus === "FAILED" ? "ENDED_UNPAID" : p.paymentStatus,
    createdAt: p.createdTime,
    acceptedAt: p.paymentStatus === "ACCEPTED" ? p.endedTime : null,
    refunds: db.refunds
      .filter((r) => r.paymentID === p.paymentID)
      .sort((a, b) => a.createdTime - b.createdTime)
      .map((r) => ({
        status: r.refundStatus === "REFUNDED" ? "COMPLETED" : r.refundStatus,
        amountHkd: r.amount,
        requestedAt: r.createdTime,
        completedAt: r.refundStatus === "REFUNDED" ? r.completedTime : null,
      })),
  }));
}

function summaryOf(o: Order): OrderSummary {
  const items = itemsOf(o);
  return {
    orderReference: o.orderReference,
    createdAt: o.createdTime,
    orderStatus: o.orderStatus,
    totalAmountHkd: o.totalAmount,
    paymentDeadline: o.orderStatus === "AWAITING_PAYMENT" ? o.paymentDeadline : null,
    itemSummary: { productCount: items.length, totalQuantity: items.reduce((sum, i) => sum + i.quantity, 0) },
    clientStep: clientStepOf(o),
    stepNote: stepNoteOf(o),
  };
}

// ----- account and saved delivery details ----------------------------------------------------------------

/** GET /api/client/account */
export function readClientAccount(): Promise<ActionResult<ClientAccount>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const profile = db.clientProfiles.find((p) => p.userID === g.user.userID);
    return ok("", {
      userId: String(g.user.userID),
      username: g.user.username,
      createdAt: g.user.createdTime,
      deliveryDefaults: {
        recipientName: profile?.recipientName ?? null,
        contactPhone: profile?.contactPhone ?? null,
        deliveryAddress: profile?.deliveryAddress ?? null,
      },
    });
  });
}

/** PUT /api/client/account/delivery-defaults (all three fields; null clears one) */
export function saveDeliveryDefaults(input: DeliveryDefaults): Promise<ActionResult<DeliveryDefaults>> {
  return request(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const fields: DeliveryField[] = ["recipientName", "contactPhone", "deliveryAddress"];
    for (const field of fields) {
      const problem = deliveryFieldProblem(field, input[field] ?? "", false);
      if (problem) return fail(problem, { field, status: 400, code: "CLIENT_DELIVERY_DEFAULTS_INVALID" });
    }
    let profile = db.clientProfiles.find((p) => p.userID === g.user.userID);
    if (!profile) {
      profile = { userID: g.user.userID, recipientName: null, contactPhone: null, deliveryAddress: null };
      db.clientProfiles.push(profile);
    }
    const value = (field: DeliveryField) => {
      const text = cleanText(field, input[field] ?? "");
      return text ? text : null;
    };
    profile.recipientName = value("recipientName");
    profile.contactPhone = value("contactPhone");
    profile.deliveryAddress = value("deliveryAddress");
    const saved = { recipientName: profile.recipientName, contactPhone: profile.contactPhone, deliveryAddress: profile.deliveryAddress };
    const cleared = !saved.recipientName && !saved.contactPhone && !saved.deliveryAddress;
    return ok(cleared ? "Your saved delivery details are cleared." : "Your delivery details are saved. New orders fill them in.", saved);
  }, 420);
}

// ----- products -------------------------------------------------------------------------------------------

/** GET /api/client/products?name= (listed products only, available stock never below 0) */
export function readClientProducts(name: string): Promise<ActionResult<ClientProduct[]>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const needle = name.trim().toLowerCase();
    const rows = db.products
      .filter((p) => p.listingStatus === "ACTIVE" && (!needle || p.name.toLowerCase().includes(needle)))
      .sort((a, b) => a.productID - b.productID)
      .map((p) => ({ productId: String(p.productID), sku: p.SKU, name: p.name, currentPriceHkd: p.currentPrice, availableStock: availableOf(p) }));
    return ok("", rows);
  }, 180);
}

// ----- create an order -------------------------------------------------------------------------------------

function fingerprintOf(payload: CreateOrderPayload): string {
  const items = [...payload.items].sort((a, b) => Number(a.productId) - Number(b.productId));
  return JSON.stringify({
    v: 1,
    items,
    r: cleanText("recipientName", payload.recipientName),
    p: cleanText("contactPhone", payload.contactPhone),
    a: cleanText("deliveryAddress", payload.deliveryAddress),
  });
}

/** POST /api/client/orders with the header Idempotency-Key (201 with the reference and 24-hour deadline) */
export function createClientOrder(payload: CreateOrderPayload, key: string): Promise<ActionResult<CreatedOrder>> {
  const g = guard();
  if ("refusal" in g) return respond(g.refusal, 200);
  const user = g.user;
  const answerOf = (o: Order): CreatedOrder => ({ orderReference: o.orderReference, orderStatus: "AWAITING_PAYMENT", totalAmount: o.totalAmount, paymentDeadline: o.paymentDeadline! });

  const work = (): ActionResult<CreatedOrder> => {
    if (!/^[A-Za-z0-9._~-]{1,128}$/.test(key)) return fail("The order could not be sent. Reload the page and try again.", { status: 400, code: "CLIENT_ORDER_IDEMPOTENCY_KEY_INVALID" });
    if (!payload.items.length) return fail("Add at least one product to the order.", { status: 400, code: "CLIENT_ORDER_INVALID", field: "items" });
    const seen = new Set<string>();
    for (const item of payload.items) {
      if (!/^[1-9]\d*$/.test(item.productId) || !Number.isSafeInteger(item.quantity) || item.quantity < 1) return fail("Use whole numbers from 1 for every quantity.", { status: 400, code: "CLIENT_ORDER_INVALID", field: "items" });
      if (seen.has(item.productId)) return fail("Each product can be in the order once.", { status: 400, code: "CLIENT_ORDER_DUPLICATE_PRODUCT", field: "items" });
      seen.add(item.productId);
    }
    for (const field of ["recipientName", "contactPhone", "deliveryAddress"] as DeliveryField[]) {
      const problem = deliveryFieldProblem(field, payload[field], true);
      if (problem) return fail(`${FIELD_LABEL[field]}: ${problem}`, { status: 400, code: "CLIENT_ORDER_INVALID", field });
    }
    const fingerprint = fingerprintOf(payload);
    const prior = db.orderIdempotency.find((row) => row.clientUserID === user.userID && row.key === key);
    if (prior) {
      if (prior.fingerprint !== fingerprint) return fail("This submission key was already used for different order details.", { status: 409, code: "CLIENT_ORDER_IDEMPOTENCY_KEY_CONFLICT" });
      const placed = db.orders.find((o) => o.orderID === prior.orderID)!;
      return ok(`Order ${placed.orderReference} is placed.`, answerOf(placed));
    }
    let total = 0;
    const lines: Array<{ product: Product; quantity: number }> = [];
    for (const item of payload.items) {
      const product = productByID(Number(item.productId));
      if (!product) return fail("One or more chosen products no longer exist.", { status: 404, code: "CLIENT_ORDER_PRODUCT_NOT_FOUND" });
      if (product.listingStatus !== "ACTIVE") return fail("One or more chosen products are no longer sold.", { status: 409, code: "CLIENT_ORDER_PRODUCT_INACTIVE" });
      if (item.quantity > availableOf(product)) return fail("There is not enough stock for one or more chosen products.", { status: 409, code: "CLIENT_ORDER_STOCK_UNAVAILABLE" });
      total += product.currentPrice * item.quantity;
      lines.push({ product, quantity: item.quantity });
    }
    total = Math.round(total * 100) / 100;
    if (total > MAX_ORDER_TOTAL) return fail("The order total is above the amount the shop can take in one order.", { status: 409, code: "CLIENT_ORDER_TOTAL_TOO_LARGE" });

    const id = nextID("order");
    const created = now();
    const order: Order = {
      orderID: id,
      orderReference: `ORD-${10000 + id}`,
      clientUserID: user.userID,
      orderStatus: "AWAITING_PAYMENT",
      createdTime: created,
      paymentDeadline: created + PAYMENT_WINDOW,
      totalAmount: total,
      deliveryDetailsVersionCount: 1,
      isTest: false,
    };
    db.orders.push(order);
    for (const line of lines) {
      db.orderItems.push({ orderItemID: nextID("orderItem"), orderID: id, productID: line.product.productID, quantity: line.quantity, pickedQuantity: 0, unitPrice: line.product.currentPrice });
    }
    db.deliveryDetails.push({
      orderID: id,
      version: 1,
      recipientName: cleanText("recipientName", payload.recipientName),
      phone: cleanText("contactPhone", payload.contactPhone),
      address: cleanText("deliveryAddress", payload.deliveryAddress),
      createdTime: created,
    });
    orderEvent(order, `Order created by client ${user.username}.`);
    orderEvent(order, "Delivery details version 1 saved.");
    db.orderIdempotency.push({ clientUserID: user.userID, key, fingerprint, orderID: id });
    return ok(`Order ${order.orderReference} is placed.`, answerOf(order));
  };

  // Test tool "Lose the answer of the next order": the order is saved, but the answer never arrives.
  if (db.switches.loseNextOrderAnswer) {
    db.switches.loseNextOrderAnswer = false;
    const result = work();
    commit();
    if (!result.ok) return respond(result, 700);
    return respond(fail<CreatedOrder>("The answer did not arrive.", { status: 0, code: "CLIENT_ORDER_RESPONSE_TIMEOUT" }), 2200);
  }
  return request(work, 700);
}

// ----- orders ---------------------------------------------------------------------------------------------

function ownOrders(user: User): Order[] {
  return db.orders.filter((o) => o.clientUserID === user.userID).sort((a, b) => b.createdTime - a.createdTime || b.orderID - a.orderID);
}

/** GET /api/client/orders?limit=20&cursor= (newest first; pass nextCursor unchanged for the next page) */
export function readClientOrders(cursor: string | null = null, limit = 20): Promise<ActionResult<OrdersPage>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    if (limit < 1 || limit > 50) return fail("Choose a limit between 1 and 50.", { status: 400, code: "CLIENT_ORDER_PAGE_SIZE_INVALID" });
    sweep();
    const all = ownOrders(g.user);
    let start = 0;
    if (cursor !== null) {
      const index = all.findIndex((o) => o.orderReference === cursor);
      if (index < 0) return fail("This page of orders is unavailable. Refresh to load your orders again.", { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
      start = index + 1;
    }
    const page = all.slice(start, start + limit);
    const more = all.length > start + limit;
    return ok("", { orders: page.map(summaryOf), nextCursor: more ? page.at(-1)!.orderReference : null });
  });
}

/** Every order of the client: the pages of GET /api/client/orders?limit=50 one after the other. */
export async function readAllClientOrders(): Promise<ActionResult<OrderSummary[]>> {
  const rows: OrderSummary[] = [];
  let cursor: string | null = null;
  for (let guardCount = 0; guardCount < 200; guardCount += 1) {
    const page: ActionResult<OrdersPage> = await readClientOrders(cursor, 50);
    if (!page.ok || !page.data) return fail(page.message, { status: page.status, code: page.code });
    rows.push(...page.data.orders);
    cursor = page.data.nextCursor;
    if (cursor === null) return ok("", rows);
  }
  return fail("Your orders could not be loaded. Refresh to try again.", { status: 0 });
}

/** GET /api/client/orders/{orderReference} */
export function readClientOrder(reference: string): Promise<ActionResult<OrderDetails>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    sweep();
    const o = orderByReference(reference, g.user);
    if (!o) return fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
    const detail = newestDetails(o);
    return ok("", {
      orderReference: o.orderReference,
      createdAt: o.createdTime,
      orderStatus: o.orderStatus,
      paymentDeadline: o.orderStatus === "AWAITING_PAYMENT" ? o.paymentDeadline : null,
      totalAmountHkd: o.totalAmount,
      items: itemsOf(o).map((i) => {
        const product = productByID(i.productID);
        return { sku: product?.SKU ?? null, name: product?.name ?? null, labelSource: product ? "CURRENT_CATALOGUE" : "UNAVAILABLE", quantity: i.quantity, unitPriceHkd: i.unitPrice };
      }),
      deliveryDetails: detail ? { version: detail.version, recipientName: detail.recipientName, phone: detail.phone, address: detail.address } : null,
      paymentAttempts: paymentAttemptsOf(o),
      canCancel: canCancelOf(o),
    });
  });
}

function trackingOf(o: Order): OrderTracking {
  const events: TrackingEvent[] = [];
  const add = (type: string, occurredAt: number | null | undefined, attemptNumber: number | null = null, cycleNumber: number | null = null) => {
    if (occurredAt) events.push({ type, occurredAt, attemptNumber, cycleNumber });
  };
  const task = taskOf(o);
  add("ORDER_PLACED", o.createdTime);
  add("PICKING_STARTED", task?.startedTime);
  add("PACKING_CONFIRMED", task?.packedTime);
  add("PICKING_FAILED", task?.failure?.failedTime);
  if (packageOf(db, o)) add("PACKAGE_CREATED", task?.packedTime);
  const pickups: number[] = [];
  for (const e of db.events.filter((x) => x.orderID === o.orderID)) {
    if (e.text === "Package event: Picked up.") {
      pickups.push(e.time);
      add("PACKAGE_PICKED_UP", e.time, null, pickups.length);
    }
    if (e.text === "Package event: Return requested.") add("PACKAGE_RETURN_STARTED", e.time);
    if (e.text === "Package event: Return received.") add("PACKAGE_RETURNED_TO_WAREHOUSE", e.time);
  }
  const deliveryAttempts = attemptsOf(o).map((a, index) => {
    const attemptNumber = index + 1;
    const cycleNumber = pickups.filter((time) => time <= a.startedTime).length || null;
    const outcome = a.outcome === null ? "IN_PROGRESS" : a.outcome === "STOPPED" ? "UNKNOWN" : a.outcome;
    add("DELIVERY_ATTEMPT_STARTED", a.startedTime, attemptNumber, cycleNumber);
    add(outcome === "DELIVERED" ? "DELIVERY_COMPLETED" : outcome === "FAILED" ? "DELIVERY_FAILED" : "DELIVERY_ATTEMPT_ENDED", a.endedTime, attemptNumber, cycleNumber);
    return {
      attemptNumber,
      cycleNumber,
      deliveryAddressVersion: db.deliveryDetails.filter((d) => d.orderID === o.orderID && d.createdTime <= a.startedTime).reduce((max, d) => Math.max(max, d.version), 1),
      startedAt: a.startedTime,
      endedAt: a.endedTime,
      outcome,
      failureReason: outcome === "FAILED" ? failureMessage(failureCode(a.reason)) : null,
    };
  });
  events.sort((a, b) => a.occurredAt - b.occurredAt);
  return {
    orderReference: o.orderReference,
    orderStatus: o.orderStatus,
    statusLabel: o.orderStatus,
    currentStatusSince: null,
    historyComplete: false,
    progression: events,
    deliveryAttempts,
    paymentAttempts: paymentAttemptsOf(o),
    canChangeDeliveryDetails: detailsCanChange(o.orderStatus),
  };
}

/** Reads the tracking answer of one of the client's own orders. */
function readTracking<T>(reference: string, answer: (tracking: OrderTracking) => T): Promise<ActionResult<T>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const o = orderByReference(reference, g.user);
    return o ? ok("", answer(trackingOf(o))) : fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
  });
}

/** C3. GET /api/client/orders/{orderReference}/tracking */
export const readClientOrderTracking = (reference: string) => readTracking(reference, (tracking) => tracking);

/** Where an order stands after a failed delivery. It needs no endpoint: the tracking answer holds everything. */
export const readAfterFailure = (reference: string) => readTracking(reference, afterFailureOf);

/** POST /api/client/orders/{orderReference}/cancel (allowed while unpaid, or paid before picking starts) */
export function cancelClientOrder(reference: string): Promise<ActionResult<{ orderReference: string; orderStatus: "CANCELLED" }>> {
  return request(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const o = orderByReference(reference, g.user);
    if (!o) return fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
    if (o.orderStatus === "CANCELLED") return ok(`Order ${o.orderReference} is cancelled.`, { orderReference: o.orderReference, orderStatus: "CANCELLED" });
    if (!canCancelOf(o)) return fail("This order can no longer be cancelled here, because the warehouse has started picking it. Refresh to see where it is.", { status: 409, code: "CLIENT_ORDER_CANCELLATION_NOT_ALLOWED" });
    const wasPaid = o.orderStatus === "READY_FOR_PICKING";
    const openCheckout = paymentsOf(o).find((p) => p.paymentStatus === "PENDING");
    o.orderStatus = "CANCELLED";
    orderEvent(o, `Order cancelled by client ${g.user.username} within the cancellation window.`);
    if (openCheckout) {
      openCheckout.paymentStatus = "FAILED";
      openCheckout.endedTime = now();
      releaseHolds(openCheckout);
    }
    let message = `Order ${o.orderReference} is cancelled.`;
    if (wasPaid) {
      for (const item of itemsOf(o)) {
        const product = productByID(item.productID);
        if (product) product.reservedStock = Math.max(0, product.reservedStock - item.quantity);
      }
      // Every payment that counts is refunded. One that an Admin recorded just ends, because no money moved.
      for (const paid of paymentsOf(o).filter((p) => p.paymentStatus === "ACCEPTED" && !db.refunds.some((r) => r.paymentID === p.paymentID))) {
        if (paid.recordedBy) paid.paymentStatus = "FAILED";
        else requestRefund(o, paid, "system");
      }
      message += " What you paid is refunded in full.";
    } else if (openCheckout) {
      message += " If a payment still arrives, it is refunded in full.";
    }
    return ok(message, { orderReference: o.orderReference, orderStatus: "CANCELLED" });
  }, 520);
}

// ----- checkout --------------------------------------------------------------------------------------------

/**
 * C2. POST /api/client/orders/{orderReference}/checkout: rechecks the stock and holds the items for one checkout
 * of at most 30 minutes (never past the payment deadline). A repeat within the window returns the same
 * checkout. The stand-in always has the test payment provider.
 */
export function startCheckout(reference: string): Promise<ActionResult<Checkout>> {
  return request(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    sweep();
    const o = orderByReference(reference, g.user);
    if (!o) return fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
    if (o.orderStatus !== "AWAITING_PAYMENT" || !o.paymentDeadline || o.paymentDeadline <= now()) {
      return fail(o.orderStatus === "CANCELLED" ? "This order is cancelled, so it cannot be paid." : "This order is already paid or can no longer be paid.", { status: 409, code: "CLIENT_ORDER_CHECKOUT_NOT_AVAILABLE" });
    }
    const answer = (p: Payment): Checkout => ({
      checkoutId: String(p.paymentID),
      orderReference: o.orderReference,
      amountHkd: p.amount,
      checkoutExpiresAt: p.checkoutExpiresTime!,
      providerCheckoutAvailable: true,
      checkoutProvider: "TEST",
    });
    const open = paymentsOf(o).find((p) => p.paymentStatus === "PENDING" && (p.checkoutExpiresTime ?? 0) > now());
    if (open) return ok("Your payment page is still open.", answer(open));
    for (const item of itemsOf(o)) {
      const product = productByID(item.productID);
      if (!product || product.listingStatus !== "ACTIVE" || item.quantity > availableOf(product)) {
        return fail("Some items of this order are no longer in stock, so it cannot be paid. Cancel it and place a new order.", { status: 409, code: "CLIENT_ORDER_STOCK_UNAVAILABLE" });
      }
    }
    const started = now();
    const payment: Payment = {
      paymentID: nextID("payment"),
      orderID: o.orderID,
      amount: o.totalAmount,
      paymentStatus: "PENDING",
      createdTime: started,
      endedTime: null,
      checkoutExpiresTime: Math.min(started + CHECKOUT_WINDOW, o.paymentDeadline),
      holds: itemsOf(o).map((i) => ({ productID: i.productID, quantity: i.quantity, released: false })),
      testPayment: { declinedCount: 0, answeredTime: null },
    };
    for (const hold of payment.holds!) {
      const product = productByID(hold.productID)!;
      product.reservedStock += hold.quantity;
    }
    db.payments.push(payment);
    orderEvent(o, `Checkout started (${formatMoney(o.totalAmount)}).`);
    return ok(`Your items are held until ${formatClock(payment.checkoutExpiresTime!)}.`, answer(payment));
  }, 520);
}

/**
 * C1. POST /api/client/test-payments/{checkoutId}: the test payment provider's answer for one checkout. A declined card
 * keeps the hold. A payment that arrives after the order changed is refunded in full. A repeated PAY answers the same.
 */
export async function answerTestPayment(checkoutId: string, outcome: "PAY" | "DECLINE"): Promise<ActionResult<TestPaymentAnswer>> {
  await respond(null, 700);
  return request<TestPaymentAnswer>(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    if (outcome === "PAY") {
      db.switches.beforeNextPayment?.();
      db.switches.beforeNextPayment = null;
    }
    const payment = db.payments.find((p) => String(p.paymentID) === checkoutId);
    const o = db.orders.find((x) => x.orderID === payment?.orderID && x.clientUserID === g.user.userID);
    if (!payment || !o) return fail("This payment page could not be found.", { status: 404, code: "CLIENT_TEST_PAYMENT_NOT_FOUND" });
    const test = (payment.testPayment ??= { declinedCount: 0, answeredTime: null });
    const answer = () => ok("", { orderReference: o.orderReference, accepted: payment.paymentStatus === "ACCEPTED" });
    if (outcome === "PAY" && test.answeredTime) return answer();
    if (test.answeredTime || (payment.checkoutExpiresTime ?? 0) <= now()) {
      sweep();
      return fail("This payment page is closed. Start the payment again.", { status: 409, code: "CLIENT_TEST_PAYMENT_CLOSED" });
    }
    if (outcome === "DECLINE") {
      test.declinedCount += 1;
      return fail("The test card was declined. Your items stay held. Try another card.", { status: 402, code: "CLIENT_TEST_PAYMENT_DECLINED" });
    }
    const counts = payment.paymentStatus === "PENDING" && o.orderStatus === "AWAITING_PAYMENT" && (o.paymentDeadline ?? 0) > now();
    test.answeredTime = now();
    payment.endedTime = now();
    payment.paymentStatus = counts ? "ACCEPTED" : "REFUND_REQUIRED";
    if (counts) {
      for (const hold of payment.holds ?? []) hold.released = true; // the hold now belongs to the paid order
      o.orderStatus = "READY_FOR_PICKING";
      orderEvent(o, "Payment accepted.");
      addNotice(o, "PAYMENT_CONFIRMED");
    } else {
      releaseHolds(payment);
      requestRefund(o, payment, "system");
    }
    return answer();
  }, 0);
}

// ----- notifications ------------------------------------------------------------------------------------

function ownNotices(user: User) {
  return db.notifications.filter((n) => n.clientUserID === user.userID).sort((a, b) => b.createdTime - a.createdTime || b.notificationID - a.notificationID);
}

const referenceOf = (orderID: number | null) => (orderID === null ? null : (db.orders.find((o) => o.orderID === orderID)?.orderReference ?? null));

/** GET /api/client/notifications?limit=20&cursor= (newest first) */
export function readClientNotifications(cursor: string | null = null, limit = 20): Promise<ActionResult<NoticesPage>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    if (limit < 1 || limit > 50) return fail("Choose a limit between 1 and 50.", { status: 400, code: "CLIENT_NOTIFICATION_PAGE_SIZE_INVALID" });
    const all = ownNotices(g.user);
    let start = 0;
    if (cursor !== null) {
      const index = all.findIndex((n) => String(n.notificationID) === cursor);
      if (index < 0) return fail("This page of notifications is unavailable. Refresh to load them again.", { status: 404, code: "CLIENT_NOTIFICATION_NOT_FOUND" });
      start = index + 1;
    }
    const page = all.slice(start, start + limit);
    return ok("", {
      notifications: page.map((n) => ({ notificationId: String(n.notificationID), type: n.type, message: n.message, orderReference: referenceOf(n.orderID), createdAt: n.createdTime, isRead: n.isRead })),
      nextCursor: all.length > start + limit ? String(page.at(-1)!.notificationID) : null,
    });
  });
}

/** GET /api/client/notifications/unread-count */
export function readClientUnreadCount(): Promise<ActionResult<number>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    return ok("", ownNotices(g.user).filter((n) => !n.isRead).length);
  }, 80);
}

/** POST /api/client/notifications/{notificationId}/read */
export function markClientNotificationRead(id: string): Promise<ActionResult> {
  return request(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const notice = ownNotices(g.user).find((n) => String(n.notificationID) === id);
    if (!notice) return fail("This notification is unavailable.", { status: 404, code: "CLIENT_NOTIFICATION_NOT_FOUND" });
    notice.isRead = true;
    return ok("The notification is marked as read.");
  }, 220);
}

/** POST /api/client/notifications/read-all ({ markedRead }) */
export function markAllClientNotificationsRead(): Promise<ActionResult<number>> {
  return request(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const unread = ownNotices(g.user).filter((n) => !n.isRead);
    unread.forEach((n) => (n.isRead = true));
    return ok(unread.length === 1 ? "1 notification is marked as read." : `${unread.length} notifications are marked as read.`, unread.length);
  }, 320);
}

// ----- the delivery details of one order -------------------------------------------------------------------

/**
 * C5. POST /api/client/orders/{orderReference}/delivery-details: the next delivery of this order uses these details. The saved
 * delivery details stay as they are. A repeat with the same values saves nothing.
 */
export function changeOrderDeliveryDetails(reference: string, input: DeliveryDetailsInput): Promise<ActionResult<OrderDeliveryDetails>> {
  return request(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const o = orderByReference(reference, g.user);
    if (!o) return fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
    if (!detailsCanChange(o.orderStatus)) return fail("The delivery details of this order can no longer be changed.", { status: 409, code: "CLIENT_ORDER_DETAILS_LOCKED" });
    for (const field of ["recipientName", "contactPhone", "deliveryAddress"] as DeliveryField[]) {
      const problem = deliveryFieldProblem(field, input[field], true);
      if (problem) return fail(problem, { field, status: 400, code: "CLIENT_ORDER_INVALID" });
    }
    const saved = { recipientName: cleanText("recipientName", input.recipientName), phone: cleanText("contactPhone", input.contactPhone), address: cleanText("deliveryAddress", input.deliveryAddress) };
    const old = newestDetails(o);
    if (old && old.recipientName === saved.recipientName && old.phone === saved.phone && old.address === saved.address) return ok("", { version: old.version, ...saved });
    const version = (old?.version ?? 0) + 1;
    db.deliveryDetails.push({ orderID: o.orderID, version, ...saved, createdTime: now() });
    o.deliveryDetailsVersionCount = version;
    orderEvent(o, `Delivery details version ${version} saved.`);
    return ok("", { version, ...saved });
  }, 420);
}
