import { ApiError, getJson } from "./http";
import { apiPath, apiTime, reasonWords, workAction, type DecidedRow, type WorkPage } from "./liveWork";
import { filterDateTime, formatDate } from "../lib/format";
import { orderJourney } from "../lib/journey";
import type { InstructionStatus, InstructionType, Order, OrderStatus, RefundStatus, ShortageCase } from "./types";

interface OrderFilters {
  keyword: string;
  status: string;
  from: string;
  to: string;
}

type OrderBasics = Pick<Order, "orderID" | "orderReference" | "orderStatus" | "createdTime" | "paymentDeadline" | "totalAmount">;
interface WireOrderBasics {
  orderID: number;
  orderReference: string;
  orderStatus: OrderStatus;
  createdTime: string;
  paymentDeadline: string | null;
  totalAmount: number;
}
interface WireOrderRow extends WireOrderBasics {
  adminSearchOrderClientUsername: string;
  adminSearchOrderLatestPaymentStatus: string | null;
  adminSearchOrderLatestRefundStatus: string | null;
  adminSearchOrderHasOpenCase: boolean;
  packageID: number | null;
  adminSearchOrderDeliveryWorkerUsername: string | null;
  adminSearchOrderIsWaitingForDeliveryWorker: boolean;
}
export interface LiveOrderRow {
  order: OrderBasics;
  client: string;
  paymentStatus: string | null;
  refundStatus: string | null;
  /** An open shortage case, a failed picking, a damaged return, or a package that waits for a Delivery Worker. */
  hasOpenCase: boolean;
  packageID: number | null;
  /** The Delivery Worker who is to collect the package or has it. */
  deliveryWorker: string | null;
  waitsForDeliveryWorker: boolean;
}

export function orderSearchPath(filters: OrderFilters, page?: number) {
  const from = filterDateTime(filters.from);
  const to = filterDateTime(filters.to, true);
  return apiPath(page === undefined ? "/api/admin/orders/csv" : "/api/admin/orders", {
    adminSearchOrderKeyword: filters.keyword.trim(),
    adminSearchOrderOrderStatus: filters.status,
    adminSearchOrderCreatedFromTime: from,
    adminSearchOrderCreatedToTime: to,
    adminSearchOrderPageNumber: page ?? "",
  });
}

const mapOrder = (o: WireOrderBasics): OrderBasics => ({
  orderID: o.orderID,
  orderReference: o.orderReference,
  orderStatus: o.orderStatus,
  createdTime: Date.parse(o.createdTime),
  paymentDeadline: apiTime(o.paymentDeadline),
  totalAmount: o.totalAmount,
});

export async function loadOrders(filters: OrderFilters, page: number): Promise<WorkPage<LiveOrderRow>> {
  const dto = await getJson<{
    adminSearchOrderRowList: WireOrderRow[];
    adminSearchOrderPageNumber: number;
    adminSearchOrderTotalPageCount: number;
    adminSearchOrderTotalRowCount: number;
  }>(orderSearchPath(filters, page));
  return {
    rows: dto.adminSearchOrderRowList.map((r) => ({
      order: mapOrder(r),
      client: r.adminSearchOrderClientUsername,
      paymentStatus: r.adminSearchOrderLatestPaymentStatus,
      refundStatus: r.adminSearchOrderLatestRefundStatus,
      hasOpenCase: r.adminSearchOrderHasOpenCase,
      packageID: r.packageID,
      deliveryWorker: r.adminSearchOrderDeliveryWorkerUsername,
      waitsForDeliveryWorker: r.adminSearchOrderIsWaitingForDeliveryWorker,
    })),
    page: dto.adminSearchOrderPageNumber,
    pageCount: dto.adminSearchOrderTotalPageCount,
    total: dto.adminSearchOrderTotalRowCount,
  };
}

