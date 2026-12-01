// What the Delivery pages need on top of the Admin, Client and Warehouse sample world: which Delivery Worker each
// open pickup list is assigned to (the backend's Plan B assignment), when each claimed list last saw a scan, the
// proof saved with each delivery attempt (signature or photo), the notifications to Delivery Workers, the summaries
// kept after the retention period, the saved results of Delivery changes (one per request ID, so a retried change
// is never recorded twice), and the last proof retention check.
//
// It changes nothing the Client and Warehouse pages show: no order, package, list, return or event row changes,
// and no client gets a new notification. Every Delivery row points at rows the earlier worlds already have (the
// pickup lists of warehouseWorld.ts, the attempts and packages of the Admin seed). Sample data rules: MASTER 17.4,
// REDESIGN_BRIEF 3.6 (invented people and codes, no place names).

import type { Database } from "./store";
import type { DeliveryAttempt, Order } from "./types";
import type { ActionResult } from "../shared/lib/result";
import { parseTime, TIME } from "../shared/lib/format";

const { MINUTE, HOUR } = TIME;
const T = (text: string) => parseTime(text)!;
const SAMPLE_NOW = T("2026-11-12 09:14");

// ----- rows -------------------------------------------------------------------------------------------------

/** The Delivery Worker the system gave an open list to (pickup_list.assigned_to_delivery_user_id). */
export interface ListAssignment {
  pickupListID: number;
  assignedTo: string;
  assignedTime: number;
}

/** The last collection, problem or claim on a claimed list (pickup_list.delivery_last_activity_at). */
export interface ListActivity {
  pickupListID: number;
  time: number;
}

/** A signature or photo saved with one delivery attempt (delivery_proof). The picture is kept only while the
 * attempt is on the way in this stand-in; later rows keep the type and time, as the pages never show them again. */
export interface ProofRow {
  proofID: number;
  attemptID: number;
  type: "PHOTO" | "SIGNATURE";
  createdTime: number;
  /** A data address of the picture (the live backend serves it from /api/delivery/proofs/{id}). */
  image: string | null;
  usedForOutcome: boolean;
}

export type DeliveryNoticeType = "DELIVERED" | "DELIVERY_FAILED" | "GENERAL";

/** A notification to a Delivery Worker (the notification table, recipient = the worker). */
export interface DeliveryNotice {
  notificationID: number;
  recipient: string;
  type: DeliveryNoticeType;
  message: string;
  orderID: number | null;
  createdTime: number;
  isRead: boolean;
}

/** What is kept of an attempt after the 365-day retention period (delivery_retained_attempt). */
export interface RetainedSummary {
  attemptID: number;
  packageID: number;
  worker: string;
  outcome: "DELIVERED" | "FAILED";
  eventTime: number;
}

/** A saved Delivery change (delivery_operation_result): the same request ID answers with the saved result. */
export interface DeliveryCommand {
  key: string;
  payloadKey: string;
  result: ActionResult<unknown>;
}

export interface DeliveryRows {
  assignments: ListAssignment[];
  listActivity: ListActivity[];
  proofs: ProofRow[];
  notices: DeliveryNotice[];
  retained: RetainedSummary[];
  commands: DeliveryCommand[];
  /** The last run of the proof retention check (DeliveryRetentionStatus). */
  retentionCheck: { time: number; ok: boolean } | null;
  /** Test tools: the next Delivery change is saved, but its answer never reaches the page. */
  loseNextAnswer: boolean;
}

export function emptyDeliveryRows(): DeliveryRows {
  return { assignments: [], listActivity: [], proofs: [], notices: [], retained: [], commands: [], retentionCheck: null, loseNextAnswer: false };
}

// ----- the rules the API and the test tools share ---------------------------------------------------------------

/** Delivery Workers who can be given lists: active accounts of the role, in user ID order (the backend's tie-break). */
export function activeDrivers(db: Database): string[] {
  return db.users
    .filter((u) => u.role === "DELIVERY_WORKER" && u.accountStatus === "ACTIVE")
    .sort((a, b) => a.userID - b.userID)
    .map((u) => u.username);
}

/** The Delivery Worker who owns a list: whoever claimed it, else whoever it is assigned to. */
export function listOwner(db: Database, pickupListID: number): string | null {
  const list = db.warehouse.lists.find((l) => l.pickupListID === pickupListID);
  if (!list) return null;
  return list.claimedBy ?? db.delivery.assignments.find((a) => a.pickupListID === pickupListID)?.assignedTo ?? null;
}

/**
 * DeliveryPickupService.assignOpenLists: an open list nobody claimed goes to the active Delivery Worker with the
 * fewest lists that are not closed (ties to the lowest user ID). A list whose worker is no longer active is given
 * again. `skip` keeps a replacement list away from the worker who just closed its list, when another worker exists.
 */
