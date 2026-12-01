// What the Warehouse pages need on top of the Admin and Client sample world: the full rows of the pickup lists
// (who made them, their QR code, the packages on them and each package's collection outcome), the return
// receipts (packages a Delivery Worker brings back and the warehouse's check of them), the stock changes the
// warehouse records, the notifications to warehouse workers, and the saved picking commands (one per request
// ID, so a retried scan is never counted twice).
//
// It changes nothing the Client pages show: no order changes its status, items, payment or events, and no
// client gets a new notification. The one return that waits for the warehouse is reported for a shipped
// package (the client still sees "Shipped" until the warehouse receives it). Sample data rules: MASTER 17.4,
// REDESIGN_BRIEF 3.6 (invented people and codes, no place names).

import type { Database } from "./store";
import type { DeliveryPackage, Order } from "./types";
import { parseTime, TIME } from "../shared/lib/format";
import type { ActionResult } from "../shared/lib/result";

const { MINUTE } = TIME;

// ----- rows -------------------------------------------------------------------------------------------------

export type CannotCollectReason = "VEHICLE_FULL" | "PACKAGING_DAMAGED" | "GOODS_DAMAGED" | "OTHER";
export type CollectionOutcome = "PENDING" | "COLLECTED" | "CANNOT_COLLECT" | "RELEASED";

/** The full row of a pickup list (pickup_list): the base row of store.ts holds only its id, owner and status. */
export interface PickupListRow {
  pickupListID: number;
  /** The code its QR holds; the live backend makes "PL-" and a UUID. */
  listCode: string;
  createdBy: string;
  createdTime: number;
  status: "OPEN" | "CLAIMED" | "CLOSED";
  claimedBy: string | null;
  claimedTime: number | null;
  closedTime: number | null;
}

/** One package on a pickup list (pickup_list_item) and what happened to it at collection. */
export interface PickupListItem {
  pickupListID: number;
  packageID: number;
  outcome: CollectionOutcome;
  outcomeTime: number | null;
  outcomeBy: string | null;
  cannotCollectReason: CannotCollectReason | null;
  note: string | null;
  /** Who released the package for a new list, or reported its shortage (a collection problem settled). */
  settledBy: string | null;
  settledTime: number | null;
}

export interface ReturnLineCheck {
  productID: number;
  expected: number;
  received: number;
  damaged: number;
}

/** A package a Delivery Worker brings back (delivery_return_receipt) and the warehouse's check of it. */
export interface ReturnReceipt {
  returnID: number;
  packageID: number;
  orderID: number;
  reportedBy: string;
  reportedTime: number;
  reason: string;
  /** True when the return follows a failed delivery attempt; false for a return before any attempt. */
  failedAttempt: boolean;
  status: "AWAITING_WAREHOUSE" | "RECEIVED";
  receivedBy: string | null;
  receivedTime: number | null;
  lines: ReturnLineCheck[] | null;
  packaging: "INTACT" | "DAMAGED" | null;
  note: string | null;
  discrepancy: boolean;
}

/** A change of a product's physical stock that the warehouse recorded. */
export interface StockMove {
  moveID: number;
  productID: number;
  kind: "RESTOCK" | "COUNT" | "RETURN";
  before: number;
  after: number;
  by: string;
  time: number;
  note: string | null;
}

export type WorkerNoticeType = "WORKER_PICKING_TASK_ASSIGNED" | "WORKER_PICKING_TASK_REMOVED" | "WORKER_SHORTAGE_DECIDED";

/** A notification to a warehouse worker (the notification table, recipient = the worker). */
export interface WorkerNotice {
  notificationID: number;
  recipient: string;
  type: WorkerNoticeType;
  message: string;
  orderID: number | null;
  createdTime: number;
  isRead: boolean;
}

/** A saved picking change (warehouse_picking_command): the same request ID answers with the saved result. */
export interface PickingCommand {
  orderID: number;
  worker: string;
  requestId: string;
  payloadKey: string;
  result: ActionResult<unknown>;
}

