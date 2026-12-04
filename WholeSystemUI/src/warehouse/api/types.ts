// The answers of the Warehouse API, as BACKEND_CHANGES_FOR_CODEX.md Part 7 has them (times are numbers here, ISO instants on
// the wire). The stand-in and the live adapter have the same shapes; a field marked "stand-in" is not in the live answer.

import type { OrderStatusWord } from "../../shared/lib/status";

/** The stand-in uses numbers. The live adapter preserves Java long IDs as decimal strings. */
export type WarehouseResourceId = number | string;

/** Why a unit is recorded as broken. MISSING comes only from a return check or from Cancel picking. */
export type BrokenReason = "BROKEN" | "DAMAGED_IN_STORAGE" | "EXPIRED" | "MISSING" | "OTHER";

/** What a return check led to. CANCELLED: the order was cancelled, so the good items are free for other orders. */
export type ReturnResult = "READY_FOR_REDELIVERY" | "RETURN_DAMAGED" | "CANCELLED";

/** CLOSED: an Admin changed the order status, so nobody checks this return any more. */
export type ReturnStatus = "AWAITING_WAREHOUSE" | "RECEIVED" | "CLOSED";

// ----- orders and lists ---------------------------------------------------------------------------------------

/** WarehouseOrderRow: one order in a Warehouse list, without any client or delivery details. */
export interface OrderRow {
  orderReference: string;
  orderStatus: string;
  createdTime: number;
  unitsOrdered: number;
  unitsPicked: number;
  isMine: boolean;
  /** "SKU-1002 Gel pens 0.5 mm, black": the first item still to pick (My orders only). */
  remainingItemText: string | null;
  /** stand-in (My orders): an open shortage case waits for the Admin. The live adapter reads each task. */
  hasOpenShortage?: boolean;
  /** stand-in (My orders): when the task became this worker's. */
  assignedTime?: number | null;
}

/** WarehouseSearchOrderResponse */
export interface OrderList {
  orderRowList: OrderRow[];
  isLimited: boolean;
}

/** WarehouseActivityRow */
export interface ActivityRow {
  time: number;
  orderReference: string;
  /** Scan log: ACCEPTED, REVERSED, PACKED, PICKING_FAILED, REJECTED. Order timeline: CREATED, READY_FOR_PICKING, PICKING_STARTED, PACKED, PICKING_FAILED, COLLECTED, HANDED_BACK, RETURN_CHECKED, DELIVERED. */
  kind: string;
  text: string;
  /** The identifier used in "Last scans". The live adapter supplies only a recognised code. */
  scanned?: string;
}

/** WarehouseSearchActivityResponse */
export interface Activity {
  activityRowList: ActivityRow[];
  scanErrorRowList: ActivityRow[];
}

/** W12 WarehouseViewOrderResponse */
export interface OrderView {
  orderReference: string;
  orderStatus: string;
  createdTime: number;
  lineList: TaskLine[];
  timelineRowList: ActivityRow[];
  canViewPacking: boolean;
}

// ----- the picking task, and after packing its packing and pickup ------------------------------------------------

/** W13 */
export interface PickingTask {
  orderReference: string;
  orderStatus: OrderStatusWord;
  taskStatus: "PENDING" | "IN_PROGRESS" | "PACKED" | "FAILED";
  assignedUsername: string | null;
  isMine: boolean;
  canScan: boolean;
  canConfirmPacking: boolean;
  canCancelPicking: boolean;
  hasOpenShortage: boolean;
  startTime: number | null;
  confirmPackingTime: number | null;
  lineList: TaskLine[];
  /** null before packing */
  packing: PackingView | null;
  /** null unless picking was cancelled */
  pickingFailure: PickingFailure | null;
  /** stand-in: an Admin moved this task to the reader. */
  reassigned?: { from: string; by: string; time: number } | null;
}

export interface TaskLine {
  orderItemID: WarehouseResourceId;
  sku: string;
  productName: string;
  orderedQuantity: number;
  pickedQuantity: number;
}

/** Everything the page "Packing and pickup" shows. */
export interface PackingView {
  packageID: string;
  /** the text of the package QR */
  packageCode: string;
  /** an Admin who set the status counts as the packer when packing was missing */
  packedBy: string | null;
  packedTime: number;
  /** collected at least once since it was packed */
  isRedelivery: boolean;
  /** at the warehouse, Ready for pickup or Ready for redelivery */
  waitsForCollection: boolean;
  /** since when it waits; null when it does not wait */
  readyTime: number | null;
  /** null while it waits means "Waiting for a Delivery Worker" */
  assignedDeliveryWorker: string | null;
  assignedTime: number | null;
  /** the Delivery Worker who has the package */
  heldBy: string | null;
  /** since it was packed, oldest first */
  eventList: PackingEvent[];
  /** the latest return check; also null when an Admin set the status and no return was checked */
  returnCheck: ReturnCheck | null;
}

export interface PackingEvent {
  kind: "COLLECTED" | "HANDED_BACK" | "RETURN_CHECKED";
  time: number;
  /** the Delivery Worker, or the Warehouse Worker for RETURN_CHECKED */
  username: string | null;
  /** HANDED_BACK: the reason that was typed */
  reason: string | null;
}

export interface ReturnCheck {
  result: ReturnResult;
  checkedBy: string;
  checkedTime: number;
  note: string | null;
  lineList: ReturnLine[];
}

