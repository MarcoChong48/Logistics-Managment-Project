// The answers of the Warehouse API. The first group has exactly the fields of the Spring Boot records in
// Integration/backend/src/main/java/com/lms/backend/warehouse/ (times are numbers here, ISO instants live).
// Fields marked "stand-in" are not in the live answer yet (migration/WAREHOUSE_MIGRATION_FOR_CODEX.md Part 4).

// ----- live records -----------------------------------------------------------------------------------------

/** The stand-in uses numbers. The live adapter preserves Java long IDs as decimal strings. */
export type WarehouseResourceId = number | string;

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

/** WarehouseTaskLine */
export interface TaskLine {
  orderItemID: WarehouseResourceId;
  sku: string;
  productName: string;
  orderedQuantity: number;
  pickedQuantity: number;
}

/** stand-in: a shortage case of the order as the Warehouse sees it. */
export interface ShortageView {
  shortageCaseID: number;
  sku: string;
  productName: string;
  missingQuantity: number;
  orderedQuantity: number;
  caseStatus: string;
  reportedBy: string;
  reportedTime: number;
  note: string | null;
  decision: string | null;
  decidedTime: number | null;
}

/** WarehouseViewPickingTaskResponse */
export interface PickingTask {
  orderReference: string;
  orderStatus: string;
  /** PENDING, IN_PROGRESS, PACKED */
  taskStatus: string;
  assignedUsername: string | null;
  isMine: boolean;
  canScan: boolean;
  canConfirmPacking: boolean;
  hasOpenShortage: boolean;
  startTime: number | null;
  confirmPackingTime: number | null;
  lineList: TaskLine[];
  /** stand-in: the shortage cases of the order (live: only hasOpenShortage). */
  shortageCases?: ShortageView[];
  /** stand-in: an Admin moved this task to the reader. */
  reassigned?: { from: string; by: string; time: number } | null;
}

/** WarehouseRecordScanResponse: ACCEPTED, REJECTED, REVERSED or PACKED with the page message and the task. */
export interface ScanAnswerData {
  result: "ACCEPTED" | "REJECTED" | "REVERSED" | "PACKED";
  message: string;
  task: PickingTask;
}

/** WarehouseActivityRow */
export interface ActivityRow {
  time: number;
  orderReference: string;
  /** ACCEPTED, REVERSED, PACKED, REJECTED (scan log); CREATED, READY_FOR_PICKING, PICKING_STARTED, PACKED (order timeline) */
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

/** WarehouseViewOrderResponse */
export interface OrderView {
  orderReference: string;
  orderStatus: string;
  createdTime: number;
  lineList: TaskLine[];
  timelineRowList: ActivityRow[];
}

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

/** GET /api/warehouse/orders/{ref}/pickup-list: {} or the active list. */
export interface OrderPickupList {
  pickupListId?: string;
  listQrCode?: string;
}

// ----- stand-in only (agreed Warehouse functions without a live endpoint yet) --------------------------------

export interface ReadyPackage {
  packageID: number;
  packageCode: string;
  orderReference: string;
  orderStatus: string;
  packedTime: number | null;
  units: number;
  /** A redelivery after a return (a new pickup cycle). */
  redelivery: boolean;
}

export interface ListPackage {
  packageID: number;
  packageCode: string;
  orderReference: string;
  outcome: string;
  outcomeTime: number | null;
  outcomeBy: string | null;
  reason: string | null;
  note: string | null;
  settledBy: string | null;
  settledTime: number | null;
}

export interface PickupListView {
  pickupListID: number;
  listCode: string;
  status: string;
  createdBy: string;
  createdTime: number;
  claimedBy: string | null;
  claimedTime: number | null;
  closedTime: number | null;
  packages: ListPackage[];
}

export interface CollectionProblem {
  pickupListID: number;
  packageID: number;
  packageCode: string;
  orderReference: string;
  reason: string;
  note: string | null;
  recordedBy: string | null;
  recordedTime: number | null;
}

export interface PickupWork {
  ready: ReadyPackage[];
  problems: CollectionProblem[];
  lists: PickupListView[];
}

export interface ReturnRow {
  returnID: number;
  packageCode: string;
  orderReference: string;
  orderStatus: string;
  reportedBy: string;
  reportedTime: number;
  reason: string;
  failedAttempt: boolean;
  status: string;
  receivedBy: string | null;
  receivedTime: number | null;
  discrepancy: boolean;
  lines: Array<{ productID: number; sku: string; productName: string; expected: number; received: number | null; damaged: number | null }>;
  packaging: string | null;
  note: string | null;
}

export interface ReturnCheckInput {
  packageCode: string;
  lines: Array<{ productID: number; received: number; damaged: number }>;
  packaging: "INTACT" | "DAMAGED";
  note: string;
}

export interface StockRow {
  productID: number;
  sku: string;
  name: string;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  lowStockThreshold: number;
  listingStatus: string;
  lastMove: { kind: string; change: number; after: number; by: string; time: number } | null;
}

export interface WarehouseWork {
  readyForList: number;
  collectionProblems: number;
  returnsToReceive: number;
  lowStock: number;
  shortfall: number;
  openShortages: number;
}
