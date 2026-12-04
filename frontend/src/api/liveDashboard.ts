import { ApiError, getJson } from "./http";
import { apiPath } from "./liveWork";
import type { OrderStatus } from "./types";
import { ORDER_STATUSES } from "../lib/status";

interface WireDashboard {
  adminViewDashboardOrderStatusCountList: { orderStatus: OrderStatus; adminViewDashboardOrderCount: number }[];
  adminViewDashboardActiveOrderCount: number;
  adminViewDashboardLowStockProductCount: number;
  adminViewDashboardLowStockProductList: { productID: number; SKU: string; name: string; lowStockThreshold: number; adminViewDashboardLowStockProductAvailableStock: number }[];
  adminViewDashboardOpenShortageCaseCount: number;
  adminViewDashboardWaitingShortageCaseCount: number;
  adminViewDashboardPickingFailedCount: number;
  adminViewDashboardReturnDamagedCount: number;
  adminViewDashboardWaitingForDeliveryWorkerCount: number;
  adminViewDashboardAwaitingWarehouseCount: number;
  adminViewDashboardFlaggedDeliveryCaseCount: number;
  adminViewDashboardUnresolvedRefundCount: number;
  adminViewDashboardLockedUserCount: number;
  adminViewDashboardOpenCaseTotalCount: number;
}

export async function loadDashboard() {
  const dto = await getJson<WireDashboard>("/api/admin/dashboard");
  const statusCounts = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) as Record<OrderStatus, number>;
  for (const row of dto.adminViewDashboardOrderStatusCountList) statusCounts[row.orderStatus] = row.adminViewDashboardOrderCount;
  return {
    statusCounts,
    active: dto.adminViewDashboardActiveOrderCount,
    lowStockCount: dto.adminViewDashboardLowStockProductCount,
    lowStock: dto.adminViewDashboardLowStockProductList.map((product) => ({
      product, available: product.adminViewDashboardLowStockProductAvailableStock,
    })),
    counters: {
      warehouse: dto.adminViewDashboardOpenShortageCaseCount,
      pickingFailed: dto.adminViewDashboardPickingFailedCount,
      returnDamaged: dto.adminViewDashboardReturnDamagedCount,
      waitingForDeliveryWorker: dto.adminViewDashboardWaitingForDeliveryWorkerCount,
      refunds: dto.adminViewDashboardUnresolvedRefundCount,
    },
    awaitingWarehouse: dto.adminViewDashboardAwaitingWarehouseCount,
    waitingRestock: dto.adminViewDashboardWaitingShortageCaseCount,
    flagged: dto.adminViewDashboardFlaggedDeliveryCaseCount,
    lockedUsers: dto.adminViewDashboardLockedUserCount,
    open: dto.adminViewDashboardOpenCaseTotalCount,
    loadedAt: Date.now(),
  };
}

interface AuditRow { auditID: number; timestamp: string; adminSearchAuditLogActorUsername: string | null; oldValue: string | null }
interface AuditPage {
  adminSearchAuditLogTotalPageCount: number;
  adminSearchAuditLogTotalRowCount: number;
  adminSearchAuditLogRowList: AuditRow[];
}

/** The log actions that decide a case. A function names the case that the row decided, or null when it decided none. */
const decisionActions: Record<string, string | ((row: AuditRow) => string | null)> = {
  SHORTAGE_WAIT_DECIDED: "Wait for restock",
  SHORTAGE_CANCEL_DECIDED: "Order cancelled after a shortage",
  REFUND_RETRIED: "Refund retried",
  // Only a status change of an order that waited for the Admin, not every status change.
  ORDER_STATUS_CHANGED: ({ oldValue }) =>
    oldValue?.includes("PICKING_FAILED") ? "Failed picking decided" : oldValue?.includes("RETURN_DAMAGED") ? "Damaged return decided" : null,
  DELIVERY_WORKER_CHANGED: ({ oldValue }) => (oldValue ? null : "Delivery Worker assigned"),
};

async function readToday() {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const read = (action: string, page: number) =>
    getJson<AuditPage>(apiPath("/api/admin/logs/audit", { adminSearchAuditLogFromTime: midnight.toISOString(), adminSearchAuditLogAction: action, adminSearchAuditLogPageNumber: page }));
  const pages = await Promise.all(Object.entries(decisionActions).map(async ([action, label]) => {
    const result = await read(action, 1);
    const named = (row: AuditRow) => (typeof label === "string" ? label : label(row));
    const list = [...result.adminSearchAuditLogRowList];
    if (typeof label !== "string") {
      for (let page = 2; page <= result.adminSearchAuditLogTotalPageCount; page += 1) list.push(...(await read(action, page)).adminSearchAuditLogRowList);
    }
    const rows = list.flatMap((r) => {
      const words = named(r);
      return words === null ? [] : [{ id: r.auditID, time: Date.parse(r.timestamp), actor: r.adminSearchAuditLogActorUsername, label: words }];
    });
    return { count: typeof label === "string" ? result.adminSearchAuditLogTotalRowCount : rows.length, rows };
  }));
  return {
    count: pages.reduce((sum, page) => sum + page.count, 0),
    rows: pages.flatMap((p) => p.rows).sort((a, b) => b.time - a.time || b.id - a.id).slice(0, 4),
  };
}

let todayRead: ReturnType<typeof readToday> | undefined;

export function loadToday() {
  todayRead ??= readToday().finally(() => { todayRead = undefined; });
  return todayRead;
}

export async function loadDashboardHealth() {
  try {
    const health = await getJson<{
      sharedCheckSystemHealthDatabaseIsConnected: boolean;
      sharedCheckSystemHealthTableCount: number;
      sharedCheckSystemHealthServerTime: string;
    }>("/api/shared/health");
    return {
      connected: health.sharedCheckSystemHealthDatabaseIsConnected,
      tables: health.sharedCheckSystemHealthTableCount,
      time: Date.parse(health.sharedCheckSystemHealthServerTime),
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 503) return { connected: false, tables: null, time: null };
    throw error;
  }
}
