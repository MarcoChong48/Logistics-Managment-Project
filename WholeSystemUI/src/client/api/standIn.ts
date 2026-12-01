// The stand-in Client API. Each function is one Spring Boot endpoint of the Client (method and path in its
// comment), answers with the same fields, and follows the same rules (CLIENT_README.md and the Java in
// com/lms/backend/client/). The Client API chooses these fixtures for the stand-in build.

import { commit, db, nextID, respond } from "../../sample/store";
import type { ClientInstruction, NotificationType, Order, Payment, Product, Refund, User } from "../../sample/types";
import { CHECKOUT_WINDOW, failureCode, failureMessage, noticeMessage, PAYMENT_WINDOW } from "../../sample/clientWorld";
import { request } from "../../shared/auth";
import { restartSessionTimer } from "../../shared/session";
import { now } from "../../shared/lib/clock";
import { formatClock, formatMoney } from "../../shared/lib/format";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { cleanText, deliveryFieldProblem, FIELD_LABEL, MAX_ORDER_TOTAL, type DeliveryField } from "./rules";
import type {
  AfterFailure,
  Checkout,
  ClientAccount,
  ClientProduct,
  ClientStep,
  CreatedOrder,
  CreateOrderPayload,
  DeliveryDefaults,
  NoticesPage,
  OrderDetails,
  OrdersPage,
  OrderSummary,
  OrderTracking,
  PaymentAttemptRow,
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
const taskOf = (o: Order) => db.pickingTasks.find((t) => t.orderID === o.orderID && t.taskStatus !== "CANCELLED") ?? db.pickingTasks.find((t) => t.orderID === o.orderID) ?? null;
const packageOf = (o: Order) => db.packages.find((p) => p.orderID === o.orderID) ?? null;
const attemptsOf = (o: Order) => db.attempts.filter((a) => a.orderID === o.orderID).sort((a, b) => a.startedTime - b.startedTime);
const instructionsOf = (o: Order) => db.instructions.filter((i) => i.orderID === o.orderID).sort((a, b) => a.submittedTime - b.submittedTime);
const userName = (o: Order) => db.users.find((u) => u.userID === o.clientUserID)?.username ?? "unknown";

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
export function releaseHolds(payment: Payment) {
  for (const hold of payment.holds ?? []) {
    if (hold.released) continue;
    const product = productByID(hold.productID);
    if (product) product.reservedStock = Math.max(0, product.reservedStock - hold.quantity);
    hold.released = true;
  }
}

/** A full refund request of a payment (REQUESTED until the payment provider confirms it). */
export function requestRefund(o: Order, payment: Payment, by: string): Refund {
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
export function sweep(): boolean {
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

const latestFailure = (o: Order) => attemptsOf(o).filter((a) => a.outcome === "FAILED" && a.endedTime !== null).at(-1) ?? null;

/** Where an order stands after a failed delivery (the rules of PROJECT_DETAILS 4.5 and 10.1). */
function afterFailureOf(o: Order): AfterFailure | null {
  if (o.orderStatus !== "DELIVERY_FAILED" && o.orderStatus !== "READY_FOR_REDELIVERY") return null;
  const failed = latestFailure(o);
  if (!failed) return null;
  const pkg = packageOf(o);
  const packageBack = Boolean(pkg && pkg.location === "WAREHOUSE" && pkg.returnedTime !== null && pkg.returnedTime >= failed.endedTime!);
  const latest = instructionsOf(o).filter((i) => i.submittedTime >= failed.endedTime!).at(-1) ?? null;
  const pending = latest?.instructionStatus === "PENDING";
  const approved = latest?.instructionStatus === "APPROVED";
  const open = o.orderStatus === "DELIVERY_FAILED";
  const canRequest = open && packageBack && !pending;
  return {
    failedAt: failed.endedTime!,
    failureReason: failureMessage(failureCode(failed.reason)),
    attemptCount: attemptsOf(o).filter((a) => a.outcome === "FAILED").length,
    packageBack,
    returnedAt: packageBack ? pkg!.returnedTime : null,
    request: latest
      ? {
          type: latest.instructionType,
          status: latest.instructionStatus,
          submittedAt: latest.submittedTime,
          decidedAt: latest.decidedTime,
          recordedByAdmin: latest.source === "ADMIN_MANUAL",
          note: latest.instructionStatus === "REJECTED" ? latest.note : null,
        }
      : null,
    canChangeDetails: open && packageBack && !approved,
    canRequest,
    blockedReason: !open ? null : !packageBack ? "The package is not back at the warehouse yet." : pending ? "Your request waits for review. You can send another one after it is decided." : null,
  };
}

function clientStepOf(o: Order): ClientStep {
  if (o.orderStatus === "AWAITING_PAYMENT" && (o.paymentDeadline ?? 0) > now()) return "PAY";
  const after = afterFailureOf(o);
  return after?.canRequest ? "CHOOSE" : null;
}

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
  const after = afterFailureOf(o);
  if (o.orderStatus === "DELIVERY_FAILED" && after) {
    if (!after.packageBack) return "Coming back to the warehouse";
    if (after.request?.status === "PENDING") return after.request.type === "REDELIVER" ? "Redelivery requested, waiting for review" : "Cancellation requested, waiting for review";
    if (after.request?.status === "REJECTED") return "Request rejected, choose again";
    return "Back at the warehouse, choose what happens";
  }
  if (o.orderStatus === "READY_FOR_REDELIVERY") return "Redelivery approved";
  if (o.orderStatus === "CANCELLED") {
    const refund = refundNote(o);
    if (refund) return refund;
    if (db.events.some((e) => e.orderID === o.orderID && e.text === "Payment deadline passed. Order cancelled.")) return "Payment deadline passed";
  }
  return null;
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
    const detail = db.deliveryDetails.filter((d) => d.orderID === o.orderID).sort((a, b) => b.version - a.version)[0] ?? null;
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

/** GET /api/client/orders/{orderReference}/tracking */
export function readClientOrderTracking(reference: string): Promise<ActionResult<OrderTracking>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const o = orderByReference(reference, g.user);
    if (!o) return fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
    const events: TrackingEvent[] = [];
    const add = (type: string, occurredAt: number | null | undefined, attemptNumber: number | null = null, cycleNumber: number | null = null) => {
      if (occurredAt) events.push({ type, occurredAt, attemptNumber, cycleNumber });
    };
    add("ORDER_PLACED", o.createdTime);
    const task = taskOf(o);
    add("PICKING_STARTED", task?.startedTime);
    add("PACKING_CONFIRMED", task?.packedTime);
    if (packageOf(o)) add("PACKAGE_CREATED", task?.packedTime);
    const custody = db.events.filter((e) => e.orderID === o.orderID && (e.text === "Package event: Picked up." || e.text === "Package event: Return received."));
    const pickups: number[] = [];
    let cycle = 0;
    for (const e of custody) {
      if (e.text === "Package event: Picked up.") {
        cycle += 1;
        pickups.push(e.time);
        add("PACKAGE_PICKED_UP", e.time, null, cycle);
      } else add("PACKAGE_RETURNED_TO_WAREHOUSE", e.time);
    }
    const cycleAt = (time: number) => {
      let found: number | null = null;
      pickups.forEach((t, index) => {
        if (t <= time) found = index + 1;
      });
      return found;
    };
    const attempts = attemptsOf(o).map((a, index) => {
      const number = index + 1;
      const attemptCycle = cycleAt(a.startedTime);
      const outcome = a.outcome === null ? "IN_PROGRESS" : a.outcome;
      add("DELIVERY_ATTEMPT_STARTED", a.startedTime, number, attemptCycle);
      add(outcome === "DELIVERED" ? "DELIVERY_COMPLETED" : outcome === "FAILED" ? "DELIVERY_FAILED" : "DELIVERY_ATTEMPT_ENDED", a.endedTime, number, attemptCycle);
      const version = db.deliveryDetails.filter((d) => d.orderID === o.orderID && d.createdTime <= a.startedTime).reduce((max, d) => Math.max(max, d.version), 1);
      return {
        attemptNumber: number,
        cycleNumber: attemptCycle,
        deliveryAddressVersion: version,
        startedAt: a.startedTime,
        endedAt: a.endedTime,
        outcome,
        failureReason: outcome === "FAILED" ? failureMessage(failureCode(a.reason)) : null,
      };
    });
    events.sort((a, b) => a.occurredAt - b.occurredAt);
    return ok("", {
      orderReference: o.orderReference,
      orderStatus: o.orderStatus,
      statusLabel: o.orderStatus,
      currentStatusSince: null,
      historyComplete: false,
      progression: events,
      deliveryAttempts: attempts,
      paymentAttempts: paymentAttemptsOf(o),
    });
  });
}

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
      const paid = paymentsOf(o).find((p) => p.paymentStatus === "ACCEPTED");
      for (const item of itemsOf(o)) {
        const product = productByID(item.productID);
        if (product) product.reservedStock = Math.max(0, product.reservedStock - item.quantity);
      }
      if (paid) {
        requestRefund(o, paid, "system");
        message = `Order ${o.orderReference} is cancelled. A full refund of ${formatMoney(paid.amount)} is requested.`;
      }
    } else if (openCheckout) {
      message = `Order ${o.orderReference} is cancelled. If a payment still arrives, it is refunded in full.`;
    }
    return ok(message, { orderReference: o.orderReference, orderStatus: "CANCELLED" });
  }, 520);
}

