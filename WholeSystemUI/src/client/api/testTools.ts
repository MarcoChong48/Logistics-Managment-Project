// The Client test tools of the stand-in (test mode only, page "Test tools"): they do what the Warehouse Worker, the Delivery Worker, an
// Admin or the payment provider would do to one of the signed-in client's orders, so every Client page state can be seen without their
// pages. They change the shared sample world with the same rules as the pages of those roles (src/sample/fulfilment.ts). On the live
// backend none of these exist for a Client session (migration file Part 6).

import { commit, db, nextID } from "../../sample/store";
import type { Order, OrderStatus } from "../../sample/types";
import { failureCode } from "../../sample/clientWorld";
import { cancelPicking, checkReturn, collectPackage, handBack, itemsOf, packageOf, packOrder, setOrderStatus } from "../../sample/fulfilment";
import { request } from "../../shared/auth";
import { now } from "../../shared/lib/clock";
import { TIME } from "../../shared/lib/format";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { ORDER_STATUSES, statusLook } from "../../shared/lib/status";
import { addNotice, availableOf, expireOrder, orderByReference, orderEvent } from "./client";

const PICKER = "wh_picker_02";
const DRIVER = "dl_driver_01";
const ADMIN = "admin_main";

/** Runs a tool on one of the orders of the client who is logged in. */
function tool(reference: string, work: (o: Order, time: number) => ActionResult): Promise<ActionResult> {
  return request(() => {
    const session = db.session;
    const user = session ? db.users.find((u) => u.userID === session.userID) : undefined;
    if (!user || session?.role !== "CLIENT") return fail("Log in as a client to use the test tools.", { status: 401 });
    if (!db.testModeIsEnabled) return fail("Test tools work only in test mode.", { status: 403 });
    const o = orderByReference(reference, user);
    return o ? work(o, now()) : fail("Choose one of your orders.", { field: "order" });
  }, 380);
}

type Options = Array<{ value: string; label: string }>;

const word = (status: string) => statusLook(status).label;
const done = (o: Order) => ok(`Order ${o.orderReference} is now ${word(o.orderStatus)}.`);

/** The orders of the signed-in client in these statuses, newest first. */
export function ordersIn(statuses: readonly string[], withStatus = false): Options {
  return db.orders
    .filter((o) => o.clientUserID === db.session?.userID && statuses.includes(o.orderStatus))
    .sort((a, b) => b.createdTime - a.createdTime)
    .map((o) => ({ value: o.orderReference, label: withStatus ? `${o.orderReference}, ${word(o.orderStatus)}` : o.orderReference }));
}

// ----- Warehouse and delivery ----------------------------------------------------------------------------

