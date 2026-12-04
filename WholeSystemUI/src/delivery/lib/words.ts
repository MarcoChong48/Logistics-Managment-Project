// The words of the Delivery pages (MASTER 13 and 19.4) and what the pages work out from the workspace: what each package needs,
// the counters of the menu, today's progress and the one next step.

import { DELIVERY_LIVE } from "../../shared/liveMode";
import type { CollectPackage, ProofType, ReturnRecord, Task, Workspace } from "../api/types";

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
export const COLLECT_UNAVAILABLE = "Collecting packages is pending integration.";
export const ATTEMPTS_UNAVAILABLE = "Delivery actions are pending integration.";
export const RETURNS_UNAVAILABLE = "Handing packages back is pending integration.";
export const PROOFS_UNAVAILABLE = "Saving proof is pending integration.";

/** What the client is told for each reason (the standard words, never the worker's note; Client 19.2). */
export const CLIENT_WORDS: Record<string, string> = {
  CLIENT_NOT_HOME: "The recipient was unavailable.",
  WRONG_ADDRESS: "The address could not be located.",
  CLIENT_REFUSED: "The delivery was declined at the address.",
  UNABLE_TO_CONTACT: "The recipient could not be contacted.",
  OTHER: "The delivery could not be completed.",
};

export const proofWords = (type: ProofType | string) => (type === "PHOTO" ? "Photo" : "Signature");

/** An Admin moved this delivery to another worker, so its details are with them and the package goes back to the warehouse. */
export const isMoved = (task: Task) => task.recipientName === null;

export type Phase = "start" | "road" | "failed" | "moved";

/** Where a package with the worker stands, for its filter and its step. */
export function phaseOf(task: Task): Phase {
  if (isMoved(task)) return "moved";
  if (task.status === "SHIPPED") return "start";
  return task.status === "OUT_FOR_DELIVERY" ? "road" : "failed";
}

/** A failed or moved delivery that the worker should hand back. A package to start can go back too, when something is wrong with it. */
export const mustGoBack = (task: Task) => task.canReturn && phaseOf(task) !== "start";

const PHASE_ORDER: Record<Phase, number> = { road: 0, start: 1, failed: 2, moved: 3 };

/** Packages that wait for the worker first: on the way, then to start, then failed, then moved. */
export function sortTasks(workspace: Workspace): Task[] {
  const started = (task: Task) => workspace.attempts.find((a) => a.id === task.activeAttemptId)?.startedAt ?? Number.MAX_SAFE_INTEGER;
  return workspace.tasks.slice().sort((a, b) => PHASE_ORDER[phaseOf(a)] - PHASE_ORDER[phaseOf(b)] || started(a) - started(b) || a.orderReference.localeCompare(b.orderReference));
}

/** The badge of a return. The package of a cancelled order only has to come back. */
export function returnWord(r: ReturnRecord): string {
  if (r.status === "AWAITING_WAREHOUSE") return r.bringBack ? "CANCELLED" : "AWAITING_WAREHOUSE";
  return r.status === "CLOSED" ? "CLOSED" : (r.result ?? "RECEIVED");
}

/** True when the package had to come back because an Admin cancelled its order; the worker did not hand it back. */
export const isCancelled = (r: ReturnRecord) => r.recordedByAdmin && (r.bringBack || r.result === "CANCELLED");

/** What a finished return means for the worker. */
export const RETURN_WORDS: Record<string, string> = {
  READY_FOR_REDELIVERY: "The Warehouse checked the package: all items are good.",
  RETURN_DAMAGED: "The Warehouse checked the package: items are broken or missing.",
  CANCELLED: "The Warehouse checked the package. The order stays cancelled.",
  RECEIVED: "The Warehouse received the package.",
  CLOSED: "An Admin closed this return.",
};

/** Packages that were handed back or must come back, and that the Warehouse has not checked yet. They are still with the worker. */
export const onTheWayBack = (workspace: Workspace): ReturnRecord[] => workspace.returns.filter((r) => r.status === "AWAITING_WAREHOUSE").sort((a, b) => a.createdAt - b.createdAt);

export interface Counts {
  toCollect: number;
  /** Packages with the worker that wait for a step: to start, to record or to hand back. */
  deliveries: number;
  toStart: number;
  onTheWay: number;
  toHandBack: number;
  /** Packages to bring to the warehouse. */
  returns: number;
  deliveredToday: number;
  failedToday: number;
  /** Packages with the worker that are still to deliver (to start or on the way). */
  stillToGo: number;
  /** Every package in the worker's custody ("with you"), the ones on their way back too. */
  withYou: number;
  /** Packages with the worker whose delivery an Admin moved to another worker. */
  moved: number;
  unread: number;
  reviews: number;
}

