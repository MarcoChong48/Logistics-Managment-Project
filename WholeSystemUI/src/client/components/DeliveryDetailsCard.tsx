// The delivery details of one order (MASTER 19.2). While its package is on the way back, the client can change where it goes next
// (CHANGE_PLAN.md 4.7): then the card stands at the top of the Order page and holds the button.

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button, FactList, MessagePlace, Note, Slip, SlipBody, SlipHeader } from "../../shared/components/ui";
import { afterClose } from "../../shared/components/ConfirmDialog";
import { Dialog } from "../../shared/components/Dialog";
import { useToast } from "../../shared/components/Toast";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";
import { changeOrderDeliveryDetails } from "../api/client";
import { deliveryFieldProblem, type DeliveryField } from "../api/rules";
import type { AfterFailure, OrderDeliveryDetails } from "../api/types";
import { useUnsavedWarning } from "../lib/useUnsavedWarning";
import { DeliveryDetailsFields, type DeliveryErrors, type DeliveryValues } from "./DeliveryDetailsFields";

function DetailsWindow({ reference, details, onClose, onDone }: { reference: string; details: OrderDeliveryDetails | null; onClose: () => void; onDone: (saved: boolean, message: string) => void }) {
  const [saved] = useState<DeliveryValues>({ recipientName: details?.recipientName ?? "", contactPhone: details?.phone ?? "", deliveryAddress: details?.address ?? "" });
  const [values, setValues] = useState(saved);
  const [errors, setErrors] = useState<DeliveryErrors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [refused, setRefused] = useState(0);
  useFocusFirstInvalid(refused);
  useUnsavedWarning((Object.keys(values) as DeliveryField[]).some((field) => values[field] !== saved[field]));

  const refuse = (found: DeliveryErrors) => {
    setErrors(found);
    setRefused((n) => n + 1);
  };

  const save = async () => {
    const found = Object.fromEntries((Object.keys(values) as DeliveryField[]).map((field) => [field, deliveryFieldProblem(field, values[field], true)]));
    if (Object.values(found).some(Boolean)) return refuse(found);
    setBusy(true);
    setMessage(null);
    const answer = await changeOrderDeliveryDetails(reference, values);
    setBusy(false);
    if (answer.ok) onDone(true, `The delivery details of order ${reference} are saved.`);
    // The package was picked up again meanwhile, so there is nothing left to change here.
    else if (answer.code === "CLIENT_ORDER_DETAILS_LOCKED") onDone(false, answer.message);
    else if (answer.field) refuse({ [answer.field]: answer.message });
    else setMessage(answer.message);
  };

  return (
    <Dialog
      title={`Change delivery details of order ${reference}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button level="main" busy={busy} busyText="Saving…" onClick={save}>
            Save delivery details
          </Button>
        </>
      }
    >
      <p>The next delivery of this order uses these details. Your saved delivery details for new orders stay as they are.</p>
      <DeliveryDetailsFields
        idPrefix="orderDetails"
        values={values}
        errors={errors}
        disabled={busy}
        onChange={(field, value) => {
          setValues((v) => ({ ...v, [field]: value }));
          setErrors((e) => ({ ...e, [field]: null }));
        }}
      />
      <MessagePlace message={message ? { kind: "error", text: message } : null} />
    </Dialog>
  );
}

/** Why the package comes back, and what that means for the client. */
function nextDelivery({ attemptCount, failureReason }: AfterFailure): string {
  const failed = failureReason && `${attemptCount > 1 ? `${attemptCount} deliveries failed.` : "The delivery failed."} ${failureReason}`;
  return [failed, "The next delivery uses these details."].filter(Boolean).join(" ");
}

export function DeliveryDetailsCard({ reference, details, after, onChanged }: { reference: string; details: OrderDeliveryDetails | null; after: AfterFailure | null; onChanged: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const canChange = after?.canChangeDetails === true;

  return (
    <Slip labelledBy="deliveryTitle">
      <SlipHeader title="Delivery details" titleID="deliveryTitle" count={details && details.version > 1 ? "Changed for this order" : undefined} />
      <SlipBody className="space-y-4">
        {canChange && <p>{nextDelivery(after)}</p>}
        <div className="flex flex-wrap items-end justify-between gap-4">
          {details ? (
            <FactList
              className="min-w-0 flex-1 basis-64"
              columns={canChange ? 3 : 1}
              facts={[
                ["Recipient", details.recipientName],
                ["Contact phone", <span key="p" className="tabular">{details.phone}</span>],
                ["Full delivery address", <span key="a" className="whitespace-pre-line">{details.address}</span>],
              ]}
            />
          ) : (
            <p className="text-ink-muted">No delivery details are recorded for this order.</p>
          )}
          {canChange && (
            <Button icon={<Pencil aria-hidden="true" className="size-4" />} className="max-sm:w-full" onClick={() => setOpen(true)}>
              Change delivery details
            </Button>
          )}
        </div>
        <Note>{canChange ? "You can change them until your package is picked up again." : "These details belong to this order. Changing your saved delivery details does not change them."}</Note>
      </SlipBody>
      {open && (
        <DetailsWindow
          reference={reference}
          details={details}
          onClose={() => setOpen(false)}
          onDone={(saved, message) => {
            setOpen(false);
            afterClose(() => toast.show(saved ? "success" : "information", message));
            onChanged();
          }}
        />
      )}
    </Slip>
  );
}
