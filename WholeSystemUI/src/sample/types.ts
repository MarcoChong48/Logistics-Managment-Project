// The records of the one sample world shared by the Client, Warehouse Worker and Delivery Worker pages.
// Copied from AdminWebApp/src/api/types.ts (the Admin build uses the same rows), then extended with what the
// Client pages need (delivery details, notifications, saved delivery details, checkouts) at the end.
// Field names follow the Admin plan and the database draft. Times are numbers (milliseconds, browser time).

import type { OrderStatusWord } from "../shared/lib/status";

export type Role = "CLIENT" | "WAREHOUSE_WORKER" | "DELIVERY_WORKER" | "ADMIN";
export type AccountStatus = "ACTIVE" | "INACTIVE" | "BANNED" | "LOCKED";

export interface DeliveryWorkerProfile {
  employeeNumber: string;
  vehicleType: string;
  vehiclePlate: string;
  equipmentNote: string;
}

export interface User {
  userID: number;
  username: string;
  role: Role;
  accountStatus: AccountStatus;
  createdTime: number;
  lastLoginTime: number | null;
  failedLoginCount: number;
  lockUntil: number | null;
  /** Sample only: the stand-in keeps plain passwords. A real backend keeps only hashes. */
  password: string;
  temporaryPassword: string | null;
  temporaryPasswordExpiryTime: number | null;
  mustChangePassword: boolean;
  isTestAccount: boolean;
  deliveryWorkerProfile: DeliveryWorkerProfile | null;
}

export type ListingStatus = "ACTIVE" | "INACTIVE";

export interface Product {
  productID: number;
  SKU: string;
  name: string;
  currentPrice: number;
  physicalStock: number;
  reservedStock: number;
  lowStockThreshold: number;
  listingStatus: ListingStatus;
  createdTime: number;
  isTest: boolean;
}

/** The 13 order statuses (CHANGE_PLAN.md Part 3). */
export type OrderStatus = OrderStatusWord;

export interface Order {
  orderID: number;
  orderReference: string;
  clientUserID: number;
  orderStatus: OrderStatus;
  createdTime: number;
  paymentDeadline: number | null;
  totalAmount: number;
  deliveryDetailsVersionCount: number;
  /** The status an Admin set last. While the order still has it, a worker's action on it is refused. */
  adminStatus?: OrderStatus | null;
  /** The Delivery Worker from whom that change took the package. */
  adminTookFrom?: string | null;
  isTest: boolean;
}

export interface OrderItem {
  orderItemID: number;
  orderID: number;
  productID: number;
  quantity: number;
  pickedQuantity: number;
  unitPrice: number;
  /** Units recorded as broken or missing that are no longer held for the order (Picking failed, Return damaged). */
  lostQuantity?: number;
}

export interface Payment {
  paymentID: number;
  orderID: number;
  amount: number;
  /** FAILED is the Admin seed's word for a checkout that ended unpaid (the Client API says ENDED_UNPAID). */
  paymentStatus: "PENDING" | "ACCEPTED" | "FAILED" | "REFUND_REQUIRED";
  createdTime: number;
  endedTime: number | null;
  /** End of the 30-minute entry and retry window of this checkout (capped by the payment deadline). */
  checkoutExpiresTime?: number;
  /** Items held for this checkout (released when it ends unpaid or the order is cancelled). */
  holds?: Array<{ productID: number; quantity: number; released: boolean }>;
  /** A checkout of the test payment provider (client_test_payment): declined cards, and when it was paid. */
  testPayment?: { declinedCount: number; answeredTime: number | null };
  /** The Admin who recorded the order as paid without money moving (an Admin's status change). */
  recordedBy?: string | null;
}

export type RefundStatus = "REQUESTED" | "PENDING" | "REFUNDED" | "FAILED";
export type ProviderAnswer = "REFUNDED" | "FAILED" | "PENDING" | "UNKNOWN";

export interface Refund {
  refundID: number;
  paymentID: number;
  orderID: number;
  amount: number;
  refundStatus: RefundStatus;
  createdTime: number;
  completedTime: number | null;
  requestedBy: string;
  lastCheckTime: number | null;
  lastProviderAnswer: ProviderAnswer | null;
  /** What the stand-in payment provider answers when it is asked next. */
  providerAnswer: ProviderAnswer;
  replacedByRefundID: number | null;
}

/** Why a unit is recorded as broken. MISSING comes only from a return check or from Cancel picking. */
export type BrokenReason = "BROKEN" | "DAMAGED_IN_STORAGE" | "EXPIRED" | "MISSING" | "OTHER";
export type PickingFailureReason = "ITEMS_DAMAGED" | "ITEMS_MISSING" | "OTHER";

/** Who cancelled the picking of an order, when and why, with the broken or missing units per item. */
export interface PickingFailureRow {
  reason: PickingFailureReason;
  note: string | null;
  failedBy: string;
  failedTime: number;
  units: Array<{ orderItemID: number; units: number }>;
}

export interface PickingTask {
  pickingTaskID: number;
  orderID: number;
  taskStatus: "IN_PROGRESS" | "PACKED" | "FAILED" | "CANCELLED";
  startedTime: number | null;
  packedTime: number | null;
  /** Set while the task is FAILED. */
  failure?: PickingFailureRow | null;
}

export interface PickingAssignment {
  assignmentID: number;
  pickingTaskID: number;
  workerUsername: string;
  assignedTime: number;
  endedTime: number | null;
  assignedBy: string | null;
  reason: string | null;
}

