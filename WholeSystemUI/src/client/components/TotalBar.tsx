// The total bar (MASTER 19.2): below 1024 px, a sticky bar at the bottom of Place an order with the item count,
// the total and a link that jumps to the summary card and its main button. It is not a second main button.

import { formatMoney, plural } from "../../shared/lib/format";
import { buttonClass } from "../../shared/components/ui";

export function TotalBar({ itemCount, total, targetID }: { itemCount: number; total: number; targetID: string }) {
  return (
    <div className="lms-total-bar fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 px-4 py-2.5 shadow-raised backdrop-blur-sm lg:hidden">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3">
        <p className="min-w-0">
          <span className="block text-small tabular text-ink-muted">{plural(itemCount, "item")}</span>
          <span className="block text-[18px] font-bold leading-6 tabular">{formatMoney(total)}</span>
        </p>
        <a
          href={`#${targetID}`}
          onClick={(event) => {
            event.preventDefault();
            const target = document.getElementById(targetID);
            target?.scrollIntoView({ block: "start" });
            target?.querySelector<HTMLElement>("h2")?.focus();
          }}
          className={buttonClass("secondary", true, "shrink-0")}
        >
          <span>Review and place order</span>
        </a>
      </div>
    </div>
  );
}
