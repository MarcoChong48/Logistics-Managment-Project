// Cancel picking (MASTER 19.3; CHANGE_PLAN.md 4.8): a quiet card away from the main button, and its wide danger window with the
// reason, the broken or missing units of each item, and a note. An Admin refunds and cancels the order next.

import { useState } from "react";
import { afterClose } from "../../shared/components/ConfirmDialog";
import { isOver } from "../../shared/components/ChangedByAdmin";
import { Dialog } from "../../shared/components/Dialog";
import { QuantityField } from "../../shared/components/QuantityField";
import { SelectField, TextAreaField } from "../../shared/components/form";
import { Button, MessagePlace, Note, Part, Slip, SlipBody, SlipHeader } from "../../shared/components/ui";
import { useToast } from "../../shared/components/Toast";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";
import { useWideTables } from "../../shared/lib/useMediaQuery";
import { cancelPicking } from "../api/warehouse";
import type { PickingFailureReason, PickingTask } from "../api/types";
import { useOneRequest } from "../lib/useOneRequest";
import { FAILURE_WORDS } from "../lib/words";

const REASONS = [{ value: "", label: "Choose a reason" }, ...Object.entries(FAILURE_WORDS).map(([value, label]) => ({ value, label }))];

function CancelPickingDialog({ task, onClose, onDone, onOver }: { task: PickingTask; onClose: () => void; onDone: (message: string) => void; onOver: (message: string) => void }) {
  const wide = useWideTables();
  const [reason, setReason] = useState("");
  const [units, setUnits] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const { busy, lost, send } = useOneRequest();
  useFocusFirstInvalid(error);

  const lines = task.lineList.map((l) => ({ ...l, units: Number(units[l.orderItemID] || 0) }));
  const tooMany = lines.find((l) => l.units > l.orderedQuantity);
  const text = note.trim();
  const requirement = !reason
    ? "Choose a reason to continue."
    : tooMany ? `Enter 0 to ${tooMany.orderedQuantity} units of ${tooMany.sku}.`
    : reason !== "OTHER" && lines.every((l) => l.units === 0) ? "Enter at least one damaged or missing unit."
    : reason === "OTHER" && text.length < 5 ? "Write a note of at least 5 characters."
    : text.length > 600 ? "Use at most 600 characters."
    : null;

  const submit = async () => {
    setError(null);
    const input = { reason: reason as PickingFailureReason, note, lines: lines.map((l) => ({ orderItemID: l.orderItemID, units: l.units })) };
    const result = await send((id) => cancelPicking(task.orderReference, input, id));
    if (result?.ok) onDone(result.message);
    else if (result && isOver(result.code)) onOver(result.message);
    else if (result) setError({ field: result.field, message: result.message });
  };

  return (
    <Dialog
      wide
      title={`Cancel picking of order ${task.orderReference}?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button level="danger-filled" busy={busy} busyText="Cancelling…" blocked={Boolean(requirement)} aria-describedby={requirement ? "cancelRequirement" : undefined} onClick={submit}>
            {lost ? "Retry the same cancellation" : "Cancel picking"}
          </Button>
        </>
      }
    >
      <p>The order stops here. An Admin refunds and cancels it next.</p>
      <fieldset disabled={lost} className="flex flex-col gap-4">
        <SelectField label="Reason" name="reason" value={reason} onChange={setReason} options={REASONS} error={error?.field === "reason" ? error.message : null} />
        <Part title="Broken or missing units">
          <ul className="divide-y divide-line">
            {lines.map((l) => (
              <li key={l.orderItemID} className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <p className="min-w-0">
                  <span className="block font-semibold">{l.sku}</span>
                  <span className="block text-small text-ink-muted">{l.productName}</span>
                </p>
                <QuantityField id={`lost-${l.orderItemID}`} rowName={`broken or missing units of ${l.sku}`} value={units[l.orderItemID] ?? ""} onChange={(v) => setUnits((s) => ({ ...s, [l.orderItemID]: v }))} max={l.orderedQuantity} full={!wide} />
              </li>
            ))}
          </ul>
        </Part>
        <TextAreaField label="Note" name="note" optional={reason !== "OTHER"} value={note} onChange={setNote} help="At most 600 characters. The client never sees it." error={error?.field === "note" ? error.message : null} />
      </fieldset>
      <Note>Broken and missing units leave the stock. The good ones stay held for this order until the Admin decides.</Note>
      {requirement && (
        <p id="cancelRequirement" className="text-small text-ink-muted">
          {requirement}
        </p>
      )}
      <MessagePlace
        message={
          lost ? { kind: "error", text: `The answer did not arrive, so it is not known whether picking of order ${task.orderReference} was cancelled. Retry to find out.` }
          : error && error.field !== "reason" && error.field !== "note" ? { kind: "error", text: error.message }
          : null
        }
      />
    </Dialog>
  );
}

export function CancelPicking({ task, blockedReason = null, onOver }: { task: PickingTask; blockedReason?: string | null; onOver: (message: string) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <Slip labelledBy="cancelPickingTitle">
      <SlipHeader title="Broken or missing items" titleID="cancelPickingTitle" />
      <SlipBody className="flex flex-col items-start gap-3">
        <p>Cancel picking when this order cannot leave complete. An Admin then refunds and cancels it.</p>
        <Button level="danger" blocked={Boolean(blockedReason)} aria-describedby={blockedReason ? "cancelBlocked" : undefined} onClick={() => setOpen(true)} className="max-sm:w-full">
          Cancel picking
        </Button>
        {blockedReason && (
          <p id="cancelBlocked" className="text-small text-ink-muted">
            {blockedReason}
          </p>
        )}
      </SlipBody>
      {open && (
        <CancelPickingDialog
          task={task}
          onClose={() => setOpen(false)}
          onDone={(message) => {
            setOpen(false);
            afterClose(() => toast.show("success", message));
          }}
          onOver={(message) => {
            setOpen(false);
            afterClose(() => onOver(message));
          }}
        />
      )}
    </Slip>
  );
}
