// How the Client pages put an order into words: the journey of seven steps, the "Now:" line, the tracking
// event labels and the payment and refund words. Everything is worked out from the Client API answers only
// (details and tracking), so it works the same on the live backend.

import type { JourneyStop } from "../../shared/components/Journey";
import { LMS_LIVE } from "../../shared/liveMode";
import { formatAge, formatTime } from "../../shared/lib/format";
import type { AfterFailure, OrderDetails, OrderTracking, PaymentAttemptRow } from "../api/types";

export const EVENT_LABEL: Record<string, string> = {
  ORDER_PLACED: "Order placed",
  PICKING_STARTED: "Picking started",
  PACKING_CONFIRMED: "Packed",
  PACKAGE_CREATED: "Package ready",
  PACKAGE_PICKED_UP: "Picked up for delivery",
  PACKAGE_RETURNED_TO_WAREHOUSE: "Back at the warehouse",
  DELIVERY_ATTEMPT_STARTED: "Out for delivery",
  DELIVERY_COMPLETED: "Delivered",
  DELIVERY_FAILED: "Delivery failed",
  DELIVERY_ATTEMPT_ENDED: "Delivery attempt ended",
};

export const NOTICE_TITLE: Record<string, string> = {
  PAYMENT_CONFIRMED: "Payment confirmed",
  SHIPPED: "Shipped",
  DELIVERY_FAILED: "Delivery failed",
  DELIVERED: "Delivered",
  GENERAL: "Notice",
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

const lastOf = (tracking: OrderTracking | null, type: string) => tracking?.progression.filter((e) => e.type === type).at(-1)?.occurredAt ?? null;

export function acceptedPayment(attempts: PaymentAttemptRow[]): PaymentAttemptRow | null {
  return attempts.find((a) => a.status === "ACCEPTED") ?? null;
}

const LABELS = ["Placed", "Paid", "Picking", "Packed", "Picked up", "Out for delivery", "Delivered"];
const KEYS = ["placed", "paid", "picking", "packed", "pickedUp", "out", "delivered"];

/** Which of the seven steps is the current one for each order status (index into LABELS). */
const CURRENT: Record<string, number> = {
  AWAITING_PAYMENT: 1,
  READY_FOR_PICKING: 2,
  PICKING: 2,
  READY_FOR_PICKUP: 4,
  READY_FOR_REDELIVERY: 4,
  SHIPPED: 5,
  OUT_FOR_DELIVERY: 5,
  DELIVERY_FAILED: 5,
  DELIVERED: 7,
};

/**
 * The journey of one order (MASTER 12.11) and its "Now:" line in client words. The step count of the
 * Overview progress line is the number of finished steps.
 */
export function clientJourney(details: OrderDetails, tracking: OrderTracking | null, nowMs: number, after: AfterFailure | null = null): { stops: JourneyStop[]; now: string; done: number } {
  const paid = acceptedPayment(details.paymentAttempts)?.acceptedAt ?? null;
  const times = [
    details.createdAt,
    paid,
    lastOf(tracking, "PICKING_STARTED"),
    lastOf(tracking, "PACKING_CONFIRMED"),
    lastOf(tracking, "PACKAGE_PICKED_UP"),
    lastOf(tracking, "DELIVERY_ATTEMPT_STARTED"),
    lastOf(tracking, "DELIVERY_COMPLETED"),
  ];
  const status = details.orderStatus;
  const stops: JourneyStop[] = LABELS.map((label, index) => ({ key: KEYS[index], label, state: "upcoming", time: null, note: null }));
  // The second step says "Payment" until the payment is accepted, so an unpaid order never reads "Paid".
  if (!paid) stops[1].label = "Payment";
  const reach = (upTo: number) => {
    for (let i = 0; i < upTo && i < stops.length; i += 1) {
      stops[i].state = "done";
      stops[i].time = times[i];
    }
  };
  let nowText = "";
  const current = CURRENT[status];

  if (status === "CANCELLED") {
    // The step where it stopped: the first step that never happened.
    const reached = times.findIndex((t, i) => i > 0 && t === null);
    const stopAt = reached < 0 ? 6 : reached;
    reach(stopAt);
    stops[stopAt].state = "ended";
    stops[stopAt].note = "Cancelled";
    nowText = "This order is cancelled. Nothing more happens to it.";
    const refund = details.paymentAttempts.flatMap((a) => a.refunds).at(-1);
    if (refund) nowText += refund.status === "COMPLETED" ? " The refund is confirmed." : refund.status === "FAILED" ? " The refund failed at the payment provider; the shop retries it." : " A full refund is requested; it shows as refunded once the payment provider confirms it.";
    return { stops, now: nowText, done: 0 };
  }

  reach(current);
  if (current < stops.length) {
    stops[current].state = status === "DELIVERY_FAILED" ? "problem" : "current";
    stops[current].time = status === "DELIVERY_FAILED" || status === "OUT_FOR_DELIVERY" || status === "PICKING" ? times[current] : null;
  }
  switch (status) {
    case "AWAITING_PAYMENT":
      stops[1].note = "Waiting for payment";
      nowText = details.paymentDeadline
        ? `Waiting for your payment. Pay by ${formatTime(details.paymentDeadline)} (${timeLeft(details.paymentDeadline, nowMs)}), or the order is cancelled.`
        : "Waiting for your payment.";
      break;
    case "READY_FOR_PICKING":
      stops[2].note = "Next";
      nowText = "Your payment is in. The warehouse picks your items next.";
      break;
    case "PICKING":
      nowText = "The warehouse is picking your items.";
      break;
    case "READY_FOR_PICKUP":
      stops[4].note = "Waiting for pickup";
      nowText = "Your package is packed and waits to be picked up for delivery.";
      break;
    case "READY_FOR_REDELIVERY":
      stops[4].note = "Redelivery approved";
      nowText = "Redelivery is approved. Your package waits to be picked up again.";
      break;
    case "SHIPPED":
      stops[5].note = "Next";
      nowText = "Your package is picked up and goes out for delivery next.";
      break;
    case "OUT_FOR_DELIVERY":
      nowText = "Your package is out for delivery.";
      break;
    case "DELIVERY_FAILED":
      stops[5].note = "Delivery failed";
      nowText = failedNow(after);
      break;
    case "DELIVERED":
      nowText = "Your order is delivered.";
      break;
    default:
      nowText = "The state of this order is unavailable. Refresh the page.";
  }
  return { stops, now: nowText, done: status === "DELIVERED" ? 7 : Math.max(0, current) };
}

/** The Now line of a failed delivery, from where the package is and what the client asked for. */
function failedNow(after: AfterFailure | null): string {
  if (!after) return "The delivery failed. See above what happens next.";
  if (LMS_LIVE && !after.canRequest && !after.request) {
    return after.packageBack
      ? "The delivery failed. Your package is back at the warehouse."
      : "The delivery failed. Your package is on its way back to the warehouse.";
  }
  if (!after.packageBack) return "The delivery failed. Your package is on its way back to the warehouse; once it is back, you choose what happens next.";
  const request = after.request;
  if (request?.status === "PENDING") {
    const what = request.type === "REDELIVER" ? "redelivery" : "cancellation";
    return `You asked for ${what} on ${formatTime(request.submittedAt)}. The shop reviews it next; the answer shows here and in your notifications.`;
  }
  if (request?.status === "REJECTED") return "Your request was not accepted. Choose again above.";
  return "The delivery failed and your package is back at the warehouse. Choose above what happens next.";
}

/** Steps done of seven for an order list row (no tracking needed): the step index of its status. */
export function stepsDone(status: string): number | null {
  if (status === "CANCELLED") return null;
  if (status === "DELIVERED") return 7;
  return CURRENT[status] ?? null;
}
