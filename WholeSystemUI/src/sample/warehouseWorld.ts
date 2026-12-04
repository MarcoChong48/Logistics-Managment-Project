// What the Warehouse pages need on top of the Admin and Client sample world: the return receipts (packages a
// Delivery Worker brings back and the warehouse's check of them), the stock changes the warehouse records, the
// notifications to warehouse workers, and the saved picking commands (one per request ID, so a retried scan is
// never counted twice).
//
// It changes nothing the Client pages show: no order changes its status, items, payment or events, and no
// client gets a new notification. Sample data rules: MASTER 17.4, REDESIGN_BRIEF 3.6 (invented people and codes,
// no place names).

import type { Database } from "./store";
import type { BrokenReason, Order } from "./types";
import { parseTime, TIME } from "../shared/lib/format";
import type { ActionResult } from "../shared/lib/result";

const { MINUTE } = TIME;

// ----- rows -------------------------------------------------------------------------------------------------

/** What a return check led to. CANCELLED: the order was cancelled, so the good items are free for other orders. */
export type ReturnResult = "READY_FOR_REDELIVERY" | "RETURN_DAMAGED" | "CANCELLED";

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
  /** CLOSED: an Admin changed the order status, so nobody checks this return any more. */
  status: "AWAITING_WAREHOUSE" | "RECEIVED" | "CLOSED";
  /** Empty for returns that were received before 2026-12-03. */
  result?: ReturnResult | null;
  recordedByAdmin?: boolean;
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
  kind: "RESTOCK" | "COUNT" | "BROKEN" | "PUT_BACK" | "PICKUP";
  /** A count: the counted number. */
  units: number;
  reason: BrokenReason | null;
  orderID: number | null;
  /** Empty only on collections from before 2026-12-03. */
  before: number | null;
  after: number | null;
  by: string;
  time: number;
  note: string | null;
}

export type WorkerNoticeType = "WORKER_PICKING_TASK_ASSIGNED" | "WORKER_PICKING_TASK_REMOVED" | "WORKER_SHORTAGE_DECIDED" | "WAREHOUSE_RETURN_COMING" | "WORKER_ORDER_CHANGED";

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

/** A saved Warehouse change (warehouse_picking_command, warehouse_command): the same request ID answers with the saved result. */
export interface WarehouseCommand {
  key: string;
  payloadKey: string;
  result: ActionResult<unknown>;
}

export interface WarehouseRows {
  returns: ReturnReceipt[];
  stockMoves: StockMove[];
  notices: WorkerNotice[];
  commands: WarehouseCommand[];
}

// ----- helpers ----------------------------------------------------------------------------------------------

const T = (text: string) => parseTime(text)!;

export const WORKER_NOTICE_TITLE: Record<WorkerNoticeType, string> = {
  WORKER_PICKING_TASK_ASSIGNED: "Task assigned to you",
  WORKER_PICKING_TASK_REMOVED: "Task moved to another worker",
  WORKER_SHORTAGE_DECIDED: "Shortage case decided",
  WAREHOUSE_RETURN_COMING: "Return on its way",
  WORKER_ORDER_CHANGED: "Order changed by an Admin",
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
  // The orders of the seed that the Warehouse story uses (found by the time they were placed).
  const RU1 = orderAt("2026-11-11 09:05");
  const K6 = orderAt("2026-11-09 09:12");
  const K8 = orderAt("2026-11-11 13:50");
  const RU1case = db.shortageCases.find((c) => c.shortageCaseID === 7);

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
  db.nextID.returnReceipt = returnID;

  // Stock changes recorded this morning (the totals of the seed stay as they are).
  const product = (sku: string) => db.products.find((p) => p.SKU === sku)!;
  const moves: Array<[string, "RESTOCK" | "COUNT", number, string, string, string | null]> = [
    ["SKU-1018", "RESTOCK", 12, "wh_picker_02", "2026-11-12 07:15", "Replacement candle jars from the supplier."],
    ["SKU-1044", "COUNT", 0, "wh_picker_04", "2026-11-12 06:45", "Weekly count of aisle 4."],
    ["SKU-1031", "RESTOCK", 24, "wh_picker_04", "2026-11-11 16:30", null],
  ];
  let moveID = 1;
  for (const [sku, kind, change, by, when, note] of moves) {
    const p = product(sku);
    const after = p.physicalStock;
    rows.stockMoves.push({ moveID: moveID++, productID: p.productID, kind, units: kind === "COUNT" ? after : change, before: after - change, after, by, time: T(when), reason: null, note, orderID: null });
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
