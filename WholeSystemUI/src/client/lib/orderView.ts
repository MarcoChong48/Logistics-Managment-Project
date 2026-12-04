// How the Client pages put an order into words: its journey of seven steps with the "Now:" line, the tracking events, the notices and the money.
// Everything is worked out from the answers of the Client API, so it works the same on the live system. An Admin may set any order to any status,
// also backwards (CHANGE_PLAN.md 4.3): the journey follows the status, and of several payments the newest counts.

import type { JourneyStop } from "../../shared/components/Journey";
import { formatAge, formatMoney } from "../../shared/lib/format";
import type { OrderDetails, OrderTracking, PaymentAttemptRow } from "../api/types";

const EVENT_LABEL: Record<string, string> = {
  ORDER_PLACED: "Order placed",
  PICKING_STARTED: "Picking started",
  PACKING_CONFIRMED: "Packed",
  PICKING_FAILED: "Could not be prepared",
  PACKAGE_CREATED: "Package ready",
  PACKAGE_PICKED_UP: "Picked up for delivery",
  PACKAGE_RETURN_STARTED: "Going back to the warehouse",
  PACKAGE_RETURNED_TO_WAREHOUSE: "Back at the warehouse",
  DELIVERY_ATTEMPT_STARTED: "Out for delivery",
  DELIVERY_COMPLETED: "Delivered",
  DELIVERY_FAILED: "Delivery failed",
  DELIVERY_ATTEMPT_ENDED: "Delivery attempt ended",
};

const NOTICE_TITLE: Record<string, string> = {
  PAYMENT_CONFIRMED: "Payment confirmed",
  SHIPPED: "Shipped",
  DELIVERY_FAILED: "Delivery failed",
  DELIVERED: "Delivered",
  READY_FOR_REDELIVERY: "Redelivery",
  CLIENT_ORDER_CANCELLED: "Order cancelled",
  CLIENT_ORDER_CANCELLED_REFUND_EXISTS: "Order cancelled",
  CLIENT_ORDER_CANCELLED_UNPAID: "Order cancelled",
  CLIENT_ORDER_CANCELLED_RECORDED: "Order cancelled",
  CLIENT_PAYMENT_REFUNDED: "Refund requested",
};

export const noticeTitle = (type: string) => NOTICE_TITLE[type] ?? "Notice";

export function eventText(type: string, attempt: number | null, cycle: number | null): string {
  const label = EVENT_LABEL[type] ?? "Tracking update";
  if (attempt !== null && (type === "DELIVERY_ATTEMPT_STARTED" || type === "DELIVERY_FAILED" || type === "DELIVERY_COMPLETED" || type === "DELIVERY_ATTEMPT_ENDED")) return `${label} (attempt ${attempt})`;
  if (cycle !== null && cycle > 1 && type === "PACKAGE_PICKED_UP") return `${label} again (pickup ${cycle})`;
  return label;
}

/** "23 hours left", "40 minutes left", or "the deadline has passed". */
export function timeLeft(deadline: number, nowMs: number): string {
  if (deadline <= nowMs) return "the deadline has passed";
  return `${formatAge(nowMs, deadline)} left`;
}

// ----- money: an order can be paid, refunded and paid again ------------------------------------------------------

/** The payment that counts: the newest accepted one that was not refunded. */
export const countingPayment = (attempts: PaymentAttemptRow[]) => attempts.findLast((a) => a.status === "ACCEPTED" && a.refunds.length === 0) ?? null;

/** CLIENT_README "Starting checkout": the items of a started payment are held for 30 minutes at most. */
const PAYMENT_PAGE_TIME = 30 * 60_000;

/** Until when the payment page of an unpaid order is open, or null when none is. */
export function openPaymentUntil(order: OrderDetails, nowMs: number): number | null {
  const newest = order.paymentAttempts.at(-1);
  if (order.orderStatus !== "AWAITING_PAYMENT" || newest?.status !== "PENDING") return null;
  const until = Math.min(newest.createdAt + PAYMENT_PAGE_TIME, order.paymentDeadline ?? Infinity);
  return until > nowMs ? until : null;
}