// ----- checkout --------------------------------------------------------------------------------------------

/**
 * POST /api/client/orders/{orderReference}/checkout: rechecks the stock and holds the items for one checkout
 * of at most 30 minutes (never past the payment deadline). A repeat within the window returns the same
 * checkout. The stand-in has no payment provider: its "payment page" is the test payment window.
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
      checkoutUrl: `stand-in:test-payment-page/${p.paymentID}`,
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

// ----- the stand-in payment provider (test mode only; on the live backend the provider's page does this) -------

/**
 * The answer of the stand-in payment provider for one checkout: "PAY" with a test card that works, or
 * "DECLINE" with a declined test card (the hold stays, so the client can try another card). A payment is
 * accepted only after the provider's answer is checked, as the backend's webhook does.
 */
export function answerTestPayment(checkoutId: string, outcome: "PAY" | "DECLINE"): Promise<ActionResult<{ orderReference: string; accepted: boolean }>> {
  const payment = db.payments.find((p) => String(p.paymentID) === checkoutId);
  const o = payment ? db.orders.find((x) => x.orderID === payment.orderID) : undefined;
  if (!payment || !o) return respond(fail("This payment page is closed.", { status: 404 }), 300);
  if (payment.paymentStatus !== "PENDING") return respond(fail("This payment page is closed. Start the payment again.", { status: 409 }), 300);
  if ((payment.checkoutExpiresTime ?? 0) <= now()) {
    sweep();
    return respond(fail(`This payment page closed at ${formatClock(payment.checkoutExpiresTime ?? now())}. Start the payment again.`, { status: 409 }), 300);
  }
  if (outcome === "DECLINE") {
    return respond(fail(`The test card was declined. Your items stay held until ${formatClock(payment.checkoutExpiresTime!)}. Try another card.`, { status: 402, code: "CARD_DECLINED" }), 700);
  }
  return request<{ orderReference: string; accepted: boolean }>(() => {
    payment.endedTime = now();
    if (o.orderStatus === "AWAITING_PAYMENT" && (o.paymentDeadline ?? 0) > now()) {
      payment.paymentStatus = "ACCEPTED";
      for (const hold of payment.holds ?? []) hold.released = true; // the hold now belongs to the paid order
      o.orderStatus = "READY_FOR_PICKING";
      orderEvent(o, "Payment accepted.");
      addNotice(o, "PAYMENT_CONFIRMED");
      return ok(`Payment accepted. Order ${o.orderReference} is ready for picking.`, { orderReference: o.orderReference, accepted: true });
    }
    // The order was cancelled or ran out of time first: the charge is refunded in full, once.
    payment.paymentStatus = "REFUND_REQUIRED";
    releaseHolds(payment);
    requestRefund(o, payment, "system");
    return ok(`Order ${o.orderReference} was already closed, so the payment is refunded in full.`, { orderReference: o.orderReference, accepted: false });
  }, 1200);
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

// ----- after a failed delivery (GAP: no Client endpoint yet; the stand-in follows PROJECT_DETAILS 4.5) ----------

/** GAP. The state of an order after a failed delivery: where the package is and what the client can do. */
export function readAfterFailure(reference: string): Promise<ActionResult<AfterFailure | null>> {
  return read(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const o = orderByReference(reference, g.user);
    if (!o) return fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
    return ok("", afterFailureOf(o));
  });
}

