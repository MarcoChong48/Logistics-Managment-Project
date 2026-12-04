// The window "Change status" (MASTER 19.1): an Admin sets an order to any status (CHANGE_PLAN.md 4.3). The server works out what the change does
// to the client's money, the stock and the workers, and the window shows its sentences before anything happens.

import { useEffect, useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import { changeOrderStatus, loadStatusChange, type StatusChange } from "../api/liveOrders";
import type { OrderStatus } from "../api/types";
import { ORDER_STATUS_GROUPS, statusLook } from "../lib/status";
import { cn } from "../lib/cn";
import { keepCodes } from "../lib/keepCodes";
import { plural } from "../lib/format";
import { ConfirmDialog, afterClose } from "./ConfirmDialog";
import { useToast } from "./Toast";
import { ReasonField, SelectField, reasonReady, type Option } from "./form";
import { Button, MessagePlace, StatusBadge } from "./ui";

const label = (status: OrderStatus) => statusLook(status).label;
const REFUND = "The client is refunded ";

function workerOption(worker: StatusChange["workers"][number], isPicking: boolean): Option {
  const facts = [
    plural(worker.open, isPicking ? "open task" : "package"),
    worker.isCurrent ? (isPicking ? "has this task" : "has this package") : null,
    worker.isActive ? null : "account not active",
  ];
  return { value: String(worker.id), label: `${worker.username} (${facts.filter(Boolean).join(", ")})` };
}

export function ChangeStatusDialog({ orderID, reference, status, start = null, onClose, onDone, returnFocus }: {
  orderID: number;
  reference: string;
  /** The status the page shows; the window loads the one the order has now. */
  status: OrderStatus;
  /** The status that is chosen when the window opens. */
  start?: OrderStatus | null;
  onClose: () => void;
  onDone: (newStatus: OrderStatus) => void;
  returnFocus?: () => HTMLElement | null;
}) {
  const toast = useToast();
  const effectsID = useId();
  const [newStatus, setNewStatus] = useState<OrderStatus | null>(start);
  const [workerID, setWorkerID] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [attempt, setAttempt] = useState(0);
  const key = `${newStatus} ${workerID} ${attempt}`;
  const [loaded, setLoaded] = useState<{ key: string; newStatus: OrderStatus | null; change?: StatusChange; error?: string }>();
  const ready = loaded?.key === key;
  const change = loaded?.change;
  // The sentences and the workers of another choice never show for this one.
  const isForChoice = loaded?.newStatus === newStatus;

  useEffect(() => {
    let current = true;
    loadStatusChange(orderID, newStatus, workerID).then(
      (answer) => {
        if (!current) return;
        // Somebody else set the order to the chosen status meanwhile: the choice is done, so a new one is needed.
        if (newStatus === answer.orderStatus) setNewStatus(null);
        setLoaded({ key, newStatus, change: answer });
      },
      (error: unknown) => {
        if (current) setLoaded((before) => ({ key, newStatus: before?.newStatus ?? null, change: before?.change, error: error instanceof Error ? error.message : "The server could not be reached." }));
      },
    );
    return () => { current = false; };
  }, [orderID, newStatus, workerID, key]);

  const now = change?.orderStatus ?? status;
  const option = change?.options.find((o) => o.status === newStatus);
  const isPicking = option?.workerRole === "WAREHOUSE_WORKER";
  const refunds = isForChoice && Boolean(change?.effects.some((effect) => effect.startsWith(REFUND)));
  const cancels = newStatus === "CANCELLED";
  const workable = ready && isForChoice && !loaded.error && Boolean(option) && !option!.blockedReason;
  const groups = ORDER_STATUS_GROUPS.map((group) => ({
    label: group.label,
    options: group.statuses.filter((s) => s !== now).map((s) => {
      const blocked = change?.options.find((o) => o.status === s)?.blockedReason;
      return { value: s, label: blocked ? `${label(s)}: ${blocked.charAt(0).toLowerCase()}${blocked.slice(1).replace(/\.$/, "")}` : label(s), disabled: Boolean(blocked) };
    }),
  })).filter((group) => group.options.length > 0);

  return (
    <ConfirmDialog
      wide
      title={`Change the status of order ${reference}`}
      confirmLabel={cancels ? (refunds ? "Refund and cancel" : "Cancel order") : newStatus ? `Set to ${label(newStatus)}` : "Change status"}
      busyLabel={cancels ? "Cancelling…" : "Changing…"}
      level={cancels || refunds ? "danger-filled" : "main"}
      closeLabel="Close"
      canConfirm={workable && reasonReady(reason)}
      requirement={!newStatus ? "Choose the new status to continue." : reasonReady(reason) ? undefined : "Type a reason of at least 5 characters to continue."}
      onClose={onClose}
      returnFocus={returnFocus}
      onConfirm={async () => {
        const answer = await changeOrderStatus(orderID, { newStatus: newStatus!, expectedStatus: now, workerID: option!.workerRole ? change!.workerID : null, reason });
        // Refused because the order or a worker changed meanwhile: show what is true now, and keep the reason.
        if (!answer.ok) {
          setWorkerID(null);
          setAttempt((n) => n + 1);
        }
        return answer;
      }}
      onSuccess={({ message, data }) => {
        onDone(newStatus!);
        afterClose(() => toast.show("success", data?.refundID && data.adminDecidedRowRefundIsNew ? `${message} Refund ${data.refundID} was requested.` : message));
      }}
    >
      <p className="flex flex-wrap items-center gap-2">
        <span className="sr-only">From</span>
        <StatusBadge word={now} />
        {newStatus && (
          <>
            <ArrowRight aria-hidden="true" className="size-4 text-ink-muted" />
            <span className="sr-only">to</span>
            <StatusBadge word={newStatus} />
          </>
        )}
      </p>
      <SelectField
        label="New status"
        value={newStatus ?? ""}
        onChange={(value) => {
          setWorkerID(null);
          setNewStatus((value || null) as OrderStatus | null);
        }}
        options={[...(newStatus ? [] : [{ value: "", label: "Choose a status" }]), ...groups]}
      />
      {isForChoice && option?.workerRole && !option.blockedReason && (
        <SelectField
          label={isPicking ? "Warehouse Worker" : "Delivery Worker"}
          value={change!.workerID === null ? "" : String(change!.workerID)}
          onChange={(value) => setWorkerID(Number(value))}
          options={change!.workers.map((worker) => workerOption(worker, isPicking))}
          help={isPicking ? "Picks the order from now on." : "Has the package from now on."}
        />
      )}
      <section aria-labelledby={effectsID} aria-busy={!ready} className="min-h-[132px] rounded-control bg-sunken px-4 py-3.5">
        <h3 id={effectsID} className="text-part-title font-[650]">
          What this changes
        </h3>
        {newStatus && change && option && isForChoice ? (
          <ul className={cn("mt-2 space-y-1.5", !ready && "opacity-50")}>
            {(change.effects.length ? change.effects : ["Only the status of the order."]).map((effect) => (
              <li key={effect} className="flex gap-2.5">
                <ArrowRight aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-muted" />
                <span className={cn("min-w-0 [overflow-wrap:anywhere]", effect.startsWith(REFUND) && "font-bold tabular")}>{keepCodes(effect)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-ink-muted">
            {!newStatus ? "Shown here as soon as you choose a status." : ready && loaded.error ? "This could not be worked out." : "Working out what changes…"}
          </p>
        )}
      </section>
      <p role="status" className="sr-only">
        {ready && isForChoice && newStatus && change ? `What this changes is ready: ${plural(change.effects.length, "point")}.` : ""}
      </p>
      <MessagePlace
        message={
          ready && loaded.error
            ? {
                kind: "error",
                text: (
                  <>
                    <p>{loaded.error}</p>
                    <Button small className="mt-2" onClick={() => setAttempt((n) => n + 1)}>
                      Try again
                    </Button>
                  </>
                ),
              }
            : null
        }
      />
      <ReasonField value={reason} onChange={setReason} help="At least 5 characters. Admins see it in the timeline and in the logs." />
    </ConfirmDialog>
  );
}
