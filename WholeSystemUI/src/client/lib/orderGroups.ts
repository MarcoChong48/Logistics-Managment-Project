import type { OrderSummary } from "../api/types";

/** The address of an order's page (the reference is encoded, as the current pages do). */
export const orderLink = (reference: string) => `/client/orders/${encodeURIComponent(reference)}`;
export const payLink = (reference: string) => `/client/orders/${encodeURIComponent(reference)}/pay`;
/** The order page, scrolled to "Choose what happens next" with the keyboard on its title. */
export const chooseLink = (reference: string) => `/client/orders/${encodeURIComponent(reference)}?step=choose`;

/** The groups of the segmented filter of My orders. Orders that need the client come first in each group. */
export function orderGroups(rows: OrderSummary[]) {
  const needsYou = rows.filter((o) => o.clientStep !== null);
  const delivered = rows.filter((o) => o.orderStatus === "DELIVERED");
  const cancelled = rows.filter((o) => o.orderStatus === "CANCELLED");
  const inProgress = rows.filter((o) => o.orderStatus !== "DELIVERED" && o.orderStatus !== "CANCELLED");
  return { needsYou, inProgress, delivered, cancelled, all: rows };
}

/** Orders that need the client first, then newest first (the list's own order). */
export function needsFirst(rows: OrderSummary[]): OrderSummary[] {
  return [...rows].sort((a, b) => Number(b.clientStep !== null) - Number(a.clientStep !== null));
}
