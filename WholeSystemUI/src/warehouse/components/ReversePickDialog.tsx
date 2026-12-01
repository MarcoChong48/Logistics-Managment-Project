// The window "Reverse picks of SKU-…" (MASTER 12.10 and 19.3): how many units to put back (from 1 to the units
// picked) and a reason. The backend receives the lower picked quantity (picked minus the units put back). Each removed unit reverses one accepted scan, newest first; the scans stay in
// the history (PROJECT_DETAILS 8, point 5). Live: POST …/items/{orderItemID}/picked-quantity.

import { useRef, useState } from "react";
import { Dialog } from "../../shared/components/Dialog";
import { ReasonField, TextField, reasonReady } from "../../shared/components/form";
import { Button, MessagePlace } from "../../shared/components/ui";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";
import { lowerPickedQuantity } from "../api/warehouse";
import type { TaskLine } from "../api/types";
import { newRequestId } from "../lib/words";
import type { PendingChange } from "../lib/usePendingChange";

export function ReversePickDialog({ reference, line, onClose, onDone, onLost }: { reference: string; line: TaskLine; onClose: () => void; onDone: (message: string) => void; onLost: (change: PendingChange) => void }) {
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [tries, setTries] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  useFocusFirstInvalid(tries, body);

  const max = line.pickedQuantity;
  const back = quantity.trim() === "" ? NaN : Number(quantity);
  const valid = Number.isInteger(back) && back >= 1 && back <= max;
  const count = valid ? back : 0;
  const value = valid ? line.pickedQuantity - back : NaN;
  const ready = valid && reasonReady(reason) && reason.trim().length <= 300;
  const requirement = !valid ? `Type a number from 1 to ${max}.` : !reasonReady(reason) ? "Type a reason of at least 5 characters to continue." : reason.trim().length > 300 ? "Use at most 300 characters for the reason." : null;

  const submit = async () => {
    if (!ready) {
      setError({ field: !valid ? "quantity" : "reason", message: requirement ?? "" });
      setTries((t) => t + 1);
      return;
    }
    const requestId = newRequestId();
    setBusy(true);
    setError(null);
    const result = await lowerPickedQuantity(reference, line.orderItemID, value, reason.trim(), requestId);
    setBusy(false);
    if (!result.ok && result.status === 0) return onLost({ kind: "reverse", orderItemID: line.orderItemID, sku: line.sku, quantity: value, reason: reason.trim(), requestId });
    if (!result.ok) {
      setError({ field: result.field, message: result.message });
      setTries((t) => t + 1);
      return;
    }
    onDone(`${line.sku}: ${count === 1 ? "1 pick" : `${count} picks`} reversed. Picked count is now ${value} of ${line.orderedQuantity}.`);
  };

  return (
    <Dialog
      title={`Reverse picks of ${line.sku}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button level="main" busy={busy} busyText="Reversing…" blocked={!ready} aria-describedby={!ready ? "reverseRequirement" : undefined} onClick={submit}>
            {count > 1 ? `Reverse ${count} picks` : "Reverse 1 pick"}
          </Button>
        </>
      }
    >
      <div ref={body} className="flex flex-col gap-4">
        <p>
          {line.productName}: <span className="font-semibold tabular">{line.pickedQuantity} of {line.orderedQuantity}</span> picked. Put the units you remove back on the shelf.
        </p>
        <TextField
          label="Units to put back"
          inputMode="numeric"
          value={quantity}
          onChange={(v) => setQuantity(v.replace(/[^\d]/g, "").slice(0, 4))}
          help={valid ? `From 1 to ${max}. The picked count becomes ${value} of ${line.orderedQuantity}; each unit reverses one accepted scan, which stays in the history.` : `From 1 to ${max}. Each unit reverses one accepted scan, which stays in the history.`}
          error={error?.field === "quantity" ? error.message : null}
          className="max-w-[160px] text-right tabular"
        />
        <ReasonField value={reason} onChange={setReason} error={error?.field === "reason" ? error.message : null} help="At least 5 characters, at most 300. For example: wrong colour picked." />
        {!ready && requirement && (
          <p id="reverseRequirement" className="text-small text-ink-muted">
            {requirement}
          </p>
        )}
        <MessagePlace message={error && !error.field ? { kind: "error", text: error.message } : null} />
      </div>
    </Dialog>
  );
}