export interface ReturnLine {
  orderItemID: WarehouseResourceId;
  sku: string;
  productName: string;
  quantity: number;
  /** null until the return is checked */
  goodUnits: number | null;
  brokenUnits: number | null;
  missingUnits: number | null;
}

export type PickingFailureReason = "ITEMS_DAMAGED" | "ITEMS_MISSING" | "OTHER";

export interface PickingFailure {
  reason: PickingFailureReason;
  note: string | null;
  /** a Warehouse Worker, or the Admin who set the status */
  failedBy: string;
  failedTime: number;
  /** only lines with units */
  lineList: Array<{ orderItemID: WarehouseResourceId; sku: string; productName: string; units: number }>;
}

/** W2, W14, W15, W16. FAILED is the answer of Cancel picking. */
export interface ScanAnswerData {
  result: "ACCEPTED" | "REJECTED" | "REVERSED" | "PACKED" | "FAILED";
  message: string;
  task: PickingTask;
}

/** W2 */
export interface CancelPickingInput {
  reason: PickingFailureReason;
  note: string;
  lines: Array<{ orderItemID: WarehouseResourceId; units: number }>;
}

// ----- counters, packages that wait, returns ------------------------------------------------------------------

/** W1 */
export interface WarehouseWork {
  /** packages waiting for collection */
  readyForPickup: number;
  returnsToCheck: number;
  /** products with a shortfall */
  shortfall: number;
  lowStock: number;
  /** Admin shortage cases that already exist */
  openShortages: number;
  /** at most 5, largest first */
  shortfallProducts: Array<{ productID: string; sku: string; name: string; shortfall: number }>;
}

/** W3, the longest wait first */
export interface ReadyPackages {
  packageRowList: ReadyPackage[];
  isLimited: boolean;
}

export interface ReadyPackage {
  packageID: string;
  packageCode: string;
  orderReference: string;
  orderStatus: "READY_FOR_PICKUP" | "READY_FOR_REDELIVERY";
  units: number;
  readyTime: number;
  /** null means "Waiting for a Delivery Worker" */
  assignedDeliveryWorker: string | null;
  assignedTime: number | null;
}

/** W4 */
export interface Returns {
  /** oldest first */
  waitingRowList: ReturnRow[];
  /** the last 7 days, newest first */
  checkedRowList: ReturnRow[];
}

/** W5 */
export interface ReturnRow {
  returnID: string;
  packageID: string;
  packageCode: string;
  orderReference: string;
  /** CANCELLED: the Delivery Worker brings the package of a cancelled order back */
  orderStatus: OrderStatusWord;
  status: ReturnStatus;
  /** the Delivery Worker responsible until the check */
  handedBackBy: string;
  handedBackTime: number;
  reason: string;
  failedAttempt: boolean;
  recordedByAdmin: boolean;
  /** null until the check, and for returns received before 2026-12-03 */
  result: ReturnResult | null;
  checkedBy: string | null;
  checkedTime: number | null;
  note: string | null;
  lineList: ReturnLine[];
}

/** W6 */
export interface CheckReturnInput {
  /** the scanned QR text or the typed package ID */
  packageCode: string;
  lines: Array<{ orderItemID: WarehouseResourceId; goodUnits: number; brokenUnits: number; missingUnits: number }>;
  note: string;
}

export interface CheckReturnAnswer {
  result: ReturnResult;
  message: string;
  returnRow: ReturnRow;
}

// ----- stock --------------------------------------------------------------------------------------------------

export type StockMoveKind = "RESTOCK" | "COUNT" | "BROKEN" | "PUT_BACK" | "PICKUP";

/** W7, by SKU */
export interface StockList {
  productRowList: StockRow[];
  isLimited: boolean;
}

export interface StockRow {
  productID: string;
  sku: string;
  name: string;
  physicalStock: number;
  reservedStock: number;
  /** physical minus reserved, never below 0 */
  availableStock: number;
  /** reserved minus physical, never below 0 */
  shortfall: number;
  lowStockThreshold: number;
  listingStatus: "ACTIVE" | "INACTIVE";
  lastMove: StockMove | null;
}

/** W8: the last 20 movements, newest first */
export interface StockHistory {
  movementRowList: StockMove[];
}

export interface StockMove {
  movementID: string;
  kind: StockMoveKind;
  /** COUNT: the counted number */
  units: number;
  /** null only on collections from before 2026-12-03 */
  physicalBefore: number | null;
  physicalAfter: number | null;
  username: string | null;
  time: number;
  reason: BrokenReason | null;
  /** the typed text: restock note, count reason, note of broken items */
  note: string | null;
  orderReference: string | null;
}

/** W9, W10, W11 */
export interface StockAnswer {
  message: string;
  product: StockRow;
}

// ----- notifications and counters of today's summary ------------------------------------------------------------

/** WarehouseNotificationRow */
export interface NoticeRow {
  notificationID: WarehouseResourceId;
  type: string;
  message: string;
  createdTime: number;
  isRead: boolean;
  orderReference: string | null;
  orderStatus: string | null;
}

/** WarehouseNewOrderRow */
export interface NewOrderRow {
  orderReference: string;
  readyTime: number;
  unitsOrdered: number;
  orderStatus: string;
  isMine: boolean;
}

/** WarehouseSearchNotificationResponse */
export interface Notices {
  adminRowList: NoticeRow[];
  newOrderRowList: NewOrderRow[];
}

/** WarehouseViewSummaryResponse */
export interface Summary {
  availableOrderCount: number;
  myTaskCount: number;
  unreadAdminNotificationCount: number;
  newOrderReferenceList: string[];
}
