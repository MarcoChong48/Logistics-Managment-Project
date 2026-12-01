// The window "Report shortage on order ORD-…" (MASTER 19.3): which item, how many units cannot be picked, what
// is wrong and a note. It opens a shortage case that an Admin decides (wait for restock, or cancel and refund);
// picking of the other items can go on, packing waits (PROJECT_DETAILS 6.3 and 8). GAP: no live endpoint yet.
// Also used for goods found damaged or missing when a Delivery Worker could not collect a package.

import { useRef, useState } from "react";
import { Dialog } from "../../shared/components/Dialog";
import { SelectField, TextAreaField, TextField } from "../../shared/components/form";
import { Button, MessagePlace } from "../../shared/components/ui";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";
import type { ActionResult } from "../../shared/lib/result";
import { reportShortage } from "../api/warehouse";
import type { TaskLine } from "../api/types";
import { newRequestId } from "../lib/words";

export function ReportShortageDialog({
  reference,
  lines,
  onClose,
  onDone,
  packed = false,
  send,
}: {
  reference: string;
  lines: TaskLine[];
  onClose: () => void;
  onDone: (message: string) => void;
  /** After packing every ordered unit may be short; before it, only the units still to pick. */
  packed?: boolean;
  send?: (input: { orderItemID: number; quantity: number; kind: string; note: string }, requestId: string) => Promise<ActionResult<{ shortageCaseID: number }>>;
}) {
  const choices = packed ? lines : lines.filter((l) => l.pickedQuantity < l.orderedQuantity);
  const [item, setItem] = useState(String(choices[0]?.orderItemID ?? ""));
  const line = lines.find((l) => String(l.orderItemID) === item);
  const most = line ? (packed ? line.orderedQuantity : line.orderedQuantity - line.pickedQuantity) : 0;
  const [quantity, setQuantity] = useState("1");
  const [kind, setKind] = useState("MISSING");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [tries, setTries] = useState(0);
  const [requestId] = useState(newRequestId);
  const body = useRef<HTMLDivElement>(null);
  useFocusFirstInvalid(tries, body);

  const value = Number(quantity);
  const valid = Number.isInteger(value) && value >= 1 && value <= most;

  const submit = async () => {
    if (!valid) {
      setError({ field: "quantity", message: `Type a number from 1 to ${most}.` });
      setTries((t) => t + 1);
      return;
    }
    setBusy(true);
    setError(null);
    const input = { orderItemID: Number(item), quantity: value, kind, note };
    const result = await (send ? send(input, requestId) : reportShortage(reference, input, requestId));
    setBusy(false);
    if (!result.ok) {
      setError({ field: result.field, message: result.message });
      setTries((t) => t + 1);
      return;
    }
    onDone(result.message);
  };

  return (
    <Dialog
      title={`Report shortage on order ${reference}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button level="main" busy={busy} busyText="Reporting…" blocked={!line} onClick={submit}>
            Report shortage
          </Button>
        </>
      }
    >
      <div ref={body} className="flex flex-col gap-4">
        <p>{packed ? "The package stays in the warehouse until an Admin decides: wait for restock, or cancel and refund." : "Picking of the other items can go on. Packing waits until an Admin decides: wait for restock, or cancel and refund."}</p>
        <SelectField
          label="Item"
          value={item}
          onChange={(v) => {
            setItem(v);
            setQuantity("1");
          }}
          options={choices.map((l) => ({ value: String(l.orderItemID), label: `${l.sku} ${l.productName}` }))}
          error={error?.field === "item" ? error.message : null}
        />
        <TextField
          label="Units that cannot be picked"
          inputMode="numeric"
          value={quantity}
          onChange={(v) => setQuantity(v.replace(/[^\d]/g, "").slice(0, 4))}
          help={packed ? `From 1 to ${most}.` : `From 1 to ${most}, the units still to pick. Reverse a damaged unit you already picked first.`}
          error={error?.field === "quantity" ? error.message : null}
          className="max-w-[160px] text-right tabular"
        />
        <SelectField
          label="What is wrong"
          value={kind}
          onChange={setKind}
          options={[
            { value: "MISSING", label: "Missing from the shelf" },
            { value: "DAMAGED", label: "Damaged" },
            { value: "WRONG_LABEL", label: "Label does not match the product" },
          ]}
          error={error?.field === "kind" ? error.message : null}
        />
        <TextAreaField label="Note" optional value={note} onChange={setNote} help="At most 300 characters. For example: the last box on the shelf is crushed." error={error?.field === "note" ? error.message : null} />
        <MessagePlace message={error && !error.field ? { kind: "error", text: error.message } : null} />
      </div>
    </Dialog>
  );
}
