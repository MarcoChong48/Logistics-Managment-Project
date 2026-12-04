// The journey of one order: seven steps, where it is now and what happens next (MASTER 12.11). An Admin may set any order to any
// status, also backwards, so the status alone decides how far the order is. Times from before the order went back are not shown.

import type { OrderStatus } from "../api/types";

export interface JourneyStop {
  key: string;
  label: string;
  state: "done" | "current" | "problem" | "upcoming" | "ended";
  time: number | null;
  note: string | null;
}

const STEPS = ["Placed", "Paid", "Picking", "Packed", "Shipped", "Out for delivery", "Delivered"];

/** How many steps are done in each status; the next one is the current step. */
const DONE: Record<OrderStatus, number> = {
  AWAITING_PAYMENT: 1,
  READY_FOR_PICKING: 2,
  PICKING: 2,
  PICKING_FAILED: 2,
  READY_FOR_PICKUP: 4,
  SHIPPED: 5,
  OUT_FOR_DELIVERY: 5,
  DELIVERY_FAILED: 5,
  AWAITING_WAREHOUSE: 5,
  READY_FOR_REDELIVERY: 4,
  RETURN_DAMAGED: 5,
  DELIVERED: 7,
  CANCELLED: 0,
};

const PROBLEMS: OrderStatus[] = ["PICKING_FAILED", "DELIVERY_FAILED", "RETURN_DAMAGED"];

/** What stands under the current step, where its own words do not say it. */
const NOTE: Partial<Record<OrderStatus, string>> = {
  AWAITING_PAYMENT: "Waiting for payment",
  READY_FOR_PICKING: "Next",
  PICKING_FAILED: "Failed",
  READY_FOR_PICKUP: "Waiting for pickup",
  SHIPPED: "Next",
  AWAITING_WAREHOUSE: "On the way back",
  READY_FOR_REDELIVERY: "Goes out again",
  RETURN_DAMAGED: "Came back damaged",
};

export interface JourneyFacts {
  status: OrderStatus;
  /** When each of the seven steps happened last, or null. */
  times: Array<number | null>;
  cancelledTime: number | null;
  picker: string | null;
  failureReason: string | null;
  deliveredWithoutProof: boolean;
  pkg: { packageID: number; location: string; heldBy: string | null; assignedWorker: string | null } | null;
}

/** A cancelled order ended where its steps stop following each other in time. */
function doneBeforeCancelled(times: Array<number | null>): number {
  let last = times[0] ?? 0;
  let done = 1;
  for (const time of times.slice(1)) {
    if (time === null || time < last) break;
    last = time;
    done += 1;
  }
  return done;
}

function nowText({ status, picker, pkg, deliveredWithoutProof }: JourneyFacts): string {
  const holder = pkg?.heldBy ?? "The Delivery Worker";
  const collector = pkg?.assignedWorker;
  switch (status) {
    case "AWAITING_PAYMENT":
      return "Waiting for the client’s payment.";
    case "READY_FOR_PICKING":
      return "Waiting for a Warehouse Worker to pick the order.";
    case "PICKING":
      return picker ? `${picker} is picking the order.` : "Being picked in the warehouse.";
    case "PICKING_FAILED":
      return "Stopped in the warehouse. The order waits for your decision.";
    case "READY_FOR_PICKUP":
      return collector ? `Packed. ${collector} collects package ${pkg!.packageID}.` : "Packed. The package waits for a Delivery Worker.";
    case "SHIPPED":
      return `${holder} has the package and delivers it next.`;
    case "OUT_FOR_DELIVERY":
      return `${holder} is on the way to the client.`;
    case "DELIVERY_FAILED":
      return `The delivery failed. ${holder} brings the package back to the warehouse.`;
    case "AWAITING_WAREHOUSE":
      return `${holder} brings the package back. The Warehouse checks it next.`;
    case "READY_FOR_REDELIVERY":
      return collector ? `Back at the warehouse. ${collector} collects package ${pkg!.packageID} and delivers it again.` : "Back at the warehouse. The package waits for a Delivery Worker.";
    case "RETURN_DAMAGED":
      return "Back at the warehouse. The order waits for your decision.";
    case "DELIVERED":
      return deliveredWithoutProof ? "Delivered. An Admin set this status, and there is no proof." : "Delivered.";
    case "CANCELLED":
      return pkg?.location === "DELIVERY" && pkg.heldBy ? `Cancelled. ${pkg.heldBy} brings package ${pkg.packageID} back to the warehouse.` : "Cancelled.";
  }
}

export function orderJourney(facts: JourneyFacts): { stops: JourneyStop[]; now: string } {
  const { status, times } = facts;
  const cancelled = status === "CANCELLED";
  const done = cancelled ? doneBeforeCancelled(times) : DONE[status];
  const stops = STEPS.map<JourneyStop>((label, index) => ({ key: label, label, state: index < done ? "done" : "upcoming", time: index < done ? times[index] : null, note: null }));

  if (cancelled) {
    const isDelivered = done === stops.length;
    const last = stops[isDelivered ? done - 1 : done];
    Object.assign(last, { state: "ended", label: isDelivered ? last.label : "Cancelled", note: isDelivered ? "Cancelled after the delivery" : null, time: facts.cancelledTime });
  } else if (done < stops.length) {
    const current = stops[done];
    current.state = PROBLEMS.includes(status) ? "problem" : "current";
    if (status === "PICKING" || status === "OUT_FOR_DELIVERY") current.time = times[done];
    current.note = status === "DELIVERY_FAILED" ? (facts.failureReason ?? "Failed") : (NOTE[status] ?? null);
  }
  return { stops, now: nowText(facts) };
}
