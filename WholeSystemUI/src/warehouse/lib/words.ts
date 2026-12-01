// Words of the Warehouse pages (MASTER 13 and 19.3): notification titles, activity events, the answer to each
// scan, and the request IDs of picking changes.

import { WORKER_NOTICE_TITLE, type WorkerNoticeType } from "../../sample/warehouseWorld";
import { displayCode, looksLikeProductCode } from "../../shared/lib/privacy";
import type { PickingTask, TaskLine } from "../api/types";

export function noticeTitle(type: string): string {
  return WORKER_NOTICE_TITLE[type as WorkerNoticeType] ?? "Notice";
}

/** A new request ID for one picking change (the backend's UUID requestId). */
export function newRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `r-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

export const unitsWord = (n: number) => (n === 1 ? "1 unit" : `${n.toLocaleString("en")} units`);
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
  if (looksLikeProductCode(code)) return `${displayCode(code)} is not in this order. Put it back and scan the next item.`;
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
    default:
      return kind;
  }
}

/** The scanned code inside an activity text ("Picked 1 unit of SKU-1001."), for "Last scans" on the live backend. */
export function codeFromText(text: string): string {
  const match = /\b(SKU-[A-Z0-9-]+|TEST-[A-Z0-9-]+)\b/.exec(text);
  return match ? match[1] : "";
}
