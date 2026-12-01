// The Client test tools of the stand-in (test mode only, page "Test tools"). They do what the Warehouse
// Worker, the Delivery Worker, the Admin or the payment provider would do to one of the signed-in client's
// orders, so every Client page state can be seen without those pages. They change the shared sample world
// the same way the other roles' pages will (the same rows and event texts as the Admin seed).
// On the live backend none of these exist for a Client session (migration file Part 6).

import { commit, db, nextID } from "../../sample/store";
import type { DeliveryPackage, Order } from "../../sample/types";
import { failureCode } from "../../sample/clientWorld";
import { request } from "../../shared/auth";
import { now } from "../../shared/lib/clock";
import { TIME } from "../../shared/lib/format";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { addNotice, availableOf, expireOrder, orderByReference, orderEvent, requestRefund } from "./client";

const PICKER = "wh_picker_02";
const DRIVER = "dl_driver_01";
const ADMIN = "admin_main";

function myOrder(reference: string): Order | ActionResult<never> {
  const session = db.session;
  const user = session ? db.users.find((u) => u.userID === session.userID) : undefined;
  if (!user || session?.role !== "CLIENT") return fail("Log in as a client to use the test tools.", { status: 401 });
  if (!db.testModeIsEnabled) return fail("Test tools work only in test mode.", { status: 403 });
  return orderByReference(reference, user) ?? fail("Choose one of your orders.", { field: "order" });
}

const isOrder = (value: Order | ActionResult<never>): value is Order => "orderID" in value;

/** The orders of the signed-in client that a tool can use, newest first. */
export function ordersFor(statuses: string[], extra: (o: Order) => boolean = () => true): Array<{ value: string; label: string }> {
  const session = db.session;
  if (!session) return [];
  return db.orders
    .filter((o) => o.clientUserID === session.userID && statuses.includes(o.orderStatus) && extra(o))
    .sort((a, b) => b.createdTime - a.createdTime)
    .map((o) => ({ value: o.orderReference, label: o.orderReference }));
}

const packageOf = (o: Order) => db.packages.find((p) => p.orderID === o.orderID) ?? null;
const lastFailure = (o: Order) => db.attempts.filter((a) => a.orderID === o.orderID && a.outcome === "FAILED").sort((a, b) => a.startedTime - b.startedTime).at(-1) ?? null;

export const packageIsBack = (o: Order) => {
  const pkg = packageOf(o);
  const failed = lastFailure(o);
  return Boolean(pkg && failed && pkg.location === "WAREHOUSE" && pkg.returnedTime !== null && pkg.returnedTime >= (failed.endedTime ?? 0));
};

// ----- Warehouse and delivery ----------------------------------------------------------------------------

export const MOVABLE = ["READY_FOR_PICKING", "PICKING", "READY_FOR_PICKUP", "READY_FOR_REDELIVERY", "SHIPPED", "OUT_FOR_DELIVERY"];