export interface WarehouseRows {
  lists: PickupListRow[];
  listItems: PickupListItem[];
  returns: ReturnReceipt[];
  stockMoves: StockMove[];
  notices: WorkerNotice[];
  commands: PickingCommand[];
}

// ----- helpers ----------------------------------------------------------------------------------------------

function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A list code in the backend's form ("PL-" and a UUID), the same for the same list number on every load. */
export function listCodeFor(listID: number): string {
  const r = makeRandom(7700 + listID);
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join("");
  return `PL-${hex(8)}-${hex(4)}-4${hex(3)}-${"89ab"[Math.floor(r() * 4)]}${hex(3)}-${hex(12)}`;
}

const T = (text: string) => parseTime(text)!;

export const WORKER_NOTICE_TITLE: Record<WorkerNoticeType, string> = {
  WORKER_PICKING_TASK_ASSIGNED: "Task assigned to you",
  WORKER_PICKING_TASK_REMOVED: "Task moved to another worker",
  WORKER_SHORTAGE_DECIDED: "Shortage case decided",
};

/** The messages of the backend's SharedNotificationType, and the stand-in's shortage decision notice. */
export function workerNoticeMessage(type: WorkerNoticeType, reference: string, extra = ""): string {
  switch (type) {
    case "WORKER_PICKING_TASK_ASSIGNED":
      return `The picking task for order ${reference} was assigned to you by an Admin. Check the items against the saved progress before you continue.`;
    case "WORKER_PICKING_TASK_REMOVED":
      return `The picking task for order ${reference} was moved to another worker by an Admin.`;
    default:
      return extra;
  }
}

// ----- the world --------------------------------------------------------------------------------------------

