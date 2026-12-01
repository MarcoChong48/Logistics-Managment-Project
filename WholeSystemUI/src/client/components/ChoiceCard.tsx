// The choice card (MASTER 19.2): on the Order page of a failed delivery, "Choose what happens next". The
// client may correct this order's delivery details and request redelivery or cancellation once the package is
// back at the warehouse (PROJECT_DETAILS 4.5). GAP: no Client endpoint exists yet (migration file Part 4).

import { useId, useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { Button, FactList, InlineMessage, Note, Part, Slip, SlipBody, StatusBadge, TimeText } from "../../shared/components/ui";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { Dialog } from "../../shared/components/Dialog";
import { MessagePlace } from "../../shared/components/ui";
import { useToast } from "../../shared/components/Toast";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";
import { formatMoney } from "../../shared/lib/format";
import { changeOrderDeliveryDetails, requestCancellation, requestRedelivery } from "../api/client";
import { deliveryFieldProblem, type DeliveryField } from "../api/rules";
import type { AfterFailure, OrderDeliveryDetails } from "../api/types";
import { DeliveryDetailsFields, type DeliveryErrors, type DeliveryValues } from "./DeliveryDetailsFields";

function DetailsWindow({ reference, details, onClose, onSaved }: { reference: string; details: OrderDeliveryDetails | null; onClose: () => void; onSaved: (message: string) => void }) {
  const [values, setValues] = useState<DeliveryValues>({ recipientName: details?.recipientName ?? "", contactPhone: details?.phone ?? "", deliveryAddress: details?.address ?? "" });
  const [errors, setErrors] = useState<DeliveryErrors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [refused, setRefused] = useState(0);
  useFocusFirstInvalid(refused);

  const save = async () => {
    const found: DeliveryErrors = {};
    (Object.keys(values) as DeliveryField[]).forEach((field) => (found[field] = deliveryFieldProblem(field, values[field], true)));
    setErrors(found);
    if (Object.values(found).some(Boolean)) {
      setRefused((n) => n + 1);
      return;
    }
    setBusy(true);
    setMessage(null);
    const answer = await changeOrderDeliveryDetails(reference, values);
    setBusy(false);
    if (answer.ok) {
      onSaved(answer.message);
      return;
    }
    if (answer.field) {
      setErrors({ [answer.field]: answer.message });
      setRefused((n) => n + 1);
    } else setMessage(answer.message);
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
        onChange={(field, value) => {
          setValues((v) => ({ ...v, [field]: value }));
          setErrors((e) => ({ ...e, [field]: null }));
        }}
      />
      <MessagePlace message={message ? { kind: "error", text: message } : null} />
    </Dialog>
  );
}

const REQUEST_WORDS = { REDELIVER: "Redelivery", CANCEL: "Cancellation" } as const;

export function ChoiceCard({ reference, after, details, paidAmount, onChanged }: { reference: string; after: AfterFailure; details: OrderDeliveryDetails | null; paidAmount: number | null; onChanged: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState<"details" | "redeliver" | "cancel" | null>(null);
  const reasonID = useId();
  const request = after.request;
  const blocked = !after.canRequest;
  const approvedRedelivery = request?.type === "REDELIVER" && request.status === "APPROVED";
  const waiting = request?.status === "PENDING";
  const title = approvedRedelivery ? "Redelivery" : waiting ? "Your request" : "Choose what happens next";

  const done = (message: string) => {
    setOpen(null);
    afterClose(() => toast.show("success", message));
    onChanged();
  };

  const facts: Array<[string, ReactNode]> = [
    ["Delivery failed", <TimeText key="f" time={after.failedAt} />],
    ["Reason", after.failureReason],
    ["Your package", after.packageBack ? <span key="p">Back at the warehouse since <TimeText time={after.returnedAt} /></span> : "On its way back to the warehouse"],
  ];

  return (
    <Slip id="choice" labelledBy="choiceTitle" className="scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-3.5 md:px-5">
        <h2 id="choiceTitle" tabIndex={-1} className="scroll-mt-20 text-card-title font-[650] outline-none">
          {title}
        </h2>
      </div>
      <SlipBody className="space-y-4">
        <FactList facts={facts} columns={3} />
        {after.attemptCount > 1 && <Note>This order could not be delivered {after.attemptCount} times. Check the delivery details carefully before you ask for another try.</Note>}

        {request && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control bg-sunken px-3.5 py-2.5">
            <span className="font-semibold">{REQUEST_WORDS[request.type]} requested</span>
            <StatusBadge word={request.status} />
            <span className="text-small text-ink-muted">
              <TimeText time={request.submittedAt} />
              {request.recordedByAdmin ? ", recorded by the shop after your call" : ""}
            </span>
            {request.status === "PENDING" && <p className="w-full text-small text-ink-muted">The shop reviews it next. The answer shows here and in your notifications.</p>}
            {request.status === "REJECTED" && request.note && <p className="w-full text-small text-ink-muted">Reason: “{request.note}”. You can choose again.</p>}
            {approvedRedelivery && <p className="w-full text-small text-ink-muted">The delivery details below are locked for this delivery.</p>}
          </div>
        )}

        <Part title={details && details.version > 1 ? "Delivery details, changed for this order" : "Delivery details"}>
          <div className="flex flex-wrap items-start justify-between gap-3 px-3.5 py-3">
            {details ? (
              <dl className="grid min-w-0 gap-x-8 gap-y-2 sm:grid-cols-[auto_1fr]">
                <dt className="text-small text-ink-muted">Recipient</dt>
                <dd className="font-medium">{details.recipientName}</dd>
                <dt className="text-small text-ink-muted">Phone</dt>
                <dd className="font-medium tabular">{details.phone}</dd>
                <dt className="text-small text-ink-muted">Address</dt>
                <dd className="whitespace-pre-line break-words font-medium">{details.address}</dd>
              </dl>
            ) : (
              <p className="text-ink-muted">No delivery details are recorded for this order.</p>
            )}
            {after.canChangeDetails && (
              <Button small icon={<Pencil aria-hidden="true" className="size-4" />} onClick={() => setOpen("details")}>
                Change delivery details
              </Button>
            )}
          </div>
        </Part>

        {!approvedRedelivery && !waiting && (
          <div>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap [&>*]:max-sm:w-full">
              <Button level="main" blocked={blocked} aria-describedby={blocked ? reasonID : undefined} onClick={() => setOpen("redeliver")}>
                Request redelivery
              </Button>
              <Button level="danger" blocked={blocked} aria-describedby={blocked ? reasonID : undefined} onClick={() => setOpen("cancel")}>
                Request cancellation
              </Button>
            </div>
            {blocked && after.blockedReason && (
              <p id={reasonID} className="mt-2 text-small text-ink-muted">
                {after.blockedReason}
              </p>
            )}
          </div>
        )}
      </SlipBody>

      {open === "details" && <DetailsWindow reference={reference} details={details} onClose={() => setOpen(null)} onSaved={done} />}
      {open === "redeliver" && (
        <ConfirmDialog
          title={`Request redelivery of order ${reference}?`}
          confirmLabel="Request redelivery"
          busyLabel="Requesting…"
          onConfirm={() => requestRedelivery(reference)}
          onSuccess={(r) => done(r.message)}
          onClose={() => setOpen(null)}
        >
          <p>The shop reviews your request. Once it is approved, the package goes out again to these details:</p>
          {details && (
            <div className="rounded-control bg-sunken px-3.5 py-2.5">
              <p className="font-semibold">{details.recipientName}</p>
              <p className="tabular">{details.phone}</p>
              <p className="whitespace-pre-line">{details.address}</p>
            </div>
          )}
          <p className="text-small text-ink-muted">They can still be changed on the order page (“Change delivery details”) until the redelivery is approved.</p>
        </ConfirmDialog>
      )}
      {open === "cancel" && (
        <ConfirmDialog
          title={`Request cancellation of order ${reference}?`}
          confirmLabel="Request cancellation"
          busyLabel="Requesting…"
          level="danger-filled"
          closeLabel="Close"
          onConfirm={() => requestCancellation(reference)}
          onSuccess={(r) => done(r.message)}
          onClose={() => setOpen(null)}
        >
          <FactList
            facts={[
              ["Order", "Stays as it is until the shop approves the cancellation, then it is cancelled for good."],
              ["Refund", paidAmount !== null ? `A full refund of ${formatMoney(paidAmount)} is requested once the cancellation is approved.` : "Nothing was paid, so there is nothing to refund."],
            ]}
          />
          <InlineMessage kind="information">A refund shows as refunded only after the payment provider confirms it.</InlineMessage>
        </ConfirmDialog>
      )}
    </Slip>
  );
}
