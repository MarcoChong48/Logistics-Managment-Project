// The words of the Delivery pages (MASTER 13 and 19.4) and what the pages work out from the workspace: the phase
// of each package with the worker, the counters of the menu, today's progress and the one next step.

import type { StatusLook } from "../../shared/lib/status";
import { statusLook } from "../../shared/lib/status";
import { displayCode } from "../../shared/lib/privacy";
import { DELIVERY_LIVE } from "../../shared/liveMode";
import type { PickupListView, ProblemReason, ProofType, Task, Workspace } from "../api/types";

/** The failure reasons of a delivery attempt (backend codes), in the order of the reason select. */
export const FAILURE_WORDS: Record<string, string> = {
  CLIENT_NOT_HOME: "Client not home",
  WRONG_ADDRESS: "Wrong address",
  CLIENT_REFUSED: "Client refused",
  UNABLE_TO_CONTACT: "Unable to contact client",
  OTHER: "Other",
  // An older reason of the sample world (the Client calls it "The delivery location could not be accessed.")
  ACCESS_RESTRICTED: "Access code needed",
};

export const FAILURE_OPTIONS = ["CLIENT_NOT_HOME", "WRONG_ADDRESS", "CLIENT_REFUSED", "UNABLE_TO_CONTACT", "OTHER"] as const;
export const PICKUP_UNAVAILABLE = "Pickup actions are pending integration.";
export const ATTEMPTS_UNAVAILABLE = "Delivery actions are pending integration.";
export const RETURNS_UNAVAILABLE = "Return actions are pending integration.";
export const PROOFS_UNAVAILABLE = "Saving proof is pending integration.";

/** What the client is told for each reason (the standard words, never the worker's note; Client 19.2). */
export const CLIENT_WORDS: Record<string, string> = {
  CLIENT_NOT_HOME: "The recipient was unavailable.",
  WRONG_ADDRESS: "The address could not be located.",
  CLIENT_REFUSED: "The delivery was declined at the address.",
  UNABLE_TO_CONTACT: "The recipient could not be contacted.",
  OTHER: "The delivery could not be completed.",
};

/** The collection problem reasons (MASTER 19.3 words) and what happens to the package (PROJECT_DETAILS 9.2). */
export const PROBLEM_WORDS: Record<ProblemReason, string> = {
  VEHICLE_FULL: "Vehicle full",
  PACKAGING_DAMAGED: "Packaging damaged",
  GOODS_DAMAGED: "Goods damaged or missing",
  OTHER: "Other",
};

export const PROBLEM_HELP: Record<ProblemReason, string> = {
  VEHICLE_FULL: "The package stays in the warehouse and goes on another list.",
  PACKAGING_DAMAGED: "Nobody collects it until the warehouse repacks it.",
  GOODS_DAMAGED: "The warehouse checks the goods and an Admin decides what happens next.",
  OTHER: "Say what happened in the note. The warehouse reviews it.",
};

export const proofWords = (type: ProofType | string) => (type === "PHOTO" ? "Photo" : "Signature");

/** "Pickup list 6": the name of a list in every sentence (its raw PL- code stays out of the pages). */
export const listName = (id: string | number) => `Pickup list ${id}`;

/** A pickup list's badge: "Open" waits (MASTER 19.3 and 19.4), the other words as in Section 4. */
export function listLook(status: string): StatusLook {
  return status === "OPEN" ? { label: "Open", family: "waiting" } : statusLook(status);
}

export type Phase = "start" | "road" | "failed" | "back" | "reassigned";

/** Where a package with the worker stands, for its badge, filter and step. */
export function phaseOf(task: Task, attemptsEnabled = true): Phase {
  if (task.returnPending) return "back";
  if (attemptsEnabled && !task.canStart && !task.canDeliver && !task.canFail && !task.canReturn) return "reassigned";
  if (task.status === "SHIPPED") return "start";
  if (task.status === "OUT_FOR_DELIVERY") return "road";
  return "failed";
}

/** The badge word of a package with the worker: its order status, or "On the way back" once its return is reported. */
export const taskWord = (task: Task) => (task.returnPending ? "AWAITING_WAREHOUSE" : task.status);

const PHASE_ORDER: Record<Phase, number> = { road: 0, start: 1, failed: 2, back: 3, reassigned: 4 };