/** Moves an order one step on, as the Warehouse Worker and the Delivery Worker would. */
export function moveOrderOn(reference: string): Promise<ActionResult> {
  return request(() => {
    const o = myOrder(reference);
    if (!isOrder(o)) return o;
    const time = now();
    switch (o.orderStatus) {
      case "READY_FOR_PICKING": {
        const task = { pickingTaskID: nextID("pickingTask"), orderID: o.orderID, taskStatus: "IN_PROGRESS" as const, startedTime: time, packedTime: null };
        db.pickingTasks.push(task);
        db.pickingAssignments.push({ assignmentID: nextID("assignment"), pickingTaskID: task.pickingTaskID, workerUsername: PICKER, assignedTime: time, endedTime: null, assignedBy: null, reason: null });
        orderEvent(o, `Picking task assigned to ${PICKER}.`);
        orderEvent(o, "Picking started.");
        o.orderStatus = "PICKING";
        break;
      }
      case "PICKING": {
        const task = db.pickingTasks.find((t) => t.orderID === o.orderID && t.taskStatus === "IN_PROGRESS");
        if (db.shortageCases.some((c) => c.orderID === o.orderID && (c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK"))) {
          return fail(`Order ${o.orderReference} waits for missing stock. It moves on when the Admin decides.`);
        }
        if (task) {
          task.taskStatus = "PACKED";
          task.packedTime = time;
        }
        db.orderItems.filter((i) => i.orderID === o.orderID).forEach((i) => (i.pickedQuantity = i.quantity));
        orderEvent(o, "Packing confirmed.");
        if (!packageOf(o)) {
          const pkg: DeliveryPackage = {
            packageID: nextID("package"),
            packageCode: `PKG-${o.orderReference.slice(4)}`,
            orderID: o.orderID,
            location: "WAREHOUSE",
            heldBy: null,
            responsibleWorker: null,
            lastReassignedTime: null,
            lastReassignedBy: null,
            returnedTime: null,
            lastReminderTime: null,
          };
          db.packages.push(pkg);
        }
        o.orderStatus = "READY_FOR_PICKUP";
        break;
      }
      case "READY_FOR_PICKUP":
      case "READY_FOR_REDELIVERY": {
        const pkg = packageOf(o);
        if (pkg) {
          pkg.location = "DELIVERY";
          pkg.heldBy = DRIVER;
          pkg.responsibleWorker = pkg.responsibleWorker ?? DRIVER;
        }
        orderEvent(o, "Package event: Picked up.", DRIVER);
        addNotice(o, "SHIPPED");
        o.orderStatus = "SHIPPED";
        break;
      }
      case "SHIPPED": {
        db.attempts.push({ attemptID: nextID("attempt"), orderID: o.orderID, workerUsername: packageOf(o)?.heldBy ?? DRIVER, startedTime: time, endedTime: null, outcome: null, reason: null, note: null });
        orderEvent(o, `Delivery attempt started by ${packageOf(o)?.heldBy ?? DRIVER}.`);
        o.orderStatus = "OUT_FOR_DELIVERY";
        break;
      }
      case "OUT_FOR_DELIVERY": {
        const attempt = db.attempts.find((a) => a.orderID === o.orderID && a.endedTime === null);
        if (attempt) {
          attempt.endedTime = time;
          attempt.outcome = "DELIVERED";
        }
        const pkg = packageOf(o);
        if (pkg) pkg.heldBy = null;
        orderEvent(o, "Delivery attempt ended: Delivered.");
        addNotice(o, "DELIVERED");
        o.orderStatus = "DELIVERED";
        break;
      }
      default:
        return fail(`Order ${o.orderReference} cannot be moved on from here. Choose an order that is in progress.`, { field: "order" });
    }
    return ok(`Order ${o.orderReference} is now ${plainStatus(o.orderStatus)}.`);
  }, 380);
}

/** "READY_FOR_PICKUP" as "ready for pickup", for the middle of a sentence. */
const plainStatus = (status: string) => status.split("_").join(" ").toLowerCase();

export const FAILURE_REASONS = ["Client not home", "Wrong address", "Client refused", "Unable to contact client", "Access code needed"];

/** Records a failed delivery attempt with one of the standard reasons, as the Delivery Worker would. */
export function failDelivery(reference: string, reason: string): Promise<ActionResult> {
  return request(() => {
    const o = myOrder(reference);
    if (!isOrder(o)) return o;
    if (o.orderStatus !== "OUT_FOR_DELIVERY") return fail(`Order ${o.orderReference} is not out for delivery.`, { field: "order" });
    const attempt = db.attempts.find((a) => a.orderID === o.orderID && a.endedTime === null);
    if (attempt) {
      attempt.endedTime = now();
      attempt.outcome = "FAILED";
      attempt.reason = reason;
      attempt.note = "test note the client never sees";
    }
    orderEvent(o, `Delivery attempt ended: Failed. Reason: ${reason}.`);
    addNotice(o, "DELIVERY_FAILED", failureCode(reason));
    o.orderStatus = "DELIVERY_FAILED";
    return ok(`The delivery of order ${o.orderReference} failed (${reason.toLowerCase()}). The package is on its way back to the warehouse.`);
  }, 380);
}

/** Records that the package of a failed delivery is back at the warehouse, as the Warehouse Worker would. */
export function returnPackage(reference: string): Promise<ActionResult> {
  return request(() => {
    const o = myOrder(reference);
    if (!isOrder(o)) return o;
    if (o.orderStatus !== "DELIVERY_FAILED" || packageIsBack(o)) return fail(`The package of order ${o.orderReference} is not on its way back.`, { field: "order" });
    const pkg = packageOf(o);
    const time = now();
    orderEvent(o, "Package event: Return requested.", pkg?.heldBy ?? DRIVER);
    orderEvent(o, "Package event: Return received.", PICKER);
    if (pkg) {
      pkg.location = "WAREHOUSE";
      pkg.heldBy = null;
      pkg.returnedTime = time;
    }
    return ok(`The package of order ${o.orderReference} is back at the warehouse. You can now choose redelivery or cancellation.`);
  }, 380);
}

// ----- the Admin's decision on a client request ------------------------------------------------------------

/** Approves or rejects the client's pending request, as an Admin would on Delivery cases. */
export function decideRequest(reference: string, decision: "APPROVE" | "REJECT", reason: string): Promise<ActionResult> {
  return request(() => {
    const o = myOrder(reference);
    if (!isOrder(o)) return o;
    const pending = db.instructions.find((i) => i.orderID === o.orderID && i.instructionStatus === "PENDING");
    if (!pending) return fail(`Order ${o.orderReference} has no request that waits for review.`, { field: "order" });
    if (decision === "REJECT" && reason.trim().length < 5) return fail("Type a reason of at least 5 characters.", { field: "reason" });
    const time = now();
    pending.decidedBy = ADMIN;
    pending.decidedTime = time;
    if (decision === "REJECT") {
      pending.instructionStatus = "REJECTED";
      pending.note = reason.trim();
      orderEvent(o, `Client request rejected. Reason: ${reason.trim()}.`, ADMIN);
      return ok(`The request for order ${o.orderReference} is rejected. The client can choose again.`);
    }
    pending.instructionStatus = "APPROVED";
    if (pending.instructionType === "REDELIVER") {
      orderEvent(o, "Redelivery approved.", ADMIN);
      o.orderStatus = "READY_FOR_REDELIVERY";
      return ok(`Redelivery of order ${o.orderReference} is approved. Its delivery details are now locked for this attempt.`);
    }
    orderEvent(o, "Cancellation approved.", ADMIN);
    o.orderStatus = "CANCELLED";
    const paid = db.payments.find((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED");
    if (paid) requestRefund(o, paid, ADMIN);
    return ok(`Cancellation of order ${o.orderReference} is approved. A full refund is requested.`);
  }, 380);
}

// ----- payment and refunds ----------------------------------------------------------------------------------

/** Lets the 24-hour payment deadline of an unpaid order pass, as the backend's expiry job would. */
export function passDeadline(reference: string): Promise<ActionResult> {
  return request(() => {
    const o = myOrder(reference);
    if (!isOrder(o)) return o;
    if (o.orderStatus !== "AWAITING_PAYMENT") return fail(`Order ${o.orderReference} is not waiting for payment.`, { field: "order" });
    o.paymentDeadline = now() - TIME.MINUTE;
    expireOrder(o);
    return ok(`The payment deadline of order ${o.orderReference} has passed, so the order is cancelled.`);
  }, 380);
}

/** The refunds of the client that are not confirmed yet. */
export function openRefunds(): Array<{ value: string; label: string }> {
  const session = db.session;
  if (!session) return [];
  return db.refunds
    .filter((r) => r.refundStatus !== "REFUNDED" && db.orders.find((o) => o.orderID === r.orderID)?.clientUserID === session.userID)
    .sort((a, b) => b.createdTime - a.createdTime)
    .map((r) => ({ value: String(r.refundID), label: `Refund ${r.refundID}, order ${db.orders.find((o) => o.orderID === r.orderID)?.orderReference}` }));
}

/** Confirms a refund as the payment provider would. */
export function confirmRefund(refundID: string): Promise<ActionResult> {
  return request(() => {
    const refund = db.refunds.find((r) => String(r.refundID) === refundID);
    const o = refund ? db.orders.find((x) => x.orderID === refund.orderID) : undefined;
    if (!refund || !o || o.clientUserID !== db.session?.userID) return fail("Choose one of your refunds.", { field: "refund" });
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
