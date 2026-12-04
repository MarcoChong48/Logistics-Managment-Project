// The answer of GET /api/delivery/workspace (D2 of BACKEND_CHANGES_FOR_CODEX.md, Part 7), field for field. Two differences,
// both for the pages' formats: times are numbers (milliseconds, the browser's own time) instead of ISO strings, and a proof's
// `url` is a picture address the page can show directly. The live adapter turns the ISO strings into numbers.

/** STOPPED: an Admin changed the order during the attempt. */
export type AttemptOutcome = "IN_PROGRESS" | "DELIVERED" | "FAILED" | "STOPPED";
export type ProofType = "PHOTO" | "SIGNATURE";
export type FailureReason = "CLIENT_NOT_HOME" | "WRONG_ADDRESS" | "CLIENT_REFUSED" | "UNABLE_TO_CONTACT" | "OTHER";
export const ANSWER_LOST = "ANSWER_LOST";

export interface WorkspaceUser {
  id: string;
  username: string;
  displayName: string;
  role: string;
}

export interface Capabilities {
  pickup: boolean;
  attempts: boolean;
  returns: boolean;
  proofs: boolean;
}

export interface Stats {
  toCollect: number;
  inTransit: number;
  deliveredToday: number;
  /** Handed back, and not checked by the Warehouse yet. */
  pendingReturns: number;
  failedAttempts: number;
}

/** A package at the warehouse that is assigned to the worker. */
export interface CollectPackage {
  /** The package ID. */
  id: string;
  qrCode: string;
  orderReference: string;
  status: "READY_FOR_PICKUP" | "READY_FOR_REDELIVERY";
  /** Units in the package. */
  itemCount: number;
  itemSummary: string;
  isRedelivery: boolean;
  readyAt: number;
  assignedAt: number;
}

export interface TaskProduct {
  sku: string;
  name: string;
  quantity: number;
}

/**
 * A package that the worker has. The delivery details are null when an Admin moved the delivery to another worker: then the
 * package goes back to the warehouse.
 */
export interface Task {
  /** The package ID. */
  id: string;
  qrCode: string;
  orderReference: string;
  status: "SHIPPED" | "OUT_FOR_DELIVERY" | "DELIVERY_FAILED";
  custody: string;
  recipientName: string | null;
  phone: string | null;
  address: string | null;
  products: TaskProduct[];
  attemptCount: number;
  activeAttemptId: string | null;
  collectedAt: number;
  canStart: boolean;
  canDeliver: boolean;
  canFail: boolean;
  canReturn: boolean;
}

export interface Proof {
  id: string;
  type: ProofType;
  createdAt: number;
  /** Only while the attempt is on the way; null afterwards. */
  url: string | null;
}

export interface Attempt {
  id: string;
  packageId: string;
  orderReference: string;
  workerName: string;
  startedAt: number;
  endedAt: number | null;
  outcome: AttemptOutcome;
  reason: string | null;
  note: string | null;
  proofs: Proof[];
}

/** What a return check led to. CANCELLED: the order was cancelled, so it stays cancelled. */
export type ReturnResult = "READY_FOR_REDELIVERY" | "RETURN_DAMAGED" | "CANCELLED";

export interface ReturnRecord {
  id: string;
  packageId: string;
  orderReference: string;
  reason: string;
  /** CLOSED: an Admin changed the order status, so nobody checks this return any more. */
  status: "AWAITING_WAREHOUSE" | "RECEIVED" | "CLOSED";
  /** The order was cancelled and the package must come back. */
  bringBack: boolean;
  createdAt: number;
  receivedAt: number | null;
  /** Null until the check, and for returns from before 2026-12-03. */
  result: ReturnResult | null;
  recordedByAdmin: boolean;
}

export interface Notice {
  id: string;
  type: string;
  message: string;
  createdAt: number;
  read: boolean;
}

/** A delivery that failed at least twice, while it is in Delivery failed or Awaiting Warehouse. */
export interface Review {
  id: string;
  type: "REPEATED_FAILURE";
  title: string;
  reference: string;
  createdAt: number | null;
  message: string;
}

export interface RetainedSummary {
  packageId: string;
  orderReference: string;
  outcome: "DELIVERED" | "FAILED" | "STOPPED";
  eventAt: number;
  detailExpired: boolean;
}

export interface Decision {
  id: string;
  plan: string;
  choice: string;
  status: "LOCAL_IMPLEMENTATION" | "PARTIAL_PLACE_HOLDER" | "PLACE_HOLDER";
  reason: string;
}

export interface Settings {
  photoLimitBytes: number;
  reviewFailureCount: number;
}

export interface StorageHealth {
  privateLocalStorage: boolean;
  cloudConnector: string;
  lastCleanupAt: number | null;
  lastError: string | null;
}

export interface Integration {
  id: string;
  name: string;
  status: "CONNECTED" | "PLACE_HOLDER";
  detail: string;
}

export interface Workspace {
  user: WorkspaceUser;
  mode: string;
  capabilities: Capabilities;
  stats: Stats;
  /** The longest wait first. */
  toCollect: CollectPackage[];
  tasks: Task[];
  attempts: Attempt[];
  returns: ReturnRecord[];
  notifications: Notice[];
  reviews: Review[];
  reviewQueue: Review[];
  retainedSummaries: RetainedSummary[];
  decisions: Decision[];
  settings: Settings;
  storageHealth: StorageHealth | null;
  integrations: Integration[];
}

/** D1 */
export interface CollectAnswer {
  packageId: string;
  orderReference: string;
}
