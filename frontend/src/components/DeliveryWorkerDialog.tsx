// Who collects a package that waits at the warehouse (CHANGE_PLAN.md 4.6): assign a Delivery Worker, or change the assigned one.

import { useState } from "react";
import { changeDeliveryWorker, loadDeliveryWorkers } from "../api/liveCases";
import { useWorkQuery, type DecidedRow } from "../api/liveWork";
import { ConfirmDialog, afterClose } from "./ConfirmDialog";
import { useToast } from "./Toast";
import { WorkQueryNotice } from "./WorkQueryNotice";
import { ReasonField, SelectField, reasonReady } from "./form";
import { Note, TextLink } from "./ui";

export function DeliveryWorkerDialog({ packageID, reference, assigned, onClose, onDone, returnFocus }: {
  packageID: number;
  reference: string;
  /** The assigned worker now, or null while the package waits for one. */
  assigned: string | null;
  onClose: () => void;
  onDone: (decision: DecidedRow) => void;
  returnFocus?: () => HTMLElement | null;
}) {
  const toast = useToast();
  const workers = useWorkQuery(loadDeliveryWorkers);
  const [worker, setWorker] = useState("");
  const [reason, setReason] = useState("");
  const others = workers.data?.filter((w) => w.username !== assigned) ?? [];
  const chosen = others.find((w) => String(w.id) === worker) ?? others[0];
  const action = assigned ? "Change Delivery Worker" : "Assign Delivery Worker";

  return (
    <ConfirmDialog
      title={`${assigned ? "Change the" : "Assign a"} Delivery Worker of package ${packageID}`}
      confirmLabel={action}
      busyLabel={assigned ? "Changing…" : "Assigning…"}
      canConfirm={reasonReady(reason) && Boolean(chosen)}
      requirement={chosen ? "Type a reason of at least 5 characters to continue." : undefined}
      onClose={onClose}
      returnFocus={returnFocus}
      onConfirm={() => changeDeliveryWorker(packageID, chosen!.id, reason)}
      onSuccess={({ message, data }) => {
        if (data) onDone(data);
        afterClose(() => toast.show("success", message));
      }}
    >
      <p className="[overflow-wrap:anywhere]">
        Package {packageID} of order {reference} waits at the warehouse. {assigned ? `${assigned} was to collect it. Both workers are told.` : "Nobody collects it yet. The worker is told."}
      </p>
      <WorkQueryNotice {...workers} />
      {chosen ? (
        <SelectField
          label="Delivery Worker"
          value={String(chosen.id)}
          onChange={setWorker}
          options={others.map((w) => ({ value: String(w.id), label: `${w.username} (${w.toCollect} to collect, ${w.held} held)` }))}
        />
      ) : (
        workers.data && (
          <Note>
            No other Delivery Worker is active. <TextLink to="/admin/users?role=DELIVERY_WORKER">Open Delivery Workers</TextLink>
          </Note>
        )
      )}
      <ReasonField value={reason} onChange={setReason} />
    </ConfirmDialog>
  );
}
