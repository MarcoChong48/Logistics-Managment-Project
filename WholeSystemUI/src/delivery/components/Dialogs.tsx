// The confirm windows of the Delivery pages (MASTER 12.10 and 19.4): each names the order or list, lists what
// changes, and keeps its request ID when an answer is lost, so pressing the button again retries the same change.

import { useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { Button } from "../../shared/components/ui";
import { useToast } from "../../shared/components/Toast";
import { SelectField, TextAreaField } from "../../shared/components/form";
import { keepCodes } from "../../shared/lib/keepCodes";
import { fail, type ActionResult } from "../../shared/lib/result";
import { cannotCollect, closeList, reportReturn, startDelivery } from "../api/delivery";
import type { ListPackage, PickupListView, ProblemReason, Task } from "../api/types";
import { collectedOn, itemLines, listName, PROBLEM_HELP, PROBLEM_WORDS, waitingOn } from "../lib/words";
import { isLost, lostWords, usePendingChange } from "../lib/usePendingChange";

/** One line of what changes, with an arrow. */
function Change({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <ArrowRight aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-muted" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** Runs a change through its pending store; a lost answer becomes the window's message and keeps the request ID. */
function useWindowChange(scope: string) {
  const toast = useToast();
  const change = usePendingChange(scope);
  const send = async <T,>(what: string, retryLabel: string, call: (requestId: string) => Promise<ActionResult<T>>, success: (result: ActionResult<T>) => string): Promise<ActionResult<T>> => {
    const result = await change.run({
      what,
      retryLabel,
      confirmation: retryLabel,
      send: call,
      after: (answer) => {
        if (answer.ok) afterClose(() => toast.show("success", success(answer)));
        else if (!document.querySelector("dialog[open]:modal")) toast.show("error", answer.message);
      },
    });
    return isLost(result) ? fail<T>(lostWords(what)) : result;
  };
  return send;
}

// ----- start delivery -------------------------------------------------------------------------------------------------

export function StartDeliveryDialog({ task, onClose, onDone }: { task: Task; onClose: () => void; onDone?: () => void }) {
  const send = useWindowChange(`package:${task.id}`);
  return (
    <ConfirmDialog
      title={<>Start delivery of order <span className="whitespace-nowrap">{task.orderReference}</span>?</>}
      confirmLabel="Start delivery"
      busyLabel="Starting…"
      onClose={onClose}
      onConfirm={() =>
        send(`the start of order ${task.orderReference}`, "Retry starting the delivery", (id) => startDelivery(task.id, id), () => `Order ${task.orderReference} is out for delivery. Record the outcome at the door.`)
      }
      onSuccess={() => {
        onClose();
        onDone?.();
      }}
    >
      <ul className="space-y-2">
        <Change>
          Order <span className="whitespace-nowrap">{task.orderReference}</span> becomes Out for delivery. Your other packages stay as they are.
        </Change>
        <Change>The attempt uses the delivery details saved for this pickup{task.recipientName ? `: ${task.recipientName}.` : "."}</Change>
        <Change>The client sees that the order is on the way.</Change>
      </ul>
    </ConfirmDialog>
  );
}

/** Reasons a driver brings a collected package back before any attempt (PROJECT_DETAILS 9.3), to tap on a phone. */
const RETURN_REASONS = ["The box is damaged.", "The contents rattle or leak.", "The label does not match the order."];

// ----- report return --------------------------------------------------------------------------------------------------

export function ReportReturnDialog({ task, onClose, onDone }: { task: Task; onClose: () => void; onDone?: () => void }) {
  const failed = task.status === "DELIVERY_FAILED";
  const [reason, setReason] = useState(failed ? "Returning the package after the failed delivery." : "");
  const send = useWindowChange(`package:${task.id}`);
  const ready = reason.trim().length >= 5;
  return (
    <ConfirmDialog
      title={<>Report the return of order <span className="whitespace-nowrap">{task.orderReference}</span>?</>}
      confirmLabel="Report return"
      busyLabel="Reporting…"
      canConfirm={ready}
      requirement="Type a reason of at least 5 characters to continue."
      onClose={onClose}
      onConfirm={() =>
        send(`the return of ${task.qrCode}`, "Retry the return", (id) => reportReturn(task.id, reason.trim(), id), () => `The return of ${task.qrCode} is reported. Bring it to the warehouse; it stays with you until they receive it.`)
      }
      onSuccess={() => {
        onClose();
        onDone?.();
      }}
    >
      <ul className="space-y-2">
        <Change>
          Package <span className="whitespace-nowrap">{task.qrCode}</span> goes back to the warehouse{failed ? " after the failed delivery" : " before any delivery attempt"}.
        </Change>
        <Change>It stays with you until a Warehouse Worker receives it. No stock changes before that.</Change>
      </ul>
      {!failed && (
        <div className="flex flex-col gap-2">
          <p className="text-label font-semibold">Choose a reason, or type your own</p>
          <div className="flex flex-wrap gap-2">
            {RETURN_REASONS.map((words) => (
              <Button key={words} small aria-pressed={reason === words} onClick={() => setReason(words)} className="aria-pressed:border-teal aria-pressed:bg-teal-tint aria-pressed:text-teal-hover">
                {words}
              </Button>
            ))}
          </div>
        </div>
      )}
      <TextAreaField
        label="Reason"
        value={reason}
        onChange={setReason}
        maxLength={600}
        help={failed ? "At least 5 characters. The warehouse reads it when the package arrives." : "At least 5 characters, for example a damaged box."}
      />
    </ConfirmDialog>
  );
}

// ----- cannot collect -------------------------------------------------------------------------------------------------

export function CannotCollectDialog({ list, pkg, onClose }: { list: PickupListView; pkg: ListPackage; onClose: () => void }) {
  const [reason, setReason] = useState<ProblemReason | "">("");
  const [note, setNote] = useState("");
  const send = useWindowChange(`list:${list.id}`);
  const needsNote = reason === "OTHER";
  const ready = reason !== "" && (!needsNote || note.trim().length > 0);
  return (
    <ConfirmDialog
      title={<>Report a problem with package <span className="whitespace-nowrap">{pkg.qrCode}</span></>}
      confirmLabel="Report problem"
      busyLabel="Reporting…"
      canConfirm={ready}
      requirement={reason === "" ? "Choose a reason to continue." : "Type a note to continue: it is needed for Other."}
      onClose={onClose}
      onConfirm={() =>
        send(
          `the problem with ${pkg.qrCode}`,
          "Retry the problem",
          (id) => cannotCollect(list.id, { packageId: pkg.id, reason, note: note.trim() }, id),
          () => `Package ${pkg.qrCode} is recorded as Cannot collect (${PROBLEM_WORDS[reason as ProblemReason].toLowerCase()}). It stays in the warehouse.`,
        )
      }
      onSuccess={onClose}
    >
      <div>
        <p>
          Order <span className="whitespace-nowrap">{pkg.orderReference}</span>. This is not a failed delivery: the package stays in the warehouse and is recorded as Cannot collect.
        </p>
        <ul className="mt-2 space-y-0.5 text-ink-muted">
          {itemLines(pkg.itemSummary).map((line, index) => (
            <li key={index} className="tabular text-pretty">
              {line}
            </li>
          ))}
        </ul>
      </div>
      <SelectField
        label="Reason"
        value={reason}
        onChange={(value) => setReason(value as ProblemReason | "")}
        options={[{ value: "", label: "Choose a reason" }, ...(Object.keys(PROBLEM_WORDS) as ProblemReason[]).map((value) => ({ value, label: PROBLEM_WORDS[value] }))]}
        help={reason ? PROBLEM_HELP[reason] : "What stops you from taking the package."}
      />
      <TextAreaField label={needsNote ? "Note (required for Other)" : "Note"} optional={!needsNote} value={note} onChange={setNote} maxLength={600} help="The warehouse reads it. The client never sees it." />
    </ConfirmDialog>
  );
}

// ----- close list -----------------------------------------------------------------------------------------------------

export function CloseListDialog({ list, onClose, onDone }: { list: PickupListView; onClose: () => void; onDone?: () => void }) {
  const send = useWindowChange(`list:${list.id}`);
  const collected = collectedOn(list);
  const waiting = waitingOn(list);
  const problems = list.packages.filter((p) => p.collectionOutcome === "CANNOT_COLLECT");
  const full = problems.filter((p) => p.cannotCollectReason === "VEHICLE_FULL").length;
  return (
    <ConfirmDialog
      title={`Close pickup list ${list.id}?`}
      confirmLabel="Close list"
      busyLabel="Closing…"
      onClose={onClose}
      onConfirm={() =>
        send(`the closing of ${listName(list.id).toLowerCase()}`, "Retry closing the list", (id) => closeList(list.id, id), (result) =>
          result.data?.replacementListId ? `${listName(list.id)} is closed. Pickup list ${result.data.replacementListId} holds the packages that were left.` : `${listName(list.id)} is closed.`,
        )
      }
      onSuccess={() => {
        onClose();
        onDone?.();
      }}
    >
      <ul className="space-y-2">
        <Change>{collected === 1 ? "1 collected package stays with you." : `${collected} collected packages stay with you.`}</Change>
        {waiting + full > 0 && (
          <Change>
            {waiting + full === 1 ? "1 package you did not take is released" : `${waiting + full} packages you did not take are released`} and go on a new list for another worker.
          </Change>
        )}
        {problems.length - full > 0 && <Change>{problems.length - full === 1 ? "1 package with a problem stays with the warehouse to settle." : `${problems.length - full} packages with a problem stay with the warehouse to settle.`}</Change>}
        <Change>You cannot scan more packages on this list.</Change>
      </ul>
      {waiting > 0 && (
        <p className="flex items-start gap-2 text-small font-semibold text-terracotta">
          <AlertTriangle aria-hidden="true" className="mt-px size-4 shrink-0" />
          <span>{keepCodes(waiting === 1 ? "1 package still waits for collection." : `${waiting} packages still wait for collection.`)}</span>
        </p>
      )}
    </ConfirmDialog>
  );
}
