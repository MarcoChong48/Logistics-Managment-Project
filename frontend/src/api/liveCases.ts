import { getJson } from "./http";
import { loadOrderDetail, loadOrders, type LiveOrderDetail, type LiveOrderRow } from "./liveOrders";
import { apiPath, apiTime, reasonWords, workAction, type DecidedRow, type WorkPage } from "./liveWork";
import type { OrderStatus, RefundStatus, ShortageStatus } from "./types";

interface CaseOrder { orderID: number; orderReference: string; orderStatus: OrderStatus }
export interface LiveShortageRow {
  c: { shortageCaseID: number; missingQuantity: number; orderedQuantity: number; note: string | null; reportedBy: string; reportedTime: number; caseStatus: ShortageStatus; decidedBy: string | null; decidedTime: number | null; decisionReason: string | null; refundNote?: string };
  order: CaseOrder;
  product: { SKU: string; name: string };
  isPaid: boolean;
}

interface WireShortageRow {
  shortageCaseID: number;
  orderID: number;
  adminSearchShortageCaseOrderReference: string;
  adminSearchShortageCaseOrderStatus: OrderStatus;
  adminSearchShortageCaseOrderIsPaid: boolean;
  adminSearchShortageCaseSKU: string;
  adminSearchShortageCaseProductName: string;
  missingQuantity: number;
  adminSearchShortageCaseOrderedQuantity: number;
  reportNote: string | null;
  adminSearchShortageCaseReportedByUsername: string;
  reportedTime: string;
  caseStatus: ShortageStatus;
  adminSearchShortageCaseDecidedByUsername: string | null;
  decidedTime: string | null;
  decisionNote: string | null;
}

export const shortagePath = (status: string, page?: number) => apiPath(page === undefined ? "/api/admin/shortage-cases/csv" : "/api/admin/shortage-cases", {
  adminSearchShortageCaseCaseStatus: status,
  adminSearchShortageCasePageNumber: page ?? "",
});

export async function loadShortages(status: string, page: number): Promise<WorkPage<LiveShortageRow>> {
  const dto = await getJson<{
    adminSearchShortageCaseRowList: WireShortageRow[];
    adminSearchShortageCasePageNumber: number;
    adminSearchShortageCaseTotalPageCount: number;
    adminSearchShortageCaseTotalRowCount: number;
  }>(shortagePath(status, page));
  return {
    rows: dto.adminSearchShortageCaseRowList.map((r) => ({
      c: {
        shortageCaseID: r.shortageCaseID, missingQuantity: r.missingQuantity, orderedQuantity: r.adminSearchShortageCaseOrderedQuantity,
        note: r.reportNote, reportedBy: r.adminSearchShortageCaseReportedByUsername, reportedTime: Date.parse(r.reportedTime),
        caseStatus: r.caseStatus, decidedBy: r.adminSearchShortageCaseDecidedByUsername, decidedTime: apiTime(r.decidedTime), decisionReason: r.decisionNote,
      },
      order: { orderID: r.orderID, orderReference: r.adminSearchShortageCaseOrderReference, orderStatus: r.adminSearchShortageCaseOrderStatus },
      product: { SKU: r.adminSearchShortageCaseSKU, name: r.adminSearchShortageCaseProductName },
      isPaid: r.adminSearchShortageCaseOrderIsPaid,
    })),
    page: dto.adminSearchShortageCasePageNumber,
    pageCount: dto.adminSearchShortageCaseTotalPageCount,
    total: dto.adminSearchShortageCaseTotalRowCount,
  };
}

export async function loadShortageTarget(status: string, page: number, caseID: number) {
  const current = await loadShortages(status, page);
  if (!caseID || current.rows.some((row) => row.c.shortageCaseID === caseID)) return current;
  for (let n = 1; n <= current.pageCount; n += 1) {
    if (n === current.page) continue;
    const result = await loadShortages(status, n);
    if (result.rows.some((row) => row.c.shortageCaseID === caseID)) return result;
  }
  return current;
}

export interface LivePickingRow {
  order: Pick<CaseOrder, "orderID" | "orderReference">;
  task: { pickingTaskID: number; taskStatus: string; startedTime: number | null };
  assignment: { workerID: number; workerUsername: string; assignedTime: number | null };
  hasOpenShortage: boolean;
  workerNotActive: boolean;
  picked: number;
  total: number;
}