export function assignOpenLists(db: Database, time: number, replacement: number | null = null, skip: string | null = null): void {
  const drivers = activeDrivers(db);
  const rows = db.delivery.assignments;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const list = db.warehouse.lists.find((l) => l.pickupListID === rows[i].pickupListID);
    if (list && list.status === "OPEN" && list.claimedBy === null && !drivers.includes(rows[i].assignedTo)) rows.splice(i, 1);
  }
  const pending = db.warehouse.lists
    .filter((l) => l.status === "OPEN" && l.claimedBy === null && !rows.some((a) => a.pickupListID === l.pickupListID))
    .sort((a, b) => a.createdTime - b.createdTime || a.pickupListID - b.pickupListID);
  if (pending.length === 0 || drivers.length === 0) return;
  const load = new Map(drivers.map((d) => [d, 0]));
  for (const list of db.warehouse.lists) {
    if (list.status === "CLOSED") continue;
    const owner = listOwner(db, list.pickupListID);
    if (owner && load.has(owner)) load.set(owner, load.get(owner)! + 1);
  }
  for (const list of pending) {
    const excluded = list.pickupListID === replacement && drivers.length > 1 ? skip : null;
    const choice = drivers.filter((d) => d !== excluded).sort((a, b) => load.get(a)! - load.get(b)! || drivers.indexOf(a) - drivers.indexOf(b))[0];
    rows.push({ pickupListID: list.pickupListID, assignedTo: choice, assignedTime: time });
    load.set(choice, load.get(choice)! + 1);
  }
}

/** The time of the last scan, problem or claim on a list. */
export function lastActivityOf(db: Database, pickupListID: number): number | null {
  const saved = db.delivery.listActivity.find((a) => a.pickupListID === pickupListID);
  if (saved) return saved.time;
  const list = db.warehouse.lists.find((l) => l.pickupListID === pickupListID);
  if (!list?.claimedTime) return null;
  const times = db.warehouse.listItems.filter((i) => i.pickupListID === pickupListID && i.outcomeTime !== null && i.outcome !== "RELEASED").map((i) => i.outcomeTime!);
  return Math.max(list.claimedTime, ...times);
}

export function touchList(db: Database, pickupListID: number, time: number): void {
  const saved = db.delivery.listActivity.find((a) => a.pickupListID === pickupListID);
  if (saved) saved.time = time;
  else db.delivery.listActivity.push({ pickupListID, time });
}

/** The words of the failure reasons, as the Admin seed and the Client tracking store them on an attempt. */
export const FAILURE_WORDS: Record<string, string> = {
  CLIENT_NOT_HOME: "Client not home",
  WRONG_ADDRESS: "Wrong address",
  CLIENT_REFUSED: "Client refused",
  UNABLE_TO_CONTACT: "Unable to contact client",
  OTHER: "Other",
};

// ----- sample pictures (drawn, so nothing real is shown) ------------------------------------------------------

