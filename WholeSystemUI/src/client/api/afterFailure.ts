// What an order looks like for its client while its package is on the way back (CHANGE_PLAN.md 4.7): worked out from the tracking answer, so the
// stand-in and the live system say the same.

import { detailsCanChange } from "../lib/orderView";
import type { AfterFailure, OrderTracking } from "./types";

export function afterFailureOf(tracking: OrderTracking): AfterFailure | null {
  if (!detailsCanChange(tracking.orderStatus)) return null;
  const lastTime = (type: string, since = 0) => tracking.progression.findLast((e) => e.type === type && e.occurredAt >= since)?.occurredAt ?? null;
  const pickedUp = lastTime("PACKAGE_PICKED_UP") ?? 0;
  const failures = tracking.deliveryAttempts.filter((a) => a.outcome === "FAILED");
  // An order can be collected more than once. Only a failure since the last pickup is why the package comes back now.
  const latest = failures.findLast((a) => a.startedAt >= pickedUp);
  const returnedAt = lastTime("PACKAGE_RETURNED_TO_WAREHOUSE", pickedUp);
  return {
    failedAt: latest?.endedAt ?? null,
    failureReason: latest?.failureReason ?? null,
    attemptCount: failures.length,
    packageBack: returnedAt !== null || tracking.orderStatus === "READY_FOR_REDELIVERY",
    returnedAt,
    canChangeDetails: tracking.canChangeDeliveryDetails,
  };
}