interface WirePickingRow {
  pickingTaskID: number;
  orderID: number;
  adminSearchPickingTaskOrderReference: string;
  taskStatus: string;
  startTime: string | null;
  adminSearchPickingTaskCurrentWorkerUserID: number;
  adminSearchPickingTaskCurrentWorkerUsername: string;
  adminSearchPickingTaskCurrentWorkerAccountStatus: string;
  adminSearchPickingTaskAssignedTime: string | null;
  adminSearchPickingTaskPickedQuantityTotal: number;
  adminSearchPickingTaskOrderedQuantityTotal: number;
  adminSearchPickingTaskHasOpenShortageCase: boolean;
}

export async function loadPickingTasks(page: number): Promise<WorkPage<LivePickingRow>> {
  const dto = await getJson<{
    adminSearchPickingTaskRowList: WirePickingRow[];
    adminSearchPickingTaskPageNumber: number;
    adminSearchPickingTaskTotalPageCount: number;
    adminSearchPickingTaskTotalRowCount: number;
  }>(apiPath("/api/admin/picking-tasks", { adminSearchPickingTaskPageNumber: page }));
  return {
    rows: dto.adminSearchPickingTaskRowList.map((r) => ({
      order: { orderID: r.orderID, orderReference: r.adminSearchPickingTaskOrderReference },
      task: { pickingTaskID: r.pickingTaskID, taskStatus: r.taskStatus, startedTime: apiTime(r.startTime) },
      assignment: {
        workerID: r.adminSearchPickingTaskCurrentWorkerUserID, workerUsername: r.adminSearchPickingTaskCurrentWorkerUsername,
        assignedTime: apiTime(r.adminSearchPickingTaskAssignedTime),
      },
      workerNotActive: r.adminSearchPickingTaskCurrentWorkerAccountStatus !== "ACTIVE",
      hasOpenShortage: r.adminSearchPickingTaskHasOpenShortageCase,
      picked: r.adminSearchPickingTaskPickedQuantityTotal, total: r.adminSearchPickingTaskOrderedQuantityTotal,
    })),
    page: dto.adminSearchPickingTaskPageNumber,
    pageCount: dto.adminSearchPickingTaskTotalPageCount,
    total: dto.adminSearchPickingTaskTotalRowCount,
  };
}

export async function loadWarehouseWorkers() {
  const dto = await getJson<{
    adminViewWarehouseWorkerWorkloadRowList: { userID: number; username: string; adminViewWarehouseWorkerWorkloadActiveTaskCount: number }[];
  }>("/api/admin/picking-tasks/worker-workload");
  return dto.adminViewWarehouseWorkerWorkloadRowList.map((w) => ({ id: w.userID, username: w.username, count: w.adminViewWarehouseWorkerWorkloadActiveTaskCount }));
}

/** The four stages of a failed delivery (contract A10). */
export type CaseStage = "DELIVERY_FAILED" | "AWAITING_WAREHOUSE" | "READY_FOR_REDELIVERY" | "RETURN_DAMAGED";

/** What a decision about a stuck order needs: what is broken or missing, and who said so. */
export type StuckFacts = Pick<LiveOrderDetail, "brokenItems" | "pickingFailure" | "refundable">;

export interface LiveFailedDeliveryRow {
  order: CaseOrder & { orderStatus: CaseStage };
  packageID: number | null;
  /** Since when the order is in this stage. */
  stageTime: number | null;
  /** The Delivery Worker who has the package or is to collect it. */
  deliveryWorker: string | null;
  latest: { reason: string | null; endedTime: number | null; note: string | null; workerUsername: string | null } | null;
  failureCount: number;
  isRepeatedFailure: boolean;
  hasOpenShortage: boolean;
  isPaid: boolean;
  /** Only for a damaged return, which waits for the Admin. */
  facts: StuckFacts | null;
}

interface WireFailedRow {
  orderID: number;
  orderReference: string;
  orderStatus: CaseStage;
  packageID: number | null;
  adminSearchFailedDeliveryCaseStageTime: string | null;
  adminSearchFailedDeliveryCaseDeliveryWorkerUsername: string | null;
  adminSearchFailedDeliveryCaseFailureCount: number;
  adminSearchFailedDeliveryCaseLatestFailureReason: string | null;
  adminSearchFailedDeliveryCaseLatestFailureTime: string | null;
  adminSearchFailedDeliveryCaseLatestInternalNote: string | null;
  adminSearchFailedDeliveryCaseLatestWorkerUsername: string | null;
  adminSearchFailedDeliveryCaseIsRepeatedFailure: boolean;
  adminSearchFailedDeliveryCaseHasOpenShortageCase: boolean;
  adminSearchFailedDeliveryCaseOrderIsPaid: boolean;
}