interface WireDetail extends WireOrderBasics {
  adminViewOrderClientUsername: string;
  adminViewOrderDeliveryDetailVersionCount: number;
  adminViewOrderItemList: { orderItemID: number; adminViewOrderItemSKU: string; adminViewOrderItemProductName: string; quantity: number; pickedQuantity: number; unitPrice: number; adminViewOrderItemLineTotal: number }[];
  adminViewOrderPaymentList: { paymentID: number; amount: number; paymentStatus: string; createdTime: string; acceptedTime: string | null; endedTime: string | null; adminViewOrderPaymentRecordedByUsername: string | null }[];
  adminViewOrderRefundList: { refundID: number; paymentID: number; amount: number; refundStatus: RefundStatus; createdTime: string; completedTime: string | null }[];
  adminViewOrderPickingTask: {
    pickingTaskID: number; taskStatus: string; startTime: string | null; confirmPackingTime: string | null;
    failedTime: string | null; failureReason: string | null; failureNote: string | null; adminViewOrderPickingTaskFailedByUsername: string | null;
  } | null;
  adminViewOrderPickingAssignmentList: { assignmentID: number; adminViewOrderPickingAssignmentWorkerUsername: string; assignedTime: string; endedTime: string | null }[];
  adminViewOrderPackage: {
    packageID: number; packageQRCode: string; custodyStatus: string;
    adminViewOrderPackageCurrentHandlerUsername: string | null; adminViewOrderPackageResponsibleWorkerUsername: string | null;
    assignedDeliveryUserID: number | null; adminViewOrderPackageAssignedWorkerUsername: string | null; assignedTime: string | null;
    adminViewOrderPackageIsWaitingForDeliveryWorker: boolean; adminViewOrderPackageCanChangeDeliveryWorker: boolean;
  } | null;
  adminViewOrderDeliveryAttemptList: { deliveryAttemptID: number; adminViewOrderDeliveryAttemptWorkerUsername: string; startTime: string; endTime: string | null; outcome: "DELIVERED" | "FAILED" | "STOPPED" | null; failureReason: string | null; internalNote: string | null; adminViewOrderDeliveryAttemptPhotoProofCount: number; adminViewOrderDeliveryAttemptSignatureProofCount: number }[];
  adminViewOrderClientInstructionList: { instructionID: number; instructionType: InstructionType; status: InstructionStatus; source: string; submittedTime: string; adminViewOrderClientInstructionResolvedByUsername: string | null; resolvedTime: string | null; resolutionNote: string | null }[];
  adminViewOrderShortageCaseList: { shortageCaseID: number; adminViewOrderShortageCaseSKU: string; missingQuantity: number; caseStatus: ShortageCase["caseStatus"]; decision: string | null; reportedTime: string; decidedTime: string | null }[];
  adminViewOrderTimelineList: { adminViewOrderTimelineTime: string; adminViewOrderTimelineKind: string; adminViewOrderTimelineText: string; adminViewOrderTimelineActorUsername: string | null }[];
  adminViewOrderBrokenItemList: { movementID: number; adminViewOrderBrokenItemSKU: string; adminViewOrderBrokenItemProductName: string; units: number; reasonCode: string; note: string | null; eventTime: string; adminViewOrderBrokenItemActorUsername: string | null }[];
  adminViewOrderIsDeliveredWithoutProof: boolean;
}

type TimelineDay = { day: string; entries: { time: number; text: string; detail: string | null; isDecision: boolean; actor: string | null }[] };
export type LiveOrderDetail = NonNullable<Awaited<ReturnType<typeof loadOrderDetail>>>;

