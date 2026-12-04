// The test payment window (MASTER 19.2): the payment page of the test payment provider, on the sample data and on a live system that has test
// payments switched on (CHANGE_PLAN.md 4.4). No card and no money are involved, and the window says so.

import { useState } from "react";
import { Dialog } from "../../shared/components/Dialog";
import { Button, InlineMessage, MessagePlace } from "../../shared/components/ui";
import { formatClock, formatMoney } from "../../shared/lib/format";
import { answerTestPayment } from "../api/client";
import type { Checkout } from "../api/types";

interface TestPaymentWindowProps {
  checkout: Checkout;
  returnFocus: () => HTMLElement | null;
  onLeave: () => void;
  /** Not accepted: the order had changed, and the payment is refunded in full. */
  onPaid: (accepted: boolean) => void;
  /** The payment page is over: nothing in this window works any more. */
  onClosed: (message: string) => void;
}

export function TestPaymentWindow({ checkout, returnFocus, onLeave, onPaid, onClosed }: TestPaymentWindowProps) {
  const [busy, setBusy] = useState<"PAY" | "DECLINE" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const answer = async (outcome: "PAY" | "DECLINE") => {
    setBusy(outcome);
    setMessage(null);
    const result = await answerTestPayment(checkout.checkoutId, outcome);
    setBusy(null);
    if (result.ok) onPaid(result.data?.accepted === true);
    else if (result.status === 404 || result.status === 409) onClosed(result.message);
    else setMessage(result.message);
  };

  return (
    <Dialog
      title={<span className="[overflow-wrap:anywhere]">Pay for order {checkout.orderReference}</span>}
      onClose={() => busy === null && onLeave()}
      returnFocus={returnFocus}
      wide
      footer={
        <>
          <Button onClick={onLeave} disabled={busy !== null}>
            Leave without paying
          </Button>
          <Button onClick={() => answer("DECLINE")} busy={busy === "DECLINE"} busyText="Trying the card…" disabled={busy === "PAY"}>
            Use a declined test card
          </Button>
          <Button level="main" onClick={() => answer("PAY")} busy={busy === "PAY"} busyText="Paying…" disabled={busy === "DECLINE"}>
            Pay with a test card
          </Button>
        </>
      }
    >
      <InlineMessage kind="information">Test payment. No real money moves.</InlineMessage>
      <div className="rounded-control bg-sunken px-3.5 py-3">
        <p className="text-small text-ink-muted">Amount</p>
        <p className="text-[26px] font-bold leading-8 tabular">{formatMoney(checkout.amountHkd)}</p>
        <p className="mt-1 text-small text-ink-muted">
          Your items are held for you until <span className="tabular">{formatClock(checkout.checkoutExpiresAt)}</span>.
        </p>
      </div>
      <MessagePlace message={message ? { kind: "error", text: message } : null} />
    </Dialog>
  );
}