export const failedCasesPath = (filter: string, page?: number) => apiPath(page === undefined ? "/api/admin/failed-delivery-cases/csv" : "/api/admin/failed-delivery-cases", {
  adminSearchFailedDeliveryCaseFilter: filter,
  adminSearchFailedDeliveryCasePageNumber: page ?? "",
});

const readFailedCases = (filter: string, page: number) => getJson<{
  adminSearchFailedDeliveryCaseRowList: WireFailedRow[];
  adminSearchFailedDeliveryCasePageNumber: number;
  adminSearchFailedDeliveryCaseTotalPageCount: number;
  adminSearchFailedDeliveryCaseTotalRowCount: number;
  adminSearchFailedDeliveryCaseReviewFailureCount: number;
}>(failedCasesPath(filter, page));

export const countFailedCases = async (filter: string) => (await readFailedCases(filter, 1)).adminSearchFailedDeliveryCaseTotalRowCount;

/** Failed deliveries by stage, oldest stage first. Rows that wait for the Admin come first on their page (MASTER 11.1). */
export async function loadFailedCases(filter: string, page: number): Promise<WorkPage<LiveFailedDeliveryRow> & { reviewFailureCount: number }> {
  const dto = await readFailedCases(filter, page);
  const rows = await Promise.all(dto.adminSearchFailedDeliveryCaseRowList.map(async (r): Promise<LiveFailedDeliveryRow> => ({
    order: { orderID: r.orderID, orderReference: r.orderReference, orderStatus: r.orderStatus },
    packageID: r.packageID,
    stageTime: apiTime(r.adminSearchFailedDeliveryCaseStageTime),
    deliveryWorker: r.adminSearchFailedDeliveryCaseDeliveryWorkerUsername,
    latest: r.adminSearchFailedDeliveryCaseFailureCount > 0 ? {
      reason: reasonWords(r.adminSearchFailedDeliveryCaseLatestFailureReason), endedTime: apiTime(r.adminSearchFailedDeliveryCaseLatestFailureTime),
      note: r.adminSearchFailedDeliveryCaseLatestInternalNote, workerUsername: r.adminSearchFailedDeliveryCaseLatestWorkerUsername,
    } : null,
    failureCount: r.adminSearchFailedDeliveryCaseFailureCount,
    isRepeatedFailure: r.adminSearchFailedDeliveryCaseIsRepeatedFailure,
    hasOpenShortage: r.adminSearchFailedDeliveryCaseHasOpenShortageCase,
    isPaid: r.adminSearchFailedDeliveryCaseOrderIsPaid,
    facts: r.orderStatus === "RETURN_DAMAGED" ? await loadOrderDetail(String(r.orderID)) : null,
  })));
  return {
    rows: rows.toSorted((x, y) => Number(y.order.orderStatus === "RETURN_DAMAGED") - Number(x.order.orderStatus === "RETURN_DAMAGED")),
    page: dto.adminSearchFailedDeliveryCasePageNumber, pageCount: dto.adminSearchFailedDeliveryCaseTotalPageCount, total: dto.adminSearchFailedDeliveryCaseTotalRowCount,
    reviewFailureCount: dto.adminSearchFailedDeliveryCaseReviewFailureCount,
  };
}

export interface PickingFailedRow extends LiveOrderRow {
  facts: StuckFacts | null;
}

/** Orders whose picking failed: they wait for the Admin to refund and cancel them, or to send them back to picking. */
export async function loadPickingFailed(page: number): Promise<WorkPage<PickingFailedRow>> {
  const orders = await loadOrders({ keyword: "", status: "PICKING_FAILED", from: "", to: "" }, page);
  return { ...orders, rows: await Promise.all(orders.rows.map(async (r) => ({ ...r, facts: await loadOrderDetail(String(r.order.orderID)) }))) };
}