export const MOVABLE = ["READY_FOR_PICKING", "PICKING", "READY_FOR_PICKUP", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERY_FAILED", "AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY"];

/** Moves an order one step on, as the Warehouse Worker and the Delivery Worker would. */
export function moveOrderOn(reference: string): Promise<ActionResult> {
  return tool(reference, (o, time) => {
    const pkg = packageOf(db, o);
    const driver = pkg?.heldBy ?? pkg?.assignedTo ?? DRIVER;
    switch (o.orderStatus) {
      case "READY_FOR_PICKING": {
        const taskID = nextID("pickingTask");
        db.pickingTasks.push({ pickingTaskID: taskID, orderID: o.orderID, taskStatus: "IN_PROGRESS", startedTime: time, packedTime: null });
        db.pickingAssignments.push({ assignmentID: nextID("assignment"), pickingTaskID: taskID, workerUsername: PICKER, assignedTime: time, endedTime: null, assignedBy: null, reason: null });
        orderEvent(o, `Picking task assigned to ${PICKER}.`);
        orderEvent(o, "Picking started.");
        o.orderStatus = "PICKING";
        break;
      }
      case "PICKING": {
        if (db.shortageCases.some((c) => c.orderID === o.orderID && (c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK"))) {
          return fail(`Order ${o.orderReference} waits for missing stock. It moves on when the Admin decides.`);
        }
        const task = db.pickingTasks.find((t) => t.orderID === o.orderID && t.taskStatus === "IN_PROGRESS");
        if (task) {
          Object.assign(task, { taskStatus: "PACKED", packedTime: time });
          for (const a of db.pickingAssignments) if (a.pickingTaskID === task.pickingTaskID) a.endedTime ??= time;
        }
        itemsOf(db, o).forEach((i) => (i.pickedQuantity = i.quantity));
        orderEvent(o, "Packing confirmed.");
        packOrder(db, o, time);
        break;
      }
      case "READY_FOR_PICKUP":
      case "READY_FOR_REDELIVERY":
        collectPackage(db, pkg!, driver, time);
        break;
      case "SHIPPED":
        db.attempts.push({ attemptID: nextID("attempt"), orderID: o.orderID, workerUsername: driver, startedTime: time, endedTime: null, outcome: null, reason: null, note: null });
        orderEvent(o, `Delivery attempt started by ${driver}.`);
        o.orderStatus = "OUT_FOR_DELIVERY";
        break;
      case "OUT_FOR_DELIVERY":
        endAttempt(o, time, "DELIVERED");
        pkg!.heldBy = null;
        orderEvent(o, "Delivery attempt ended: Delivered.");
        addNotice(o, "DELIVERED");
        o.orderStatus = "DELIVERED";
        break;
      case "DELIVERY_FAILED":
        handBack(db, o, driver, "test: handed back by the Client test tools", time);
        break;
      case "AWAITING_WAREHOUSE":
        return checkPackage(o, time, "GOOD");
      default:
        return fail(`Order ${o.orderReference} cannot be moved on from here. Choose an order that is in progress.`, { field: "order" });
    }
    return done(o);
  });
}

function endAttempt(o: Order, time: number, outcome: "DELIVERED" | "FAILED", reason: string | null = null) {
  const attempt = db.attempts.find((a) => a.orderID === o.orderID && a.endedTime === null);
  if (attempt) Object.assign(attempt, { endedTime: time, outcome, reason, note: reason && "test note the client never sees" });
}

/** The Warehouse stops an order before it leaves: one item broke. */
export const STOPPABLE = ["READY_FOR_PICKING", "PICKING", "READY_FOR_PICKUP", "READY_FOR_REDELIVERY"];

export function stopPicking(reference: string): Promise<ActionResult> {
  return tool(reference, (o, time) => {
    if (!STOPPABLE.includes(o.orderStatus)) return fail(`The warehouse no longer has order ${o.orderReference}.`, { field: "order" });
    cancelPicking(db, o, { reason: "ITEMS_DAMAGED", note: "test note the client never sees", units: [{ orderItemID: itemsOf(db, o)[0].orderItemID, units: 1 }] }, PICKER, time);
    return done(o);
  });
}

export const FAILURE_REASONS = ["Client not home", "Wrong address", "Client refused", "Unable to contact client", "Access code needed"];

/** Records a failed delivery attempt with one of the standard reasons, as the Delivery Worker would. */
export function failDelivery(reference: string, reason: string): Promise<ActionResult> {
  return tool(reference, (o, time) => {
    if (o.orderStatus !== "OUT_FOR_DELIVERY") return fail(`Order ${o.orderReference} is not out for delivery.`, { field: "order" });
    endAttempt(o, time, "FAILED", reason);
    orderEvent(o, `Delivery attempt ended: Failed. Reason: ${reason}.`);
    addNotice(o, "DELIVERY_FAILED", failureCode(reason));
    o.orderStatus = "DELIVERY_FAILED";
    return done(o);
  });
}

// ----- after a failed delivery ------------------------------------------------------------------------------

export const ON_THE_WAY_BACK = ["DELIVERY_FAILED", "AWAITING_WAREHOUSE"];

/** The Delivery Worker hands the package back, and the Warehouse counts it. */
export function bringPackageBack(reference: string, found: "GOOD" | "BROKEN"): Promise<ActionResult> {
  return tool(reference, (o, time) => {
    if (!ON_THE_WAY_BACK.includes(o.orderStatus)) return fail(`The package of order ${o.orderReference} is not on its way back.`, { field: "order" });
    if (o.orderStatus === "DELIVERY_FAILED") handBack(db, o, packageOf(db, o)?.heldBy ?? DRIVER, "test: handed back by the Client test tools", time);
    return checkPackage(o, time, found);
  });
}

function checkPackage(o: Order, time: number, found: "GOOD" | "BROKEN"): ActionResult {
  const row = db.warehouse.returns.find((r) => r.orderID === o.orderID && r.status === "AWAITING_WAREHOUSE");
  if (!row) return fail(`The package of order ${o.orderReference} is not on its way back.`, { field: "order" });
  const lines = itemsOf(db, o).map((i, index) => {
    const broken = found === "BROKEN" && index === 0 ? 1 : 0;
    return { orderItemID: i.orderItemID, good: i.quantity - broken, broken, missing: 0 };
  });
  checkReturn(db, row, lines, found === "BROKEN" ? "test note the client never sees" : null, PICKER, time);
  return done(o);
}

// ----- an Admin -----------------------------------------------------------------------------------------------

/** Every status that the order does not have now. */
export function otherStatuses(reference: string): Options {
  const own = db.orders.find((o) => o.orderReference === reference)?.orderStatus;
  return ORDER_STATUSES.filter((s) => s !== own).map((s) => ({ value: s, label: word(s) }));
}

/** An Admin sets an order to any status, at once or while the client pays with a test card. */
export function setStatus(reference: string, status: string, when: "NOW" | "WHILE_I_PAY"): Promise<ActionResult> {
  return tool(reference, (o) => {
    if (o.orderStatus === status) return fail(`Order ${o.orderReference} is already ${word(status)}.`, { field: "status" });
    const worker = status === "PICKING" ? PICKER : (packageOf(db, o)?.heldBy ?? DRIVER);
    const change = () => setOrderStatus(db, o, status as OrderStatus, worker, ADMIN, "test: set by the Client test tools", now());
    if (when === "WHILE_I_PAY") {
      db.switches.beforeNextPayment = change;
      return ok(`An Admin sets order ${o.orderReference} to ${word(status)} while you pay. Open its payment and pay with a test card.`);
    }
    change();
    return done(o);
  });
}

// ----- payment and refunds ----------------------------------------------------------------------------------

/** Lets the 24-hour payment deadline of an unpaid order pass, as the backend's expiry job would. */
export function passDeadline(reference: string): Promise<ActionResult> {
  return tool(reference, (o, time) => {
    if (o.orderStatus !== "AWAITING_PAYMENT") return fail(`Order ${o.orderReference} is not waiting for payment.`, { field: "order" });
    o.paymentDeadline = time - TIME.MINUTE;
    expireOrder(o);
    return ok(`The payment deadline of order ${o.orderReference} has passed, so the order is cancelled.`);
  });
}

const orderOfRefund = (orderID: number) => db.orders.find((o) => o.orderID === orderID && o.clientUserID === db.session?.userID);

/** The refunds of the client that are not confirmed yet. */
export function openRefunds(): Options {
  return db.refunds
    .filter((r) => r.refundStatus !== "REFUNDED" && orderOfRefund(r.orderID))
    .sort((a, b) => b.createdTime - a.createdTime)
    .map((r) => ({ value: String(r.refundID), label: `Refund ${r.refundID}, order ${orderOfRefund(r.orderID)!.orderReference}` }));
}

/** Confirms a refund as the payment provider would. */
export function confirmRefund(refundID: string): Promise<ActionResult> {
  return request(() => {
    const refund = db.refunds.find((r) => String(r.refundID) === refundID);
    const o = refund ? orderOfRefund(refund.orderID) : undefined;
    if (!refund || !o) return fail("Choose one of your refunds.", { field: "refund" });
    if (refund.refundStatus === "REFUNDED") return fail("This refund is already confirmed.", { field: "refund" });
    refund.refundStatus = "REFUNDED";
    refund.completedTime = now();
    refund.lastProviderAnswer = "REFUNDED";
    orderEvent(o, `Refund ${refund.refundID} confirmed by the payment provider.`);
    return ok(`Refund ${refund.refundID} of order ${o.orderReference} is confirmed.`);
  }, 380);
}

// ----- place an order -----------------------------------------------------------------------------------------

/**
 * In 15 seconds, another order takes every available unit of a product. The product list of Place an order is
 * loaded once (as on the live page), so an order typed before that moment is refused by the stand-in backend.
 */
export const SELL_OUT_DELAY_SECONDS = 15;

export function sellOut(productID: string): Promise<ActionResult> {
  return request(() => {
    const product = db.products.find((p) => String(p.productID) === productID);
    if (!product || product.listingStatus !== "ACTIVE") return fail("Choose a product.", { field: "product" });
    if (availableOf(product) === 0) return fail(`${product.name} is already out of stock.`, { field: "product" });
    window.setTimeout(() => {
      product.reservedStock += availableOf(product);
      commit();
    }, SELL_OUT_DELAY_SECONDS * 1000);
    return ok(`In ${SELL_OUT_DELAY_SECONDS} seconds another order takes every available unit of ${product.name}. Open Place an order now, type a quantity of it, and place the order after that moment.`);
  }, 300);
}

/** The next Create Order request is saved, but its answer is lost, so the retry of the order form shows. */
export function loseNextOrderAnswer(): Promise<ActionResult> {
  db.switches.loseNextOrderAnswer = true;
  commit();
  return Promise.resolve(ok("The answer of the next order you place will be lost. Place an order to see the retry."));
}
