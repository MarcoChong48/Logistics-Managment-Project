import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { getJson, subscribeToApiResponses } from "./http";
import { loadToday } from "./liveDashboard";

interface MenuCounterResponse {
  adminViewMenuCounterOpenShortageCaseCount: number;
  adminViewMenuCounterPickingFailedCount: number;
  adminViewMenuCounterReturnDamagedCount: number;
  adminViewMenuCounterWaitingForDeliveryWorkerCount: number;
  adminViewMenuCounterUnresolvedRefundCount: number;
  adminViewMenuCounterUnreadNotificationCount: number;
}

export interface MenuCounters {
  warehouse: number;
  pickingFailed: number;
  returnDamaged: number;
  waitingForDeliveryWorker: number;
  refunds: number;
  notifications: number;
}

interface MenuSummary {
  counters: MenuCounters;
  /** The open cases. Messages are not cases. */
  open: number;
  decidedToday?: number;
}

export function useMenuCounters(): MenuSummary | null {
  const { pathname } = useLocation();
  const [summary, setSummary] = useState<MenuSummary | null>(null);

  useEffect(() => {
    let requestNumber = 0;
    let current = true;

    async function refresh() {
      const request = ++requestNumber;
      const decisions = loadToday().then((today) => today.count).catch(() => undefined);
      try {
        const result = await getJson<MenuCounterResponse>("/api/admin/menu-counters");
        const counters = {
          warehouse: result.adminViewMenuCounterOpenShortageCaseCount,
          pickingFailed: result.adminViewMenuCounterPickingFailedCount,
          returnDamaged: result.adminViewMenuCounterReturnDamagedCount,
          waitingForDeliveryWorker: result.adminViewMenuCounterWaitingForDeliveryWorkerCount,
          refunds: result.adminViewMenuCounterUnresolvedRefundCount,
          notifications: result.adminViewMenuCounterUnreadNotificationCount,
        };
        const decidedToday = await decisions;
        if (current && request === requestNumber) {
          setSummary({
            counters,
            open: counters.warehouse + counters.pickingFailed + counters.returnDamaged + counters.waitingForDeliveryWorker + counters.refunds,
            decidedToday,
          });
        }
      } catch {
        if (current && request === requestNumber) setSummary(null);
      }
    }

    void refresh();
    const unsubscribe = subscribeToApiResponses(({ method, path, status }) => {
      if (!path.startsWith("/api/admin/")) return;
      const refundConflict = status === 409 && path.startsWith("/api/admin/refunds/");
      if (!refundConflict && (status < 200 || status >= 300)) return;
      if (method !== "GET" || path === "/api/admin/dashboard") void refresh();
    });
    return () => { current = false; unsubscribe(); };
  }, [pathname]);

  return summary;
}