/** What happens to money that comes back: the newest refund, in one sentence. */
export function refundText(attempts: PaymentAttemptRow[], payment = "Your payment"): string | null {
  const refund = attempts.findLast((a) => a.refunds.length > 0)?.refunds.at(-1);
  if (!refund) return null;
  const amount = formatMoney(refund.amountHkd);
  if (refund.status === "COMPLETED") return `${payment} of ${amount} was refunded.`;
  if (refund.status === "FAILED") return `The refund of ${amount} failed at the payment provider. The shop tries it again.`;
  return `${payment} of ${amount} is being refunded in full.`;
}

// ----- the way of the order ----------------------------------------------------------------------------------------

/** While its package is on the way back, the client can change where it goes next (contract C5). */
export const detailsCanChange = (status: string) => status === "DELIVERY_FAILED" || status === "AWAITING_WAREHOUSE" || status === "READY_FOR_REDELIVERY";

/** The order does not move forward by itself now. */
export const isInterrupted = (status: string) => status === "PICKING_FAILED" || status === "DELIVERY_FAILED" || status === "AWAITING_WAREHOUSE" || status === "RETURN_DAMAGED";

/** One line for lists, where the status badge alone does not say what happens next. */
export function statusNote(status: string): string | null {
  switch (status) {
    case "PICKING_FAILED":
    case "RETURN_DAMAGED":
      return "Your order will be cancelled and refunded in full";
    case "DELIVERY_FAILED":
    case "AWAITING_WAREHOUSE":
      return "Your package goes back to the warehouse, then out again";
    case "READY_FOR_REDELIVERY":
      return "Your package will be delivered again";
    default:
      return null;
  }
}

const STEPS = [
  ["placed", "Placed"],
  ["paid", "Paid"],
  ["picking", "Picking"],
  ["packed", "Packed"],
  ["pickedUp", "Picked up"],
  ["out", "Out for delivery"],
  ["delivered", "Delivered"],
] as const;

/** How many of the seven steps are done in each status; the next one is the current step. */
const DONE: Record<string, number> = {
  AWAITING_PAYMENT: 1,
  READY_FOR_PICKING: 2,
  PICKING: 2,
  PICKING_FAILED: 2,
  READY_FOR_PICKUP: 4,
  READY_FOR_REDELIVERY: 4,
  SHIPPED: 5,
  OUT_FOR_DELIVERY: 5,
  DELIVERY_FAILED: 5,
  AWAITING_WAREHOUSE: 5,
  RETURN_DAMAGED: 5,
  DELIVERED: 7,
};

export const stepsDone = (status: string): number => DONE[status] ?? 0;

/** How many steps a cancelled order had done. A step from before the order went back does not count. */
function doneBeforeCancelled(times: Array<number | null>): number {
  let last = times[0]!;
  let reached = times[1] === null ? 0 : 1;
  for (let i = 2; i < times.length; i += 1) {
    const time = times[i];
    if (time === null || time < last) break;
    last = time;
    reached = i;
  }
  return reached + 1;
}