export function countsOf(workspace: Workspace, startOfDay: number): Counts {
  const { tasks } = workspace;
  const toStart = tasks.filter((t) => t.canStart).length;
  const onTheWay = tasks.filter((t) => t.canDeliver).length;
  const toHandBack = tasks.filter(mustGoBack).length;
  const returns = onTheWayBack(workspace).length;
  const ended = workspace.attempts.filter((a) => a.endedAt !== null && a.endedAt >= startOfDay);
  const phases = tasks.map(phaseOf);
  return {
    toCollect: workspace.toCollect.length,
    deliveries: toStart + onTheWay + toHandBack,
    toStart,
    onTheWay,
    toHandBack,
    returns,
    deliveredToday: ended.filter((a) => a.outcome === "DELIVERED").length,
    failedToday: ended.filter((a) => a.outcome === "FAILED").length,
    stillToGo: phases.filter((phase) => phase === "start" || phase === "road").length,
    withYou: tasks.length + returns,
    moved: phases.filter((phase) => phase === "moved").length,
    unread: workspace.notifications.filter((n) => !n.read).length,
    reviews: workspace.reviewQueue.length,
  };
}

/** The packages of one trip to the warehouse: those that wait there, and those that the worker collected and has not started. */
export function collectionOf(workspace: Workspace): { waiting: CollectPackage[]; collected: Task[] } {
  return { waiting: workspace.toCollect, collected: workspace.tasks.filter((t) => t.status === "SHIPPED") };
}

export type NextStep =
  | { kind: "record"; task: Task; since: number | null }
  | { kind: "start" | "handBack"; task: Task }
  | { kind: "collect" | "bring" | "clear" };

/** The worker's one next step, in the order of the round (MASTER 19.4, Next step card). */
export function nextStepOf(workspace: Workspace): NextStep {
  const tasks = sortTasks(workspace);
  const road = tasks.find((t) => t.canDeliver);
  if (road) return { kind: "record", task: road, since: workspace.attempts.find((a) => a.id === road.activeAttemptId)?.startedAt ?? null };
  const start = tasks.find((t) => t.canStart);
  const toCollect = workspace.capabilities.pickup && workspace.toCollect.length > 0;
  // Somebody who collected a package and has not driven off since is still at the shelf.
  const loaded = Math.max(...tasks.filter((t) => t.canStart).map((t) => t.collectedAt));
  if (start && toCollect && !workspace.attempts.some((a) => a.startedAt >= loaded)) return { kind: "collect" };
  if (start) return { kind: "start", task: start };
  const back = tasks.find(mustGoBack);
  if (back) return { kind: "handBack", task: back };
  if (toCollect) return { kind: "collect" };
  return { kind: onTheWayBack(workspace).length > 0 ? "bring" : "clear" };
}

/** The number on the box of an order. It names the package everywhere, because the order references of the live system are long. */
export function packageIDOf(workspace: Workspace, reference: string): string | undefined {
  const isIt = (row: { orderReference: string }) => row.orderReference === reference;
  return [...workspace.tasks, ...workspace.toCollect].find(isIt)?.id ?? [...workspace.attempts, ...workspace.returns, ...workspace.retainedSummaries].find(isIt)?.packageId;
}

/** "package 230", "packages 221 and 224", "packages 221, 224 and 236": the boxes by their numbers. */
export function packageNames(ids: string[]): string {
  if (ids.length < 2) return `package ${ids[0] ?? ""}`;
  return `packages ${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`;
}

/** Delivery details as lines (the saved address keeps its line breaks). */
export const addressLines = (address: string | null) => (address ?? "").split(/\n+/).map((line) => line.trim()).filter(Boolean);

/** The phone number for a tel: link (digits and a leading +). */
export const dialable = (phone: string | null) => (phone ?? "").replace(/[^+\d]/g, "");

/** True for a text that is an order or package code: the only search words a page may keep in its address. */
export const isCodeSearch = (text: string) => /^(?:ORD|PKG|TEST)-[A-Z0-9-]+$/i.test(text.trim());

const PACKAGE_UUID = /^ORD-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-PACKAGE$/i;

/** A package ID or package code as typed: the backend compares stored codes exactly. */
export function normaliseCode(code: string): string {
  const text = code.trim().slice(0, 160);
  const uuid = DELIVERY_LIVE ? PACKAGE_UUID.exec(text)?.[1] : undefined;
  if (uuid) return `ORD-${uuid.toLowerCase()}-PACKAGE`;
  return /^(pkg|ord|test)-/i.test(text) ? text.toUpperCase() : text;
}

/** The lines of an item summary ("2 × Gel pens, black, 1 × Mug"): a product name may hold commas, a new line starts at "N ×". */
export const itemLines = (summary: string) => summary.split(/,\s(?=\d+\s×\s)/).map((line) => line.trim()).filter(Boolean);