/** Packages at the warehouse that nobody collects yet. The answer of the menu counters says how many to look for. */
export async function loadWaitingPackages(): Promise<LiveOrderRow[]> {
  const { adminViewMenuCounterWaitingForDeliveryWorkerCount: wanted } = await getJson<{ adminViewMenuCounterWaitingForDeliveryWorkerCount: number }>("/api/admin/menu-counters");
  const found: LiveOrderRow[] = [];
  for (const status of ["READY_FOR_PICKUP", "READY_FOR_REDELIVERY"]) {
    for (let page = 1, pages = 1; page <= pages && found.length < wanted; page += 1) {
      const orders = await loadOrders({ keyword: "", status, from: "", to: "" }, page);
      found.push(...orders.rows.filter((r) => r.waitsForDeliveryWorker));
      pages = orders.pageCount;
    }
  }
  return found.sort((x, y) => (x.packageID ?? 0) - (y.packageID ?? 0));
}

export interface LiveHeldRow {
  order: CaseOrder;
  pkg: { packageID: number; packageCode: string; heldBy: string; responsibleWorkerID: number | null; responsibleWorker: string | null; lastReassignedTime: number | null };
  holderNotActive: boolean;
}
interface WireHeldRow {
  packageID: number;
  packageQRCode: string;
  orderID: number;
  adminSearchHeldPackageOrderReference: string;
  adminSearchHeldPackageOrderStatus: OrderStatus;
  adminSearchHeldPackageCurrentHandlerUsername: string;
  adminSearchHeldPackageCurrentHandlerAccountStatus: string;
  adminSearchHeldPackageResponsibleWorkerUserID: number | null;
  adminSearchHeldPackageResponsibleWorkerUsername: string | null;
  adminSearchHeldPackageLatestReassignmentTime: string | null;
}
export async function loadHeldPackages(page: number): Promise<WorkPage<LiveHeldRow>> {
  const dto = await getJson<{
    adminSearchHeldPackageRowList: WireHeldRow[];
    adminSearchHeldPackagePageNumber: number;
    adminSearchHeldPackageTotalPageCount: number;
    adminSearchHeldPackageTotalRowCount: number;
  }>(apiPath("/api/admin/held-packages", { adminSearchHeldPackagePageNumber: page }));
  return {
    rows: dto.adminSearchHeldPackageRowList.map((r) => ({
      order: { orderID: r.orderID, orderReference: r.adminSearchHeldPackageOrderReference, orderStatus: r.adminSearchHeldPackageOrderStatus },
      pkg: {
        packageID: r.packageID, packageCode: r.packageQRCode, heldBy: r.adminSearchHeldPackageCurrentHandlerUsername,
        responsibleWorkerID: r.adminSearchHeldPackageResponsibleWorkerUserID,
        responsibleWorker: r.adminSearchHeldPackageResponsibleWorkerUsername, lastReassignedTime: apiTime(r.adminSearchHeldPackageLatestReassignmentTime),
      },
      holderNotActive: r.adminSearchHeldPackageCurrentHandlerAccountStatus !== "ACTIVE",
    })),
    page: dto.adminSearchHeldPackagePageNumber, pageCount: dto.adminSearchHeldPackageTotalPageCount, total: dto.adminSearchHeldPackageTotalRowCount,
  };
}

export async function loadDeliveryWorkers() {
  const dto = await getJson<{
    adminViewDeliveryWorkerWorkloadRowList: { userID: number; username: string; adminViewDeliveryWorkerWorkloadHeldPackageCount: number; adminViewDeliveryWorkerWorkloadResponsiblePackageCount: number; adminViewDeliveryWorkerWorkloadWaitingPackageCount: number }[];
  }>("/api/admin/held-packages/worker-workload");
  return dto.adminViewDeliveryWorkerWorkloadRowList.map((w) => ({
    id: w.userID, username: w.username, held: w.adminViewDeliveryWorkerWorkloadHeldPackageCount, responsible: w.adminViewDeliveryWorkerWorkloadResponsiblePackageCount,
    toCollect: w.adminViewDeliveryWorkerWorkloadWaitingPackageCount,
  }));
}

