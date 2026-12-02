// The answer of GET /api/delivery/workspace (DeliveryWorkspaceService.readWorkspace and DeliveryFullWorkspaceData),
// field for field. Two differences, both for the pages' formats: times are numbers (milliseconds, the browser's own
// time) instead of ISO strings, and a proof's `url` is a picture address the page can show directly. The live
// adapter turns the ISO strings into numbers (migration Part 4).

export type ListStatus = "OPEN" | "CLAIMED" | "CLOSED";
export type CollectionOutcome = "PENDING" | "COLLECTED" | "CANNOT_COLLECT" | "RELEASED";
export type AttemptOutcome = "IN_PROGRESS" | "DELIVERED" | "FAILED";
export type ProofType = "PHOTO" | "SIGNATURE";
export type FailureReason = "CLIENT_NOT_HOME" | "WRONG_ADDRESS" | "CLIENT_REFUSED" | "UNABLE_TO_CONTACT" | "OTHER";
export type ProblemReason = "VEHICLE_FULL" | "PACKAGING_DAMAGED" | "GOODS_DAMAGED" | "OTHER";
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
  readyLists: number;
  inTransit: number;
  deliveredToday: number;
  pendingReturns: number;
  failedAttempts: number;
}

export interface ListPackage {
  id: string;
  qrCode: string;
  orderReference: string;
  /** The order status. */
  status: string;
  itemSummary: string;
  collectionOutcome: CollectionOutcome;
  cannotCollectReason: ProblemReason | null;
  holdReason: string | null;
}

export interface PickupListView {
  id: string;
  qrCode: string;
  status: ListStatus;
  createdAt: number;
  /** The user ID of the worker the list is assigned to. */
  assignedTo: string | null;
  claimedBy: string | null;
  claimedAt: number | null;
  /** Claimed, not closed, and no scan or problem for 30 minutes. */
  stale: boolean;
  packages: ListPackage[];
}

export interface TaskProduct {
  sku: string;
  name: string;
  quantity: number;
}

/** A package in the worker's custody. The delivery details are null unless the worker is responsible for it. */
export interface Task {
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
  returnPending: boolean;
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

export type FollowUp = "AWAITING_CLIENT_INSTRUCTION" | "AWAITING_ADMIN_APPROVAL" | "READY_FOR_REDELIVERY" | "CANCELLED" | "ON_HOLD";

export interface ReturnRecord {
  id: string;
  packageId: string;
  orderReference: string;
  reason: string;
  status: "AWAITING_WAREHOUSE" | "RECEIVED";
  createdAt: number;
  receivedAt: number | null;
  condition: "INTACT" | "DAMAGED" | null;
  awaitingInstruction: boolean;
  followUpStatus: FollowUp | null;
}

export interface Notice {
  id: string;
  type: string;
  message: string;
  createdAt: number;
  read: boolean;
}

export interface Review {
  id: string;
  type: "STALE_CLAIM" | "REPEATED_FAILURE" | "CLIENT_REMINDER" | "FINAL_REVIEW";
  title: string;
  reference: string;
  createdAt: number | null;
  message: string;
}

export interface RetainedSummary {
  packageId: string;
  orderReference: string;
  outcome: "DELIVERED" | "FAILED";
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
  staleClaimMinutes: number;
  reviewFailureCount: number;
  reminderDays: number;
  finalReviewDays: number;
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
  pickupLists: PickupListView[];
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