/** GAP. Saves a new version of this order's delivery details (the saved delivery details stay as they are). */
export function changeOrderDeliveryDetails(reference: string, input: { recipientName: string; contactPhone: string; deliveryAddress: string }): Promise<ActionResult> {
  return request(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const o = orderByReference(reference, g.user);
    if (!o) return fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
    if (!afterFailureOf(o)?.canChangeDetails) return fail("The delivery details of this order can no longer be changed.", { status: 409, code: "CLIENT_ORDER_DETAILS_LOCKED" });
    for (const field of ["recipientName", "contactPhone", "deliveryAddress"] as DeliveryField[]) {
      const problem = deliveryFieldProblem(field, input[field], true);
      if (problem) return fail(problem, { field, status: 400, code: "CLIENT_ORDER_INVALID" });
    }
    const version = db.deliveryDetails.filter((d) => d.orderID === o.orderID).reduce((max, d) => Math.max(max, d.version), 0) + 1;
    db.deliveryDetails.push({
      orderID: o.orderID,
      version,
      recipientName: cleanText("recipientName", input.recipientName),
      phone: cleanText("contactPhone", input.contactPhone),
      address: cleanText("deliveryAddress", input.deliveryAddress),
      createdTime: now(),
    });
    o.deliveryDetailsVersionCount = version;
    orderEvent(o, `Delivery details version ${version} saved.`);
    return ok(`The delivery details of order ${o.orderReference} are saved. They apply to this order only.`);
  }, 420);
}