export async function loadOrderDetail(identifier: string) {
  const orderID = /^\d+$/.test(identifier)
    ? Number(identifier)
    : (await loadOrders({ keyword: identifier, status: "", from: "", to: "" }, 1)).rows.find(({ order }) => order.orderReference === identifier)?.order.orderID;
  if (!orderID) return null;

  let dto: WireDetail;
  try {
    dto = await getJson<WireDetail>(`/api/admin/orders/${orderID}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
  const order = { ...mapOrder(dto), deliveryDetailsVersionCount: dto.adminViewOrderDeliveryDetailVersionCount };
  const items = dto.adminViewOrderItemList.map((i) => ({
    id: i.orderItemID, code: i.adminViewOrderItemSKU, name: i.adminViewOrderItemProductName,
    quantity: i.quantity, picked: i.pickedQuantity, unitPrice: i.unitPrice, lineTotal: i.adminViewOrderItemLineTotal,
  }));
  const payments = dto.adminViewOrderPaymentList.map((p) => ({
    ...p, createdTime: Date.parse(p.createdTime), endedTime: apiTime(p.endedTime), acceptedTime: apiTime(p.acceptedTime),
    recordedBy: p.adminViewOrderPaymentRecordedByUsername,
  }));
  const refunds = dto.adminViewOrderRefundList.map((r) => ({
    ...r, createdTime: Date.parse(r.createdTime), completedTime: apiTime(r.completedTime),
  }));
  const sourceTask = dto.adminViewOrderPickingTask;
  const task = sourceTask && {
    taskStatus: sourceTask.taskStatus, startedTime: apiTime(sourceTask.startTime), packedTime: apiTime(sourceTask.confirmPackingTime),
  };
  const assignments = dto.adminViewOrderPickingAssignmentList.map((a) => ({
    assignmentID: a.assignmentID, workerUsername: a.adminViewOrderPickingAssignmentWorkerUsername,
    assignedTime: Date.parse(a.assignedTime), endedTime: apiTime(a.endedTime),
  }));
  const sourcePkg = dto.adminViewOrderPackage;
  const pkg = sourcePkg && {
    packageID: sourcePkg.packageID, packageCode: sourcePkg.packageQRCode, location: sourcePkg.custodyStatus,
    heldBy: sourcePkg.adminViewOrderPackageCurrentHandlerUsername, responsibleWorker: sourcePkg.adminViewOrderPackageResponsibleWorkerUsername,
    assignedWorkerID: sourcePkg.assignedDeliveryUserID, assignedWorker: sourcePkg.adminViewOrderPackageAssignedWorkerUsername,
    assignedTime: apiTime(sourcePkg.assignedTime), waitsForDeliveryWorker: sourcePkg.adminViewOrderPackageIsWaitingForDeliveryWorker,
    canChangeDeliveryWorker: sourcePkg.adminViewOrderPackageCanChangeDeliveryWorker,
  };
  const brokenItems = dto.adminViewOrderBrokenItemList.map((b) => ({
    id: b.movementID, SKU: b.adminViewOrderBrokenItemSKU, productName: b.adminViewOrderBrokenItemProductName, units: b.units,
    reason: reasonWords(b.reasonCode), note: b.note, time: Date.parse(b.eventTime), recordedBy: b.adminViewOrderBrokenItemActorUsername,
  }));
  const attempts = dto.adminViewOrderDeliveryAttemptList.map((a) => ({
    attemptID: a.deliveryAttemptID, workerUsername: a.adminViewOrderDeliveryAttemptWorkerUsername,
    startedTime: Date.parse(a.startTime), endedTime: apiTime(a.endTime), outcome: a.outcome,
    reason: a.failureReason && reasonWords(a.failureReason), note: a.internalNote, photos: a.adminViewOrderDeliveryAttemptPhotoProofCount,
    signatures: a.adminViewOrderDeliveryAttemptSignatureProofCount,
  }));
  const instructions = dto.adminViewOrderClientInstructionList.map((i) => ({
    instructionID: i.instructionID, instructionType: i.instructionType, instructionStatus: i.status, source: i.source,
    submittedTime: Date.parse(i.submittedTime), decidedBy: i.adminViewOrderClientInstructionResolvedByUsername,
    decidedTime: apiTime(i.resolvedTime), note: i.resolutionNote,
  }));
  const shortageCases = dto.adminViewOrderShortageCaseList.map((c) => ({
    c: { shortageCaseID: c.shortageCaseID, missingQuantity: c.missingQuantity, caseStatus: c.caseStatus, decision: c.decision, reportedTime: Date.parse(c.reportedTime), decidedTime: apiTime(c.decidedTime) },
    product: { SKU: c.adminViewOrderShortageCaseSKU },
  }));
  const days: TimelineDay[] = [];
  for (const e of dto.adminViewOrderTimelineList) {
    const time = Date.parse(e.adminViewOrderTimelineTime);
    const day = formatDate(time);
    let block = days.at(-1);
    if (block?.day !== day) { block = { day, entries: [] }; days.push(block); }
    // An Admin's status change reads as a decision: what changed in bold, the reason under it.
    const isDecision = e.adminViewOrderTimelineKind === "STATUS_CHANGED";
    const [text, reason] = isDecision ? e.adminViewOrderTimelineText.split(/ Reason: (.*)/s) : [e.adminViewOrderTimelineText];
    block.entries.push({ time, text, detail: reason ? `Reason: ${reason.replace(/([.!?])\.$/, "$1")}` : null, isDecision, actor: e.adminViewOrderTimelineActorUsername });
  }

  const events = dto.adminViewOrderTimelineList;
  const cancelEvent =
    events.findLast((e) => e.adminViewOrderTimelineKind === "STATUS_CHANGED" && / to Cancelled\./.test(e.adminViewOrderTimelineText)) ??
    events.findLast((e) => e.adminViewOrderTimelineKind !== "PICKING_FAILED" && e.adminViewOrderTimelineKind !== "STATUS_CHANGED" && /cancel/i.test(e.adminViewOrderTimelineText));
  const pickup = events.findLast((e) => e.adminViewOrderTimelineKind === "PACKAGE_EVENT" && /picked up/i.test(e.adminViewOrderTimelineText));
  const counts = (p: (typeof payments)[number]) => p.paymentStatus === "ACCEPTED" && p.acceptedTime !== null && p.amount > 0 && !refunds.some((r) => r.paymentID === p.paymentID);
  const paid = payments.find(counts) ?? (order.orderStatus === "CANCELLED" ? payments.find((p) => p.paymentStatus === "ACCEPTED") : undefined);
  const journey = orderJourney({
    status: order.orderStatus,
    times: [
      order.createdTime, paid?.acceptedTime ?? null, task?.startedTime ?? null, task?.packedTime ?? null,
      apiTime(pickup?.adminViewOrderTimelineTime), attempts[0]?.startedTime ?? null, attempts.find((a) => a.outcome === "DELIVERED")?.endedTime ?? null,
    ],
    cancelledTime: apiTime(cancelEvent?.adminViewOrderTimelineTime),
    picker: assignments.find((a) => a.endedTime === null)?.workerUsername ?? null,
    failureReason: attempts[0]?.reason ?? null,
    deliveredWithoutProof: dto.adminViewOrderIsDeliveredWithoutProof,
    pkg,
  });
  return {
    order, client: dto.adminViewOrderClientUsername, items, payments, refunds, task, assignments, pkg, attempts, instructions, shortageCases, days, journey, brokenItems,
    pickingFailure: sourceTask?.failedTime
      ? { reason: reasonWords(sourceTask.failureReason), note: sourceTask.failureNote, failedBy: sourceTask.adminViewOrderPickingTaskFailedByUsername, failedTime: Date.parse(sourceTask.failedTime) }
      : null,
    deliveredWithoutProof: dto.adminViewOrderIsDeliveredWithoutProof,
    /** What a cancellation refunds online: accepted payments that were not refunded, without the ones that an Admin recorded. */
    refundable: payments.filter((p) => counts(p) && !p.recordedBy).reduce((sum, p) => sum + p.amount, 0),
  };
}

// ----- change the status (contract A1 and A2) -----------------------------------------------------------------------------

export interface StatusChange {
  orderStatus: OrderStatus;
  options: Array<{ status: OrderStatus; workerRole: "WAREHOUSE_WORKER" | "DELIVERY_WORKER" | null; blockedReason: string | null }>;
  workers: Array<{ id: number; username: string; open: number; isCurrent: boolean; isActive: boolean }>;
  workerID: number | null;
  effects: string[];
}

/** What a status change would do. Without a new status, `workers` and `effects` are empty. */
export async function loadStatusChange(orderID: number, newStatus: OrderStatus | null, workerID: number | null): Promise<StatusChange> {
  const dto = await getJson<{
    orderStatus: OrderStatus;
    adminPreviewOrderStatusChangeOptionList: { orderStatus: OrderStatus; workerRole: StatusChange["options"][number]["workerRole"]; blockedReason: string | null }[];
    adminPreviewOrderStatusChangeWorkerList: { userID: number; username: string; openCount: number; isCurrent: boolean; isActive: boolean }[];
    adminPreviewOrderStatusChangeWorkerUserID: number | null;
    adminPreviewOrderStatusChangeEffectList: string[];
  }>(apiPath(`/api/admin/orders/${orderID}/status-change`, {
    adminPreviewOrderStatusChangeNewStatus: newStatus ?? "",
    adminPreviewOrderStatusChangeWorkerUserID: workerID ?? "",
  }));
  return {
    orderStatus: dto.orderStatus,
    options: dto.adminPreviewOrderStatusChangeOptionList.map((o) => ({ status: o.orderStatus, workerRole: o.workerRole, blockedReason: o.blockedReason })),
    workers: dto.adminPreviewOrderStatusChangeWorkerList.map((w) => ({ id: w.userID, username: w.username, open: w.openCount, isCurrent: w.isCurrent, isActive: w.isActive })),
    workerID: dto.adminPreviewOrderStatusChangeWorkerUserID,
    effects: dto.adminPreviewOrderStatusChangeEffectList,
  };
}

export interface ChangeOrderStatusInput {
  newStatus: OrderStatus;
  /** The status the window showed. When the order has another one by now, the change is refused. */
  expectedStatus: OrderStatus;
  workerID: number | null;
  reason: string;
}

export const changeOrderStatus = (orderID: number, input: ChangeOrderStatusInput) =>
  workAction<DecidedRow, DecidedRow>(
    `/api/admin/orders/${orderID}/status`,
    {
      adminChangeOrderStatusNewStatus: input.newStatus,
      adminChangeOrderStatusExpectedStatus: input.expectedStatus,
      adminChangeOrderStatusWorkerUserID: input.workerID,
      adminChangeOrderStatusReason: input.reason.trim(),
    },
    (data) => ({ ok: true, message: data.message, data }),
  );