export interface DeliveryPackage {
  packageID: number;
  packageCode: string;
  orderID: number;
  location: "WAREHOUSE" | "DELIVERY";
  heldBy: string | null;
  responsibleWorker: string | null;
  lastReassignedTime: number | null;
  lastReassignedBy: string | null;
  returnedTime: number | null;
  lastReminderTime: number | null;
  /** The Delivery Worker who collects the package (fulfilment.ts assigns it), and since when. */
  assignedTo?: string | null;
  assignedTime?: number | null;
  /** Since when the package waits at the warehouse for its collection. */
  readySince?: number | null;
  /** An unpacked package is kept as history; packing the order again uses it again. */
  emptied?: boolean;
}

export interface DeliveryAttempt {
  attemptID: number;
  orderID: number;
  workerUsername: string;
  startedTime: number;
  /** Empty while the attempt is still on the way. */
  endedTime: number | null;
  /** STOPPED: an Admin changed the order during the attempt. */
  outcome: "DELIVERED" | "FAILED" | "STOPPED" | null;
  reason: string | null;
  note: string | null;
}

export type InstructionType = "REDELIVER" | "CANCEL";
export type InstructionStatus = "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";

export interface ClientInstruction {
  instructionID: number;
  orderID: number;
  instructionType: InstructionType;
  instructionStatus: InstructionStatus;
  source: "TRACKING_PAGE" | "ADMIN_MANUAL";
  submittedTime: number;
  recordedBy: string | null;
  identityCheckMethod: string | null;
  decidedBy: string | null;
  decidedTime: number | null;
  note: string | null;
}

export type ShortageStatus = "OPEN" | "WAITING_RESTOCK" | "CANCELLED" | "RESOLVED";

export interface ShortageCase {
  shortageCaseID: number;
  orderID: number;
  productID: number;
  missingQuantity: number;
  orderedQuantity: number;
  caseStatus: ShortageStatus;
  reportedTime: number;
  reportedBy: string;
  note: string | null;
  decision: "WAIT_FOR_RESTOCK" | "CANCEL_AND_REFUND" | "CANCEL_ORDER" | null;
  decidedBy: string | null;
  decidedTime: number | null;
  decisionReason: string | null;
  refundNote: string | null;
}

export interface OrderEvent {
  eventID: number;
  orderID: number;
  time: number;
  text: string;
  actor: string | null;
}

export type AuditTarget =
  | "USER"
  | "PRODUCT"
  | "ORDER"
  | "PICKING_TASK"
  | "PACKAGE"
  | "SHORTAGE_CASE"
  | "CLIENT_INSTRUCTION"
  | "REFUND"
  | "LOG"
  | "SYSTEM";

export interface AuditLogRow {
  auditLogID: number;
  time: number;
  actorUsername: string;
  action: string;
  targetType: AuditTarget;
  targetID: string;
  oldValue: string | null;
  newValue: string | null;
  isTest: boolean;
}

export interface SecurityLogRow {
  securityLogID: number;
  time: number;
  username: string;
  eventType: string;
  result: "SUCCESS" | "FAILURE" | "REJECTED";
  ipAddress: string;
  details: string | null;
  userAgent: string;
  isTest: boolean;
}

export interface PickingScanRow {
  scanID: number;
  time: number;
  orderID: number;
  workerUsername: string;
  scannedText: string;
  productSKU: string | null;
  result: "ACCEPTED" | "REJECTED" | "REVERSED";
  reason: string | null;
  /** A reversal names the accepted scan it reverses (Warehouse pages; picking_scan_history.original_scan_id). */
  originalScanID?: number | null;
}

export interface LogCleanupRun {
  time: number;
  securityLogDeletedCount: number;
  pickingScanHistoryDeletedCount: number;
  auditLogDeletedCount: number;
}

export interface Session {
  userID: number;
  username: string;
  role: Role;
  mustChangePassword: boolean;
  loginTime: number;
}

export type { ActionResult } from "../shared/lib/result";

// ---------------------------------------------------------------------------------------------
// Added for the Client pages (WholeSystemUI, 2026-11-23)
// ---------------------------------------------------------------------------------------------

/** One saved version of the delivery details of an order (the order keeps every version). */
export interface OrderDeliveryDetail {
  orderID: number;
  version: number;
  recipientName: string;
  phone: string;
  address: string;
  createdTime: number;
}

export type NotificationType =
  | "PAYMENT_CONFIRMED"
  | "SHIPPED"
  | "DELIVERY_FAILED"
  | "DELIVERED"
  | "GENERAL"
  // Added on 2026-12-03 (BACKEND_CHANGES_FOR_CODEX.md Part 8)
  | "READY_FOR_REDELIVERY"
  | "CLIENT_ORDER_CANCELLED"
  | "CLIENT_ORDER_CANCELLED_REFUND_EXISTS"
  | "CLIENT_ORDER_CANCELLED_UNPAID"
  | "CLIENT_ORDER_CANCELLED_RECORDED"
  | "CLIENT_PAYMENT_REFUNDED";

export interface ClientNotification {
  notificationID: number;
  clientUserID: number;
  type: NotificationType;
  message: string;
  orderID: number | null;
  createdTime: number;
  isRead: boolean;
}

/** The saved delivery details of a client (null clears a value). */
export interface ClientProfile {
  userID: number;
  recipientName: string | null;
  contactPhone: string | null;
  deliveryAddress: string | null;
}

/** A replayable Create Order answer, keyed by the client and the Idempotency-Key. */
export interface OrderIdempotency {
  clientUserID: number;
  key: string;
  fingerprint: string;
  orderID: number;
}