function sendRequest(reference: string, type: ClientInstruction["instructionType"]): Promise<ActionResult> {
  return request(() => {
    const g = guard();
    if ("refusal" in g) return g.refusal;
    const o = orderByReference(reference, g.user);
    if (!o) return fail(NOT_FOUND, { status: 404, code: "CLIENT_ORDER_NOT_FOUND" });
    const after = afterFailureOf(o);
    if (!after?.canRequest) return fail(after?.blockedReason ?? "This order has no failed delivery to decide.", { status: 409, code: "CLIENT_REQUEST_NOT_ALLOWED" });
    db.instructions.push({
      instructionID: nextID("instruction"),
      orderID: o.orderID,
      instructionType: type,
      instructionStatus: "PENDING",
      source: "TRACKING_PAGE",
      submittedTime: now(),
      recordedBy: null,
      identityCheckMethod: null,
      decidedBy: null,
      decidedTime: null,
      note: null,
    });
    orderEvent(o, `Client request: ${type === "REDELIVER" ? "Redeliver" : "Cancel"} (entered through Tracking page).`);
    return type === "REDELIVER"
      ? ok(`Redelivery of order ${o.orderReference} is requested. The shop reviews it next.`)
      : ok(`Cancellation of order ${o.orderReference} is requested. The order stays as it is until the shop approves it; then a full refund is requested.`);
  }, 520);
}

/** GAP. Records the client's request for redelivery (an Admin approves it, MASTER glossary "Client request"). */
export const requestRedelivery = (reference: string) => sendRequest(reference, "REDELIVER");

/** GAP. Records the client's request for cancellation after a failed delivery. */
export const requestCancellation = (reference: string) => sendRequest(reference, "CANCEL");

export { userName };
