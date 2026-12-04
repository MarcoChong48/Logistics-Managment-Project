// The three windows that change the physical stock of a product (MASTER 19.3; CHANGE_PLAN.md 4.1): Record restock, Record count
// and Record broken items. A small line says what the stock becomes while somebody types.

import { useState } from "react";
import { Dialog } from "../../shared/components/Dialog";
import { SelectField, TextAreaField, TextField } from "../../shared/components/form";
import { Button, MessagePlace } from "../../shared/components/ui";
import { plural } from "../../shared/lib/format";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";
import { recordBrokenItems, recordCount, recordRestock } from "../api/warehouse";
import type { BrokenReason, StockRow } from "../api/types";
import { useOneRequest } from "../lib/useOneRequest";
import { BROKEN_WORDS } from "../lib/words";
import { stockSumText } from "./StockSum";

export type StockChangeKind = "restock" | "count" | "broken";

const WORDS: Record<StockChangeKind, { action: string; retry: string; label: string }> = {
  restock: { action: "Record restock", retry: "Retry the same restock", label: "Units received" },
  count: { action: "Record count", retry: "Retry the same count", label: "Counted units" },
  broken: { action: "Record broken items", retry: "Retry the same record", label: "Broken units" },
};

const REASONS = (["BROKEN", "DAMAGED_IN_STORAGE", "EXPIRED", "OTHER"] as const).map((value) => ({ value, label: BROKEN_WORDS[value] }));

export function StockDialog({ kind, product, onClose, onDone }: { kind: StockChangeKind; product: StockRow; onClose: () => void; onDone: (message: string) => void }) {
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState<BrokenReason>("BROKEN");
  const [note, setNote] = useState("");
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const { busy, lost, send } = useOneRequest();
  useFocusFirstInvalid(error);
  const words = WORDS[kind];
  const { physicalStock: physical, reservedStock: reserved } = product;

  const units = typed === "" ? NaN : Number(typed);
  const most = kind === "restock" ? 100000 : kind === "count" ? 9999999 : physical;
  const unitsReady = units >= (kind === "count" ? 0 : 1) && units <= most;
  const text = note.trim();
  const noteReady = text.length <= 300 && (kind !== "count" || text.length >= 5) && (kind !== "broken" || reason !== "OTHER" || text !== "");
  const after = kind === "count" ? units : kind === "restock" ? physical + units : physical - units;
  const requirement = !unitsReady
    ? kind === "count" ? "Type the counted units, 0 or more." : `Type a number from 1 to ${most.toLocaleString("en")}.`
    : noteReady ? null : text.length > 300 ? "Use at most 300 characters." : kind === "count" ? "Type a reason of at least 5 characters." : "Write a note for Other.";

  const submit = async () => {
    setError(null);
    const result = await send((id) =>
      kind === "restock" ? recordRestock(product.productID, units, note, id) : kind === "count" ? recordCount(product.productID, units, note, id) : recordBrokenItems(product.productID, { units, reason, note }, id),
    );
    if (result?.ok) onDone(result.message);
    else if (result) setError({ field: result.field, message: result.message });
  };
  const errorOf = (field: string) => (error?.field === field ? error.message : null);

  return (
    <Dialog
      title={`${words.action} for ${product.sku}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{lost ? "Close" : "Cancel"}</Button>
          <Button level="main" busy={busy} busyText="Recording…" blocked={Boolean(requirement)} aria-describedby={requirement ? "stockRequirement" : undefined} onClick={submit}>
            {lost ? words.retry : words.action}
          </Button>
        </>
      }
    >
      <p>
        {product.name}. In stock now: <span className="tabular">{stockSumText(physical, reserved)}.</span>
      </p>
      <fieldset disabled={lost} className="flex flex-col gap-4">
        <TextField
          label={words.label}
          name="units"
          inputMode="numeric"
          autoComplete="off"
          value={typed}
          onChange={(v) => setTyped(v.replace(/[^\d]/g, "").slice(0, 7))}
          help={kind === "count" ? "Count everything in the warehouse, also the packed packages that wait there." : kind === "restock" ? "They add to the physical stock." : `Up to ${physical.toLocaleString("en")}. They leave the physical stock.`}
          error={errorOf("units")}
          className="max-w-[160px] text-right tabular"
        />
        {kind === "broken" && <SelectField label="Reason" name="reason" value={reason} onChange={(v) => setReason(v as BrokenReason)} options={REASONS} error={errorOf("reason")} />}
        <TextAreaField
          label={kind === "count" ? "Reason" : "Note"}
          name="note"
          optional={kind === "restock" || (kind === "broken" && reason !== "OTHER")}
          value={note}
          onChange={setNote}
          help={kind === "count" ? "5 to 300 characters. For example: weekly count of aisle 4." : "At most 300 characters."}
          error={errorOf("note") ?? (kind === "count" ? errorOf("reason") : null)}
        />
      </fieldset>
      {unitsReady && <p className="font-medium tabular">After this: {stockSumText(after, reserved)}.</p>}
      {requirement && (
        <p id="stockRequirement" className="text-small text-ink-muted">
          {requirement}
        </p>
      )}
      <MessagePlace
        message={
          lost ? { kind: "error", text: `The answer did not arrive, so it is not known whether ${plural(units, "unit")} of ${product.sku} ${units === 1 ? "was" : "were"} recorded. ${words.retry} to find out.` }
          : error && !["units", "reason", "note"].includes(error.field ?? "") ? { kind: "error", text: error.message }
          : null
        }
      />
    </Dialog>
  );
}