/** Packages that wait for the worker first: on the way, then to start, then failed, then on the way back. */
export function sortTasks(tasks: Task[], workspace: Workspace): Task[] {
  const started = (task: Task) => workspace.attempts.find((a) => a.id === task.activeAttemptId)?.startedAt ?? Number.MAX_SAFE_INTEGER;
  const rank = (task: Task) => PHASE_ORDER[phaseOf(task, workspace.capabilities.attempts)];
  return tasks.slice().sort((a, b) => rank(a) - rank(b) || started(a) - started(b) || a.orderReference.localeCompare(b.orderReference));
}

/** Packages that still wait for collection on a claimed list. */
export const waitingOn = (list: PickupListView) => list.packages.filter((p) => p.collectionOutcome === "PENDING").length;
export const collectedOn = (list: PickupListView) => list.packages.filter((p) => p.collectionOutcome === "COLLECTED").length;

export interface Counts {
  /** Lists to claim, plus packages to collect on claimed lists. */
  pickup: number;
  listsToClaim: number;
  packagesToCollect: number;
  /** Packages to start or to record. */
  deliveries: number;
  toStart: number;
  onTheWay: number;
  /** Failed deliveries to report, plus reported returns still with the worker. */
  returns: number;
  toReport: number;
  toBringBack: number;
  deliveredToday: number;
  failedToday: number;
  /** Packages with the worker that are still to deliver (to start or on the way; not returned, not reassigned). */
  stillToGo: number;
  /** Every package in the worker's custody ("with you"), the moved and returned ones too. */
  withYou: number;
  /** Packages with the worker whose delivery an Admin moved to another worker. */
  moved: number;
  unread: number;
  reviews: number;
}

export function countsOf(workspace: Workspace, startOfDay: number): Counts {
  const lists = workspace.pickupLists;
  const listsToClaim = lists.filter((l) => l.status === "OPEN").length;
  const packagesToCollect = lists.filter((l) => l.status === "CLAIMED").reduce((sum, l) => sum + waitingOn(l), 0);
  const tasks = workspace.tasks;
  const phases = tasks.map((task) => phaseOf(task, workspace.capabilities.attempts));
  const toStart = tasks.filter((t) => t.canStart).length;
  const onTheWay = tasks.filter((t) => t.canDeliver).length;
  const toReport = tasks.filter((t) => t.status === "DELIVERY_FAILED" && t.canReturn).length;
  const toBringBack = tasks.filter((t) => t.returnPending).length;
  const ended = workspace.attempts.filter((a) => a.endedAt !== null && a.endedAt >= startOfDay);
  return {
    pickup: listsToClaim + packagesToCollect,
    listsToClaim,
    packagesToCollect,
    deliveries: toStart + onTheWay,
    toStart,
    onTheWay,
    returns: toReport + toBringBack,
    toReport,
    toBringBack,
    deliveredToday: ended.filter((a) => a.outcome === "DELIVERED").length,
    failedToday: ended.filter((a) => a.outcome === "FAILED").length,
    stillToGo: phases.filter((phase) => phase === "start" || phase === "road").length,
    withYou: tasks.length,
    moved: phases.filter((phase) => phase === "reassigned").length,
    unread: workspace.notifications.filter((n) => !n.read).length,
    reviews: workspace.reviewQueue.length,
  };
}

export type NextStep =
  | { kind: "record"; task: Task; since: number | null }
  | { kind: "start"; task: Task }
  | { kind: "collect"; list: PickupListView }
  | { kind: "close"; list: PickupListView }
  | { kind: "claim"; list: PickupListView }
  | { kind: "return"; task: Task }
  | { kind: "clear" };

/** The worker's one next step, in the order of the round (MASTER 19.4, Next step card). */
export function nextStepOf(workspace: Workspace): NextStep {
  const sorted = sortTasks(workspace.tasks, workspace);
  const road = sorted.find((t) => t.canDeliver);
  if (road) return { kind: "record", task: road, since: workspace.attempts.find((a) => a.id === road.activeAttemptId)?.startedAt ?? null };
  const start = sorted.find((t) => t.canStart);
  if (start) return { kind: "start", task: start };
  const pickupLists = workspace.capabilities.pickup ? workspace.pickupLists : [];
  const collecting = pickupLists.filter((l) => l.status === "CLAIMED" && waitingOn(l) > 0).sort((a, b) => (a.claimedAt ?? 0) - (b.claimedAt ?? 0))[0];
  if (collecting) return { kind: "collect", list: collecting };
  const done = pickupLists.filter((l) => l.status === "CLAIMED" && waitingOn(l) === 0).sort((a, b) => (a.claimedAt ?? 0) - (b.claimedAt ?? 0))[0];
  if (done) return { kind: "close", list: done };
  const claim = pickupLists.filter((l) => l.status === "OPEN").sort((a, b) => a.createdAt - b.createdAt)[0];
  if (claim) return { kind: "claim", list: claim };
  const failed = sorted.find((t) => t.status === "DELIVERY_FAILED" && t.canReturn);
  if (failed) return { kind: "return", task: failed };
  return { kind: "clear" };
}