/** A drawn stand-in for a doorstep photo: a parcel by a door, in the warm palette. */
export function samplePhoto(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#e8e5db"/><rect x="40" y="20" width="150" height="260" fill="#5f574f"/><rect x="52" y="34" width="126" height="246" fill="#8c8278"/><circle cx="160" cy="160" r="6" fill="#f0b47a"/><rect y="250" width="400" height="50" fill="#cdc7b8"/><rect x="210" y="170" width="130" height="95" rx="6" fill="#c8a27a"/><rect x="210" y="170" width="130" height="22" fill="#b58a5f"/><rect x="266" y="170" width="18" height="95" fill="#e9d6bd"/><rect x="226" y="208" width="44" height="28" fill="#ffffff"/><rect x="232" y="214" width="32" height="3" fill="#24201c"/><rect x="232" y="221" width="24" height="3" fill="#24201c"/><rect x="232" y="228" width="28" height="3" fill="#24201c"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// ----- the world --------------------------------------------------------------------------------------------

export function extendForDelivery(db: Database): Database {
  const rows = db.delivery;
  const orderOfID = (id: number): Order => db.orders.find((o) => o.orderID === id)!;

  // Assignments: a claimed list was assigned to its claimer when the warehouse made it; the open list 6 goes to the
  // worker with the fewest lists (dl_driver_01, by the lowest user ID), as the backend assigns it.
  for (const list of db.warehouse.lists) {
    if (list.claimedBy) rows.assignments.push({ pickupListID: list.pickupListID, assignedTo: list.claimedBy, assignedTime: list.createdTime });
  }
  assignOpenLists(db, T("2026-11-12 08:32"));

  // Last activity of each claimed list: its claim, then each collection or problem recorded on it.
  for (const list of db.warehouse.lists) {
    const time = lastActivityOf(db, list.pickupListID);
    if (time !== null) rows.listActivity.push({ pickupListID: list.pickupListID, time });
  }

  // Proof of every delivered attempt: a signature, a photo, or both, saved a few minutes before the outcome.
  let proofID = 1;
  const delivered = db.attempts.filter((a) => a.outcome === "DELIVERED" && a.endedTime !== null).sort((a, b) => a.attemptID - b.attemptID);
  for (const a of delivered) {
    const kinds: ProofRow["type"][] = a.attemptID % 5 === 0 ? ["SIGNATURE", "PHOTO"] : a.attemptID % 2 === 0 ? ["PHOTO"] : ["SIGNATURE"];
    kinds.forEach((type, index) => {
      rows.proofs.push({ proofID: proofID++, attemptID: a.attemptID, type, createdTime: a.endedTime! - (2 - index) * MINUTE, image: null, usedForOutcome: true });
    });
  }
  // dl_driver_01 already took a photo at the door of order ORD-10247 (K9), but has not recorded the outcome yet.
  const k9 = db.orders.find((o) => o.createdTime === T("2026-11-11 15:45"));
  const k9Attempt = k9 ? db.attempts.find((a) => a.orderID === k9.orderID && a.endedTime === null) : undefined;
  if (k9Attempt) rows.proofs.push({ proofID: proofID++, attemptID: k9Attempt.attemptID, type: "PHOTO", createdTime: T("2026-11-12 08:41"), image: samplePhoto(), usedForOutcome: false });
  db.nextID.proof = proofID;

  // Notifications to Delivery Workers: the backend tells the worker every outcome it records (DeliveryAttemptService
  // notifyUsers), and an Admin's reassignment of a delivery. Notices of the last 36 hours are unread.
  let noticeID = 7001;
  const notices: Omit<DeliveryNotice, "notificationID">[] = [];
  const ended: DeliveryAttempt[] = db.attempts.filter((a) => a.endedTime !== null && a.outcome !== null);
  for (const a of ended) {
    const o = orderOfID(a.orderID);
    const failed = a.outcome === "FAILED";
    notices.push({
      recipient: a.workerUsername,
      type: failed ? "DELIVERY_FAILED" : "DELIVERED",
      message: failed ? `The failed delivery of order ${o.orderReference} is saved: ${(a.reason ?? "Other").toLowerCase()}.` : `The delivery of order ${o.orderReference} is completed.`,
      orderID: o.orderID,
      createdTime: a.endedTime!,
      isRead: a.endedTime! < SAMPLE_NOW - 36 * HOUR,
    });
  }
  for (const pkg of db.packages) {
    if (!pkg.lastReassignedTime || !pkg.heldBy || !pkg.responsibleWorker || pkg.responsibleWorker === pkg.heldBy) continue;
    const o = orderOfID(pkg.orderID);
    notices.push({
      recipient: pkg.heldBy,
      type: "GENERAL",
      message: `An Admin moved the delivery of order ${o.orderReference} to ${pkg.responsibleWorker}. Keep package ${pkg.packageCode} safe until the Admin tells you how it changes hands.`,
      orderID: o.orderID,
      createdTime: pkg.lastReassignedTime,
      isRead: pkg.lastReassignedTime < SAMPLE_NOW - 36 * HOUR,
    });
  }
  notices.sort((a, b) => a.createdTime - b.createdTime);
  rows.notices = notices.map((n) => ({ ...n, notificationID: noticeID++ }));
  db.nextID.deliveryNotice = noticeID;

  // The nightly retention check ran this morning, with the log cleanup.
  rows.retentionCheck = { time: T("2026-11-12 03:05"), ok: true };
  return db;
}

/**
 * Why a package cannot go on a new pickup list now, or null when it can (the readiness rule of
 * DeliveryPickupService.createList, the same rule as the Warehouse pages use for their lists).
 */
export function notReadyForList(db: Database, packageID: number): string | null {
  const pkg = db.packages.find((p) => p.packageID === packageID);
  if (!pkg) return "Package not found.";
  const o = db.orders.find((x) => x.orderID === pkg.orderID)!;
  if (o.orderStatus !== "READY_FOR_PICKUP" && o.orderStatus !== "READY_FOR_REDELIVERY") return `Order ${o.orderReference} is not ready for pickup.`;
  if (pkg.location !== "WAREHOUSE" || pkg.heldBy !== null) return `Package ${pkg.packageCode} is not in the warehouse.`;
  if (db.shortageCases.some((c) => c.orderID === o.orderID && (c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK"))) return `A shortage case of order ${o.orderReference} waits for an Admin decision.`;
  if (db.warehouse.returns.some((r) => r.packageID === pkg.packageID && r.status === "AWAITING_WAREHOUSE")) return `Package ${pkg.packageCode} waits for its return check.`;
  const active = db.warehouse.listItems.some(
    (i) => i.packageID === pkg.packageID && (i.outcome === "PENDING" || i.outcome === "CANNOT_COLLECT") && db.warehouse.lists.some((l) => l.pickupListID === i.pickupListID && l.status !== "CLOSED"),
  );
  if (active) return `Package ${pkg.packageCode} is still on an active pickup list.`;
  return null;
}

/**
 * The hold of a package (delivery_package.delivery_hold_reason): a collection problem other than "Vehicle full"
 * blocks the package until the warehouse settles it (releases it or reports a shortage, PROJECT_DETAILS 9.2).
 */
export function holdReasonOf(db: Database, packageID: number): string | null {
  const item = db.warehouse.listItems
    .filter((i) => i.packageID === packageID && i.cannotCollectReason !== null && i.cannotCollectReason !== "VEHICLE_FULL" && i.settledTime === null && i.outcome !== "COLLECTED")
    .sort((a, b) => (b.outcomeTime ?? 0) - (a.outcomeTime ?? 0))[0];
  return item?.cannotCollectReason ?? null;
}
