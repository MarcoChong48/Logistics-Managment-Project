// The confirm windows of the Delivery pages (MASTER 12.10 and 19.4): each names the order or the package, lists what changes, and keeps
// its request ID when an answer is lost, so pressing the button again retries the same change. When an Admin changed the order
// meanwhile, the window closes and the page says so (`onOver`).

import { useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { isOver } from "../../shared/components/ChangedByAdmin";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { Button } from "../../shared/components/ui";
import { useToast } from "../../shared/components/Toast";
import { TextAreaField } from "../../shared/components/form";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { reportReturn, startDelivery } from "../api/delivery";
import type { Task } from "../api/types";
import { phaseOf } from "../lib/words";
import { isLost, lostWords, usePendingChange } from "../lib/usePendingChange";

interface TaskDialogProps {
  task: Task;
  onClose: () => void;
  onOver: (message: string) => void;
}

/** One line of what changes, with an arrow. */
export function Change({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <ArrowRight aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-muted" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** Runs a change through its pending store; a lost answer becomes the window's message and keeps the request ID. */
function useWindowChange({ task, onOver }: TaskDialogProps) {
  const toast = useToast();
  const change = usePendingChange(`package:${task.id}`);
  return async <T,>(what: string, retryLabel: string, call: (requestId: string) => Promise<ActionResult<T>>, success: string): Promise<ActionResult<T>> => {
    const result = await change.run({
      what,
      retryLabel,
      confirmation: retryLabel,
      send: call,
      after: (answer) => {
        if (answer.ok) afterClose(() => toast.show("success", success));
        else if (!isOver(answer.code) && !document.querySelector("dialog[open]:modal")) toast.show("error", answer.message);
      },
    });
    if (isOver(result.code)) {
      afterClose(() => onOver(result.message));
      return ok("") as ActionResult<T>;
    }
    return isLost(result) ? fail<T>(lostWords(what)) : result;
  };
}

// ----- start delivery -------------------------------------------------------------------------------------------------

export function StartDeliveryDialog(props: TaskDialogProps) {
  const { task, onClose } = props;
  const send = useWindowChange(props);
  return (
    <ConfirmDialog
      title={`Start delivery of package ${task.id}?`}
      confirmLabel="Start delivery"
      busyLabel="Starting…"
      onClose={onClose}
      onSuccess={onClose}
      onConfirm={() =>
        send(`the delivery start of package ${task.id}`, "Retry starting the delivery", (id) => startDelivery(task.id, id), `Package ${task.id} is out for delivery. Record the outcome at the door.`)
      }
    >
      <ul className="space-y-2">
        <Change>Only this package goes out for delivery. Your other packages stay as they are.</Change>
        <Change>The attempt uses the delivery details saved for this pickup{task.recipientName ? `: ${task.recipientName}.` : "."}</Change>
        <Change>The client sees that the order is on the way.</Change>
      </ul>
    </ConfirmDialog>
  );
}

// ----- hand back to the warehouse -------------------------------------------------------------------------------------

/** Reasons a driver brings a collected package back before any attempt (PROJECT_DETAILS 9.3), to tap on a phone. */
const REASONS = ["The box is damaged.", "The contents rattle or leak.", "The label does not match the order."];
const GIVEN = { failed: "Returning the package after the failed delivery.", moved: "An Admin moved the delivery to another worker.", start: "", road: "" };

export function HandBackDialog(props: TaskDialogProps) {
  const { task, onClose } = props;
  const phase = phaseOf(task);
  const [reason, setReason] = useState(GIVEN[phase]);
  const send = useWindowChange(props);
  return (
    <ConfirmDialog
      title={`Hand package ${task.id} back to the warehouse?`}
      confirmLabel="Hand back to the warehouse"
      busyLabel="Handing back…"
      canConfirm={reason.trim().length >= 5}
      requirement="Type a reason of at least 5 characters to continue."
      onClose={onClose}
      onSuccess={onClose}
      onConfirm={() =>
        send(`the return of package ${task.id}`, "Retry handing it back", (id) => reportReturn(task.id, reason.trim(), id), `Package ${task.id} is on its way back. You stay responsible until the Warehouse has checked it.`)
      }
    >
      <ul className="space-y-2">
        <Change>Its order becomes Awaiting Warehouse. The Warehouse is told that the package comes back.</Change>
        <Change>You stay responsible until the Warehouse has checked it.</Change>
      </ul>
      {phase === "start" && (
        <div className="flex flex-col gap-2">
          <p className="text-label font-semibold">Choose a reason, or type your own</p>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((words) => (
              <Button key={words} small aria-pressed={reason === words} onClick={() => setReason(words)} className="aria-pressed:border-teal aria-pressed:bg-teal-tint aria-pressed:text-teal-hover">
                {words}
              </Button>
            ))}
          </div>
        </div>
      )}
      <TextAreaField label="Reason" value={reason} onChange={setReason} maxLength={600} help="At least 5 characters. The Warehouse reads it when the package arrives." />
    </ConfirmDialog>
  );
}
