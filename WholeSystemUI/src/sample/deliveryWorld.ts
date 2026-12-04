// What the Delivery pages need on top of the Admin, Client and Warehouse sample world: the proof saved with each
// delivery attempt (signature or photo), the notifications to Delivery Workers, the summaries kept after the
// retention period, the saved results of Delivery changes (one per request ID, so a retried change is never
// recorded twice), and the last proof retention check. Who collects each package is in fulfilment.ts.
//
// It changes nothing the Client and Warehouse pages show: no order, package, return or event row changes, and no
// client gets a new notification. Every Delivery row points at rows the earlier worlds already have. Sample data
// rules: MASTER 17.4, REDESIGN_BRIEF 3.6 (invented people and codes, no place names).

import type { Database } from "./store";
import type { DeliveryAttempt, Order } from "./types";
import type { ActionResult } from "../shared/lib/result";
import { parseTime, TIME } from "../shared/lib/format";

const { MINUTE, HOUR } = TIME;
const T = (text: string) => parseTime(text)!;
const SAMPLE_NOW = T("2026-11-12 09:14");

// ----- rows -------------------------------------------------------------------------------------------------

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

export type DeliveryNoticeType =
  | "DELIVERED"
  | "DELIVERY_FAILED"
  | "WORKER_DELIVERY_ASSIGNED"
  | "WORKER_DELIVERY_REMOVED"
  | "WORKER_PACKAGE_TO_COLLECT"
  | "WORKER_PACKAGE_MOVED"
  | "WORKER_PACKAGE_WITH_YOU"
  | "WORKER_BRING_BACK"
  | "WORKER_ORDER_CHANGED";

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
  outcome: "DELIVERED" | "FAILED" | "STOPPED";
  eventTime: number;
}

/** A saved Delivery change (delivery_operation_result): the same request ID answers with the saved result. */
export interface DeliveryCommand {
  key: string;
  payloadKey: string;
  result: ActionResult<unknown>;
}

export interface DeliveryRows {
  proofs: ProofRow[];
  notices: DeliveryNotice[];
  retained: RetainedSummary[];
  commands: DeliveryCommand[];
  /** The last run of the proof retention check (DeliveryRetentionStatus). */
  retentionCheck: { time: number; ok: boolean } | null;
  /** Test tools: the next Delivery change is saved, but its answer never reaches the page. */
  loseNextAnswer: boolean;
  /** Test tools: what an Admin does while the worker presses the next button on an open page. */
  beforeNextChange: (() => void) | null;
}

export function emptyDeliveryRows(): DeliveryRows {
  return { proofs: [], notices: [], retained: [], commands: [], retentionCheck: null, loseNextAnswer: false, beforeNextChange: null };
}

// ----- the rules the API and the test tools share ---------------------------------------------------------------

/** Delivery Workers who can be given packages: active accounts of the role, in user ID order (the backend's tie-break). */
export function activeDrivers(db: Database): string[] {
  return db.users
    .filter((u) => u.role === "DELIVERY_WORKER" && u.accountStatus === "ACTIVE")
    .sort((a, b) => a.userID - b.userID)
    .map((u) => u.username);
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
    const told = { orderID: o.orderID, createdTime: pkg.lastReassignedTime, isRead: pkg.lastReassignedTime < SAMPLE_NOW - 36 * HOUR };
    notices.push(
      { ...told, recipient: pkg.heldBy, type: "WORKER_DELIVERY_REMOVED", message: `Delivery of order ${o.orderReference} was moved to another worker by an Admin. Please return the package to the warehouse.` },
      { ...told, recipient: pkg.responsibleWorker, type: "WORKER_DELIVERY_ASSIGNED", message: `Delivery of order ${o.orderReference} was assigned to you by an Admin. Collect the package from the warehouse after it has been returned.` },
    );
  }
  notices.sort((a, b) => a.createdTime - b.createdTime);
  rows.notices = notices.map((n) => ({ ...n, notificationID: noticeID++ }));
  db.nextID.deliveryNotice = noticeID;

  // The nightly retention check ran this morning, with the log cleanup.
  rows.retentionCheck = { time: T("2026-11-12 03:05"), ok: true };
  return db;
}
