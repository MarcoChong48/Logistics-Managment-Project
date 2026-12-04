// Words of the Warehouse pages (MASTER 13 and 19.3): notification titles, activity events, the answer to each
// scan, stock and return words, and the request IDs of changes.

import { WORKER_NOTICE_TITLE, type WorkerNoticeType } from "../../sample/warehouseWorld";
import { displayCode, hidePrivateValue, looksLikeProductCode } from "../../shared/lib/privacy";
import type { BrokenReason, PickingFailureReason, PickingTask, ReturnLine, ReturnResult, StockMoveKind, TaskLine } from "../api/types";

export function noticeTitle(type: string): string {
  return WORKER_NOTICE_TITLE[type as WorkerNoticeType] ?? "Notice";
}

/** A new request ID for one picking change (the backend's UUID requestId). */
export function newRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const unitsWord = (n: number) => (n === 1 ? "1 unit" : `${n.toLocaleString("en")} units`);
export const MOVE_WORDS: Record<StockMoveKind, string> = { RESTOCK: "Restock", COUNT: "Count", BROKEN: "Broken items", PUT_BACK: "Put back", PICKUP: "Collected" };
export const BROKEN_WORDS: Record<BrokenReason, string> = { BROKEN: "Broken", DAMAGED_IN_STORAGE: "Damaged in storage", EXPIRED: "Expired", MISSING: "Missing", OTHER: "Other" };
export const FAILURE_WORDS: Record<PickingFailureReason, string> = { ITEMS_DAMAGED: "Items damaged", ITEMS_MISSING: "Items missing", OTHER: "Other" };
export const RETURN_RESULT_TEXT: Record<ReturnResult, string> = { READY_FOR_REDELIVERY: "all items good", RETURN_DAMAGED: "items broken or missing", CANCELLED: "the order stays cancelled" };

/** The counted units of a checked return: "3 good, 1 broken". */
export function returnCounts(lines: ReturnLine[]): string {
  const sum = (field: "goodUnits" | "brokenUnits" | "missingUnits") => lines.reduce((total, l) => total + (l[field] ?? 0), 0);
  const counts: Array<[number, string]> = [[sum("goodUnits"), "good"], [sum("brokenUnits"), "broken"], [sum("missingUnits"), "missing"]];
  return counts.filter(([units]) => units > 0).map(([units, word]) => `${units} ${word}`).join(", ");
}

export const itemsWord = (n: number) => (n === 1 ? "1 item" : `${n} items`);

export function totals(lines: TaskLine[]) {
  const ordered = lines.reduce((sum, l) => sum + l.orderedQuantity, 0);
  const picked = lines.reduce((sum, l) => sum + l.pickedQuantity, 0);
  return { ordered, picked, left: ordered - picked };
}

/** The answer to one scan, from the result and the task after it (MASTER 19.3, scan messages). */
export function scanAnswerText(result: string, code: string, task: PickingTask): string {
  const line = task.lineList.find((l) => l.sku === code.trim());
  const { left } = totals(task.lineList);
  if (result === "ACCEPTED" && line) {
    const lineDone = line.pickedQuantity >= line.orderedQuantity;
    const next = left === 0 ? " All units picked: confirm packing next." : lineDone ? ` This item is done. ${unitsWord(left)} still to pick.` : "";
    return `Picked 1 unit of ${line.sku} ${line.productName}. ${line.pickedQuantity} of ${line.orderedQuantity} picked.${next}`;
  }
  if (line) return `${line.sku}: all ${unitsWord(line.orderedQuantity)} ordered are already picked. Put this one back.`;
  if (looksLikeProductCode(code)) return `${hidePrivateValue(displayCode(code))} is not in this order. Put it back and scan the next item.`;
  return "[unknown code] is not a product code. Check the label and scan again.";
}

export function activityWord(kind: string): string {
  switch (kind) {
    case "ACCEPTED":
      return "Accepted";
    case "REVERSED":
      return "Reversed";
    case "REJECTED":
      return "Rejected";
    case "PACKED":
      return "Packed";
    case "PICKING_FAILED":
      return "Picking cancelled";
    default:
      return kind;
  }
}

/** The scanned code inside an activity text ("Picked 1 unit of SKU-1001."), for "Last scans" on the live backend. */
export function codeFromText(text: string): string {
  const match = /\b(SKU-[A-Z0-9-]+|TEST-[A-Z0-9-]+)\b/.exec(text);
  return match ? match[1] : "";
}
