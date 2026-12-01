// The test payment page (MASTER 19.2, test mode only): a window that stands in for the payment provider's own
// page while no provider is connected. On the live backend the provider's hosted page takes its place.

import { useState } from "react";
import { Dialog } from "../../shared/components/Dialog";
import { Button, Flag, MessagePlace, Note } from "../../shared/components/ui";
import { formatMoney } from "../../shared/lib/format";
import { answerTestPayment } from "../api/client";

export function TestPaymentWindow({ checkoutId, reference, amount, onClose, onPaid }: { checkoutId: string; reference: string; amount: number; onClose: () => void; onPaid: (message: string) => void }) {
  const [busy, setBusy] = useState<"PAY" | "DECLINE" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const answer = async (outcome: "PAY" | "DECLINE") => {
    setBusy(outcome);
    setMessage(null);
    const result = await answerTestPayment(checkoutId, outcome);
    setBusy(null);
    if (result.ok) onPaid(result.message);
    else setMessage(result.message);
  };

  return (
    <Dialog
      title={
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          Test payment page <Flag family="waiting">Test mode</Flag>
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy !== null}>
            Leave the payment page
          </Button>
          <Button onClick={() => answer("DECLINE")} busy={busy === "DECLINE"} busyText="Trying the card…" disabled={busy === "PAY"}>
            Use a declined test card
          </Button>
          <Button level="main" onClick={() => answer("PAY")} busy={busy === "PAY"} busyText="Paying…" disabled={busy === "DECLINE"}>
            Pay with test card
          </Button>
        </>
      }
    >
      <div className="rounded-control bg-sunken px-3.5 py-3">
        <p className="text-small text-ink-muted">Amount</p>
        <p className="text-[26px] font-bold leading-8 tabular">{formatMoney(amount)}</p>
        <p className="mt-1 text-small text-ink-muted">Order {reference}</p>
      </div>
      <Note>This window stands in for the payment provider while none is connected. No real card or money is used.</Note>
      <MessagePlace message={message ? { kind: "error", text: message } : null} />
    </Dialog>
  );
}