/** Delivery details as lines (the saved address keeps its line breaks). */
export const addressLines = (address: string | null) => (address ?? "").split(/\n+/).map((line) => line.trim()).filter(Boolean);

/** The phone number for a tel: link (digits and a leading +). */
export const dialable = (phone: string | null) => (phone ?? "").replace(/[^+\d]/g, "");

export interface ReviewLine {
  title: string;
  flag: { label: string; family: "waiting" };
  text: string;
  to: string;
  /** The words of the link to the list or order ("Open pickup list 1", "Open order ORD-10222"). */
  linkLabel: string;
}

/** A review of the queue in the Delivery pages' words (the backend's titles and place-holder messages are not shown). */
export function reviewLine(review: Workspace["reviewQueue"][number], workspace: Workspace): ReviewLine {
  switch (review.type) {
    case "STALE_CLAIM": {
      const list = workspace.pickupLists.find((l) => l.qrCode === review.reference);
      const name = list ? listName(list.id) : "A pickup list";
      return { title: `${name}: no scan for 30 minutes`, flag: { label: "No scan for 30 min", family: "waiting" }, text: "A Warehouse Worker or an Admin reviews the list before its uncollected packages are released. Close it when you have taken what you can.", to: list ? `/delivery/pickup/${list.id}` : "/delivery/pickup", linkLabel: list ? `Open ${name.toLowerCase()}` : "Open pickup" };
    }
    case "REPEATED_FAILURE":
      return { title: `Order ${review.reference} failed twice`, flag: { label: "Review", family: "waiting" }, text: "An Admin reviews this delivery before it is tried again.", to: `/delivery/deliveries/${review.reference}`, linkLabel: `Open order ${review.reference}` };
    case "FINAL_REVIEW":
      return { title: `Order ${review.reference}: no answer from the client for 7 days`, flag: { label: "Final review", family: "waiting" }, text: "An Admin decides what happens to the returned package. Nothing to do for you.", to: `/delivery/deliveries/${review.reference}`, linkLabel: `Open order ${review.reference}` };
    default:
      return { title: `Order ${review.reference}: no answer from the client for 3 days`, flag: { label: "Reminder due", family: "waiting" }, text: "An Admin reminds the client to choose redelivery or cancellation. Nothing to do for you.", to: `/delivery/deliveries/${review.reference}`, linkLabel: `Open order ${review.reference}` };
  }
}

/** True for a text that is an order or package code: the only search words a page may keep in its address. */
export const isCodeSearch = (text: string) => /^(?:ORD|PKG|TEST)-[A-Z0-9-]+$/i.test(text.trim());

const PACKAGE_UUID = /^ORD-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-PACKAGE$/i;

export const displayDeliveryCode = (code: string) => PACKAGE_UUID.test(code) ? code : displayCode(code);

/** A list code or package code as typed: the backend compares stored codes exactly. */
export function normaliseCode(code: string): string {
  const text = code.trim().slice(0, 160);
  if (/^pl-/i.test(text)) return `PL-${text.slice(3).toLowerCase()}`;
  const uuid = DELIVERY_LIVE ? PACKAGE_UUID.exec(text)?.[1] : undefined;
  if (uuid) return `ORD-${uuid.toLowerCase()}-PACKAGE`;
  if (/^(pkg|ord|test)-/i.test(text)) return text.toUpperCase();
  return text;
}

/** The lines of an item summary ("2 × Gel pens, black, 1 × Mug"): a product name may hold commas, a new line starts at "N ×". */
export const itemLines = (summary: string) => summary.split(/,\s(?=\d+\s×\s)/).map((line) => line.trim()).filter(Boolean);
