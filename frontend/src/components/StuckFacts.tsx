// Why an order waits for the Admin: who cancelled the picking and why, and the units that are broken or missing.
// Used by the decision band of the order page and by the rows of Warehouse cases and Delivery cases.

import type { StuckFacts } from "../api/liveCases";
import { plural } from "../lib/format";
import { TimeText } from "./ui";

/** "1 unit of Test mug, TEST-MUG-4: missing". */
export function BrokenItemLines({ items }: { items: StuckFacts["brokenItems"] }) {
  return (
    <ul className="space-y-0.5">
      {items.map((b) => (
        <li key={b.id}>
          <span className="font-semibold tabular">{plural(b.units, "unit")}</span> of {b.productName}, <span className="whitespace-nowrap tabular">{b.SKU}</span>: {b.reason.toLowerCase()}{b.note && `, “${b.note}”`}
        </li>
      ))}
    </ul>
  );
}

/** "Items missing, recorded by wh_picker_02, 2026-11-12 09:14. Note: …". The reason "Other" says nothing, so its note stands alone. */
export function PickingFailureLine({ failure }: { failure: NonNullable<StuckFacts["pickingFailure"]> }) {
  const { reason, note } = failure;
  const noteLeads = reason === "Other" && note;
  return (
    <>
      {noteLeads ? `“${note}”` : reason}, recorded by {failure.failedBy ?? "the Warehouse"}, <TimeText time={failure.failedTime} />.{!noteLeads && note && <> Note: “{note}”</>}
    </>
  );
}