/** The journey of one order (MASTER 12.11) and its "Now:" line in the words of the client. */
export function clientJourney(order: OrderDetails, tracking: OrderTracking | null): { stops: JourneyStop[]; now: string } {
  const status = order.orderStatus;
  const lastTime = (type: string) => tracking?.progression.findLast((e) => e.type === type)?.occurredAt ?? null;
  const newest = order.paymentAttempts.at(-1);
  const paid = status === "CANCELLED" ? (newest?.status === "ACCEPTED" ? newest : null) : countingPayment(order.paymentAttempts);
  const pickedUp = lastTime("PACKAGE_PICKED_UP");
  const times = [order.createdAt, paid?.acceptedAt ?? null, lastTime("PICKING_STARTED"), lastTime("PACKING_CONFIRMED"), pickedUp, lastTime("DELIVERY_ATTEMPT_STARTED"), lastTime("DELIVERY_COMPLETED")];
  const current = status === "CANCELLED" ? doneBeforeCancelled(times) : stepsDone(status);
  const stops: JourneyStop[] = STEPS.map(([key, label], index) => ({ key, label, state: index < current ? "done" : "upcoming", time: index < current ? times[index] : null, note: null }));
  // The second step says "Payment" until a payment is accepted, so an unpaid order never reads "Paid".
  if (!paid) stops[1].label = "Payment";
  const note = (index: number, text: string, time: number | null = null) => Object.assign(stops[index], { note: text, time });

  if (status === "CANCELLED") {
    const delivered = current === stops.length;
    const last = delivered ? current - 1 : current;
    stops[last].state = "ended";
    note(last, delivered ? "Cancelled after the delivery" : "Cancelled", delivered ? times[last] : null);
    return { stops, now: ["This order is cancelled. Nothing more happens to it.", refundText(order.paymentAttempts)].filter(Boolean).join(" ") };
  }
  if (current < stops.length) stops[current].state = isInterrupted(status) ? "problem" : "current";

  const tries = tracking?.deliveryAttempts.length ?? 0;
  const nextTry = tries > 0 ? `Attempt ${tries + 1}` : null;
  // Only an order that an Admin set back was picked up before it is picked.
  const again = pickedUp !== null ? "Your order is prepared again." : null;

  switch (status) {
    case "AWAITING_PAYMENT":
      note(1, "Waiting for payment");
      return { stops, now: "Waiting for your payment." };
    case "READY_FOR_PICKING":
      note(2, "Next");
      return { stops, now: `${again ?? "Your payment is in."} The warehouse picks your items next.` };
    case "PICKING":
      stops[2].time = times[2];
      return { stops, now: again ? `${again} The warehouse is picking your items.` : "The warehouse is picking your items." };
    case "PICKING_FAILED":
      note(2, "Could not be prepared", lastTime("PICKING_FAILED"));
      return { stops, now: "The warehouse could not prepare your order. It will be cancelled and refunded in full." };
    case "READY_FOR_PICKUP":
      note(4, "Waiting for pickup");
      return { stops, now: "Your package is packed and waits to be picked up for delivery." };
    case "READY_FOR_REDELIVERY":
      note(4, "Goes out again");
      if (nextTry) note(5, nextTry);
      return { stops, now: "Your package is back at the warehouse. It will be delivered again." };
    case "SHIPPED":
      note(5, nextTry ?? "Next");
      return { stops, now: nextTry ? "Your package is picked up again and goes out for delivery next." : "Your package is picked up and goes out for delivery next." };
    case "OUT_FOR_DELIVERY":
      stops[5].time = times[5];
      if (tries > 1) stops[5].note = `Attempt ${tries}`;
      return { stops, now: "Your package is out for delivery." };
    case "DELIVERY_FAILED":
      note(5, "Delivery failed", lastTime("DELIVERY_FAILED"));
      return { stops, now: "The delivery failed. Your package goes back to the warehouse, then out for delivery again." };
    case "AWAITING_WAREHOUSE":
      note(5, "Going back", lastTime("PACKAGE_RETURN_STARTED"));
      return { stops, now: "Your package is going back to the warehouse. After a check there it goes out for delivery again." };
    case "RETURN_DAMAGED":
      note(5, "Came back damaged", lastTime("PACKAGE_RETURNED_TO_WAREHOUSE"));
      return { stops, now: "Your returned package was damaged. The order will be cancelled and refunded in full." };
    case "DELIVERED":
      return { stops, now: "Your order is delivered." };
    default:
      return { stops, now: "The state of this order is unavailable. Refresh the page." };
  }
}