export interface LiveRefundRow {
  order: CaseOrder;
  refund: { refundID: number; amount: number; refundStatus: RefundStatus; ageHours: number; createdTime: number; completedTime: number | null; lastCheckTime: number | null; lastProviderAnswer: string | null; replacedByRefundID: number | null };
  isUnresolved: boolean;
}
interface WireRefundRow {
  refundID: number;
  adminSearchRefundOrderID: number;
  adminSearchRefundOrderReference: string;
  adminSearchRefundOrderStatus: OrderStatus;
  amount: number;
  refundStatus: RefundStatus;
  createdTime: string;
  completedTime: string | null;
  adminSearchRefundAgeHours: number;
  adminSearchRefundIsUnresolved: boolean;
  adminSearchRefundLastCheckTime: string | null;
  adminSearchRefundLastCheckOutcome: string | null;
  adminSearchRefundReplacedByRefundID: number | null;
}
export const refundsPath = (unresolved: boolean, page?: number) => apiPath(page === undefined ? "/api/admin/refunds/csv" : "/api/admin/refunds", {
  adminSearchRefundIsUnresolvedOnly: unresolved,
  adminSearchRefundPageNumber: page ?? "",
});
export async function loadRefunds(unresolved: boolean, page: number): Promise<WorkPage<LiveRefundRow>> {
  const dto = await getJson<{
    adminSearchRefundRowList: WireRefundRow[];
    adminSearchRefundPageNumber: number;
    adminSearchRefundTotalPageCount: number;
    adminSearchRefundTotalRowCount: number;
  }>(refundsPath(unresolved, page));
  return {
    rows: dto.adminSearchRefundRowList.map((r) => ({
      order: { orderID: r.adminSearchRefundOrderID, orderReference: r.adminSearchRefundOrderReference, orderStatus: r.adminSearchRefundOrderStatus },
      refund: {
        refundID: r.refundID, amount: r.amount, refundStatus: r.refundStatus, ageHours: r.adminSearchRefundAgeHours, createdTime: Date.parse(r.createdTime), completedTime: apiTime(r.completedTime),
        lastCheckTime: apiTime(r.adminSearchRefundLastCheckTime), lastProviderAnswer: r.adminSearchRefundLastCheckOutcome,
        replacedByRefundID: r.adminSearchRefundReplacedByRefundID,
      },
      isUnresolved: r.adminSearchRefundIsUnresolved,
    })),
    page: dto.adminSearchRefundPageNumber, pageCount: dto.adminSearchRefundTotalPageCount, total: dto.adminSearchRefundTotalRowCount,
  };
}

const decide = (path: string, body: unknown) => workAction<DecidedRow, DecidedRow>(path, body, (data) => ({ ok: true, message: data.message, data }));

export const decideShortageWait = (id: number, reason: string) => decide(`/api/admin/shortage-cases/${id}/wait`, { adminDecideShortageWaitReason: reason.trim() });
export const decideShortageCancel = (id: number, reason: string, confirmed: boolean) => decide(`/api/admin/shortage-cases/${id}/cancel`, { adminDecideShortageCancelReason: reason.trim(), adminDecideShortageCancelStockCorrectionIsConfirmed: confirmed });
export const reassignPickingTask = (id: number, worker: number, reason: string) => decide(`/api/admin/picking-tasks/${id}/reassign`, { adminReassignPickingTaskNewWorkerUserID: worker, adminReassignPickingTaskReason: reason.trim() });
/** Another Delivery Worker for a package that waits at the warehouse, or the first one when nobody is assigned (contract A3). */
export const changeDeliveryWorker = (packageID: number, worker: number, reason: string) => decide(`/api/admin/packages/${packageID}/delivery-worker`, { adminChangeDeliveryWorkerNewWorkerUserID: worker, adminChangeDeliveryWorkerReason: reason.trim() });
export const reassignDelivery = (id: number, worker: number, reason: string) => decide(`/api/admin/held-packages/${id}/reassign`, { adminReassignDeliveryNewWorkerUserID: worker, adminReassignDeliveryReason: reason.trim() });
export const retryRefund = (id: number, reason: string) => decide(`/api/admin/refunds/${id}/retry`, { adminRetryRefundReason: reason.trim() });

interface RefundCheckDto { refundStatus: RefundStatus; adminCheckRefundStatusMessage: string; adminCheckRefundStatusProviderOutcome: string }
export const checkProviderStatus = (id: number) => workAction<RefundCheckDto, RefundCheckDto>(`/api/admin/refunds/${id}/check`, undefined, (data) => ({ ok: true, message: data.adminCheckRefundStatusMessage, data }));

export function decidedRefundLine(decision?: DecidedRow) {
  if (!decision?.refundID) return "Nothing is refunded.";
  return decision.adminDecidedRowRefundIsNew ? `Refund ${decision.refundID} was requested.` : `Refund ${decision.refundID} already exists.`;
}


export async function findRefund(refundID: number) {
  for (let n = 1; ; n += 1) {
    const page = await loadRefunds(false, n);
    const row = page.rows.find((r) => r.refund.refundID === refundID);
    if (row || n >= page.pageCount) return row ?? null;
  }
}