export function extendForWarehouse(db: Database): Database {
  const rows = db.warehouse;
  const orderAt = (created: string): Order => {
    const time = T(created);
    const found = db.orders.find((o) => o.createdTime === time);
    if (!found) throw new Error(`No order placed at ${created}`);
    return found;
  };
  const packageOf = (o: Order): DeliveryPackage => {
    const found = db.packages.find((p) => p.orderID === o.orderID);
    if (!found) throw new Error(`No package for ${o.orderReference}`);
    return found;
  };
  const pickupTime = (o: Order): number | null =>
    db.events.filter((e) => e.orderID === o.orderID && e.text === "Package event: Picked up.").at(-1)?.time ?? null;

  // The orders of the seed that the Warehouse story uses (found by the time they were placed).
  const OD = ["2026-11-10 20:30", "2026-11-11 08:15", "2026-11-11 09:50", "2026-11-11 12:40", "2026-11-11 14:05", "2026-11-11 18:30"].map(orderAt);
  const SH = ["2026-11-11 11:15", "2026-11-11 13:20", "2026-11-11 17:45", "2026-11-11 20:10"].map(orderAt);
  const K9 = orderAt("2026-11-11 15:45");
  const K16 = orderAt("2026-11-11 15:40");
  const RU1 = orderAt("2026-11-11 09:05");
  const RU2 = orderAt("2026-11-12 06:40");
  const K6 = orderAt("2026-11-09 09:12");
  const K8 = orderAt("2026-11-11 13:50");
  const RU1case = db.shortageCases.find((c) => c.shortageCaseID === 7);

  // Pickup lists 1 to 4 exist in the Admin seed (claimed lists of the drivers who hold packages today);
  // here they get their full rows and packages, and lists 5 and 6 are added.
  const listSpec: Array<{ id: number; by: string; created: string; status: PickupListRow["status"]; claimedBy: string | null; claimed: string | null; closed: string | null; orders: Order[] }> = [
    { id: 1, by: "wh_picker_02", created: "2026-11-12 07:05", status: "CLAIMED", claimedBy: "dl_driver_01", claimed: "2026-11-12 07:15", closed: null, orders: [OD[0], K9, OD[5], SH[2]] },
    { id: 2, by: "wh_picker_04", created: "2026-11-12 06:50", status: "CLAIMED", claimedBy: "dl_driver_03", claimed: "2026-11-12 07:22", closed: null, orders: [OD[1], OD[2], SH[0], SH[3]] },
    { id: 3, by: "wh_picker_02", created: "2026-11-12 07:30", status: "CLOSED", claimedBy: "dl_driver_04", claimed: "2026-11-12 07:35", closed: "2026-11-12 08:20", orders: [OD[3], OD[4], SH[1]] },
    { id: 4, by: "wh_picker_04", created: "2026-11-12 07:00", status: "CLOSED", claimedBy: "dl_driver_02", claimed: "2026-11-12 07:10", closed: "2026-11-12 07:35", orders: [K16] },
    { id: 5, by: "wh_picker_02", created: "2026-11-12 08:45", status: "CLAIMED", claimedBy: "dl_driver_04", claimed: "2026-11-12 08:52", closed: null, orders: [RU1] },
    { id: 6, by: "wh_picker_04", created: "2026-11-12 08:32", status: "OPEN", claimedBy: null, claimed: null, closed: null, orders: [RU2] },
  ];
  for (const spec of listSpec) {
    rows.lists.push({
      pickupListID: spec.id,
      listCode: listCodeFor(spec.id),
      createdBy: spec.by,
      createdTime: T(spec.created),
      status: spec.status,
      claimedBy: spec.claimedBy,
      claimedTime: spec.claimed ? T(spec.claimed) : null,
      closedTime: spec.closed ? T(spec.closed) : null,
    });
    for (const o of spec.orders) {
      const pkg = packageOf(o);
      const collected = pickupTime(o);
      rows.listItems.push({
        pickupListID: spec.id,
        packageID: pkg.packageID,
        outcome: collected ? "COLLECTED" : "PENDING",
        outcomeTime: collected,
        outcomeBy: collected ? spec.claimedBy : null,
        cannotCollectReason: null,
        note: null,
        settledBy: null,
        settledTime: null,
      });
    }
    // The base rows of store.ts follow the full rows.
    const base = db.pickupLists.find((l) => l.pickupListID === spec.id);
    if (base) {
      base.status = spec.status;
      base.claimedBy = spec.claimedBy;
    } else db.pickupLists.push({ pickupListID: spec.id, claimedBy: spec.claimedBy, status: spec.status });
  }
  // dl_driver_04 could not take the package of list 5: the van was full after the morning round.
  const ru1Item = rows.listItems.find((i) => i.pickupListID === 5)!;
  ru1Item.outcome = "CANNOT_COLLECT";
  ru1Item.outcomeTime = T("2026-11-12 08:58");
  ru1Item.outcomeBy = "dl_driver_04";
  ru1Item.cannotCollectReason = "VEHICLE_FULL";
  ru1Item.note = "The van is full after the morning round.";
  db.nextID.pickupList = 7;

  // Returns received before today: one receipt per "Return received" event, checked and intact,
  // except the package of shortage case 9, whose box was crushed on the way back.
  let returnID = 1;
  const received = db.events.filter((e) => e.text === "Package event: Return received.").sort((a, b) => a.time - b.time);
  for (const e of received) {
    const o = db.orders.find((x) => x.orderID === e.orderID)!;
    const pkg = db.packages.find((p) => p.orderID === o.orderID);
    if (!pkg) continue;
    const asked = db.events.filter((x) => x.orderID === o.orderID && x.text === "Package event: Return requested." && x.time <= e.time).at(-1);
    const failed = db.attempts.filter((a) => a.orderID === o.orderID && a.outcome === "FAILED" && (a.endedTime ?? 0) <= e.time).at(-1);
    const lines = db.orderItems.filter((i) => i.orderID === o.orderID).map((i) => ({ productID: i.productID, expected: i.quantity, received: i.quantity, damaged: 0 }));
    const crushed = o.orderID === K6.orderID;
    if (crushed) lines[0].damaged = 1;
    rows.returns.push({
      returnID: returnID++,
      packageID: pkg.packageID,
      orderID: o.orderID,
      reportedBy: asked?.actor ?? failed?.workerUsername ?? "dl_driver_01",
      reportedTime: asked?.time ?? e.time - 60 * MINUTE,
      reason: failed?.reason ?? "Returned before delivery",
      failedAttempt: Boolean(failed),
      status: "RECEIVED",
      receivedBy: e.actor,
      receivedTime: e.time,
      lines,
      packaging: crushed ? "DAMAGED" : "INTACT",
      note: crushed ? "box was crushed on the way back" : null,
      discrepancy: crushed,
    });
  }
  // The one return that waits for the warehouse today: a shipped package that dl_driver_03 brings back
  // before any delivery attempt (PROJECT_DETAILS 9.3).
  const back = SH[3];
  const backPkg = packageOf(back);
  rows.returns.push({
    returnID: returnID++,
    packageID: backPkg.packageID,
    orderID: back.orderID,
    reportedBy: "dl_driver_03",
    reportedTime: T("2026-11-12 09:02"),
    reason: "The box corner was crushed in the van. Contents not checked.",
    failedAttempt: false,
    status: "AWAITING_WAREHOUSE",
    receivedBy: null,
    receivedTime: null,
    lines: null,
    packaging: null,
    note: null,
    discrepancy: false,
  });
  db.nextID.returnReceipt = returnID;

  // Stock changes recorded this morning (the totals of the seed stay as they are).
  const product = (sku: string) => db.products.find((p) => p.SKU === sku)!;
  const moves: Array<[string, StockMove["kind"], number, string, string, string | null]> = [
    ["SKU-1018", "RESTOCK", 12, "wh_picker_02", "2026-11-12 07:15", "Replacement candle jars from the supplier."],
    ["SKU-1044", "COUNT", 0, "wh_picker_04", "2026-11-12 06:45", "Weekly count of aisle 4."],
    ["SKU-1031", "RESTOCK", 24, "wh_picker_04", "2026-11-11 16:30", null],
  ];
  let moveID = 1;
  for (const [sku, kind, change, by, when, note] of moves) {
    const p = product(sku);
    const after = p.physicalStock;
    rows.stockMoves.push({ moveID: moveID++, productID: p.productID, kind, before: kind === "RESTOCK" ? after - change : after, after, by, time: T(when), note });
  }
  db.nextID.stockMove = moveID;

  // Notifications to warehouse workers: the Admin's decisions on the shortage cases they reported.
  let noticeID = 9001;
  for (const c of db.shortageCases) {
    if (!c.decidedTime || !c.decision || c.decidedTime < T("2026-11-05 00:00")) continue;
    const o = db.orders.find((x) => x.orderID === c.orderID)!;
    const p = db.products.find((x) => x.productID === c.productID)!;
    const words =
      c.decision === "WAIT_FOR_RESTOCK"
        ? `Shortage case ${c.shortageCaseID} of order ${o.orderReference} waits for restock of ${p.SKU}. Keep the picked units; packing waits until the case is resolved.`
        : `Shortage case ${c.shortageCaseID} of order ${o.orderReference} was closed: the order is cancelled. Put the picked units back on the shelf.`;
    rows.notices.push({
      notificationID: noticeID++,
      recipient: c.reportedBy,
      type: "WORKER_SHORTAGE_DECIDED",
      message: words,
      orderID: o.orderID,
      createdTime: c.decidedTime,
      // Case 8 was decided after wh_picker_02's last visit to Notifications.
      isRead: !(c.shortageCaseID === 8 && o.orderID === K8.orderID),
    });
  }
  if (RU1case) {
    // Shortage case 7 was resolved this morning; its notice was read then.
    const notice = rows.notices.find((n) => n.orderID === RU1.orderID);
    if (notice) notice.isRead = true;
  }
  db.nextID.workerNotice = noticeID;
  return db;
}
