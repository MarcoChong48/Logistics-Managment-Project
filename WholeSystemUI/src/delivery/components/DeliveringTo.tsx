// "Delivering to" (MASTER 19.4): the recipient, the full delivery address with its line breaks, the phone as a
// 44 px "Call" link and the items of the package. It is the one place an address or a phone number appears, and
// only while the delivery is the worker's to handle; otherwise it says why the details are not shown. On a phone's
// list cards it is compact (body size, the "Call" link only while the delivery is on the way; after Step C).

import { Phone } from "lucide-react";
import { buttonClass, Note } from "../../shared/components/ui";
import { cn } from "../../shared/lib/cn";
import type { Task } from "../api/types";
import { addressLines, dialable } from "../lib/words";

export const PRIVATE_NOTE = "Delivery details are shown only while a delivery is yours to handle.";

export function DeliveringTo({ task, items = true, call = true, compact = false, className }: { task: Task; items?: boolean; call?: boolean; compact?: boolean; className?: string }) {
  if (!task.recipientName) return <Note className={className}>{PRIVATE_NOTE}</Note>;
  const phone = call ? dialable(task.phone) : "";
  return (
    <div className={cn("min-w-0", className)}>
      <p className={cn("font-[650] text-ink", compact ? "text-body" : "text-card-title")}>{task.recipientName}</p>
      <address className={cn("not-italic", !compact && "mt-1")}>
        {addressLines(task.address).map((line, index) => (
          <span key={index} className={cn("block text-ink", compact ? "text-body" : "text-[17px] leading-6")}>
            {line}
          </span>
        ))}
      </address>
      {phone && (
        <a href={`tel:${phone}`} className={buttonClass("secondary", compact, "mt-3 tabular")} aria-label={`Call ${task.recipientName} on ${task.phone}`}>
          <Phone aria-hidden="true" className="size-4" />
          <span>Call {task.phone}</span>
        </a>
      )}
      {items && task.products.length > 0 && (
        <div className="mt-4">
          <p className="text-small text-ink-muted">Items</p>
          <ul className="mt-0.5 space-y-0.5">
            {task.products.map((p) => (
              <li key={p.sku} className="tabular text-pretty">
                {p.quantity} × {p.name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
