// The checkout box (MASTER 19.2): the payment card of "Pay for order". It shows one state at a time with at most one main button, and it finds a
// payment again that was left open. A payment counts only when the order's own state says so; coming back from a payment page confirms nothing.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Clock, ExternalLink } from "lucide-react";
import { Button, ButtonLink, InlineMessage, Note, Slip, SlipBody, SlipHeader, buttonClass } from "../../shared/components/ui";
import { handleLiveAccessError } from "../../shared/liveSession";
import { now } from "../../shared/lib/clock";
import { formatClock, formatMoney } from "../../shared/lib/format";
import { cn } from "../../shared/lib/cn";
import { startCheckout } from "../api/client";
import type { Checkout, OrderDetails } from "../api/types";
import { orderLink } from "../lib/orderGroups";
import { openPaymentUntil } from "../lib/orderView";
import { savePendingCheckout } from "../lib/pendingCheckout";
import { TestPaymentWindow } from "./TestPaymentWindow";

function HoldTimer({ until }: { until: number }) {
  const [clock, setClock] = useState(() => now());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = until - clock;
  if (left <= 0) return null;
  const last = left <= 120_000;
  const seconds = Math.ceil(left / 1000);
  const text = last ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left` : `${Math.ceil(left / 60_000)} min left`;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Clock aria-hidden="true" className="size-4 text-ink-muted" />
      <span>
        Your items are held for you until <span className="font-semibold tabular">{formatClock(until)}</span>
      </span>
      <span role="timer" aria-live="off" className={cn("rounded-full tabular", last ? "bg-apricot-tint px-2.5 py-0.5 font-semibold text-terracotta" : "text-ink-muted")}>
        {text}
      </span>
    </p>
  );
}

interface CheckoutBoxProps {
  order: OrderDetails;
  username: string;
  /** The order may have changed: read it again. */
  onChanged: () => void;
  /** The test payment was answered. Not accepted: it is refunded in full. */
  onPaid: (accepted: boolean) => void;
  /** Back from the payment provider's page: the order is read until the payment is confirmed. */
  paymentCheck: { timedOut: boolean; checkAgain: () => void } | null;
}

export function CheckoutBox({ order, username, onChanged, onPaid, paymentCheck }: CheckoutBoxProps) {
  const [starting, setStarting] = useState(false);
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [windowOpen, setWindowOpen] = useState(false);
  const [paid, setPaid] = useState(false);
  const [closed, setClosed] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; stock: boolean } | null>(null);
  const active = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const until = openPaymentUntil(order, now());
  const unavailable = checkout !== null && !checkout.providerCheckoutAvailable;

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  // An open payment ends after at most 30 minutes; then the box offers to start again.
  useEffect(() => {
    if (until === null) return;
    const timer = window.setTimeout(() => {
      setWindowOpen(false);
      setClosed(`The payment page closed at ${formatClock(until)}. If you have not paid, start the payment again.`);
      onChanged();
    }, until - now() + 50);
    return () => window.clearTimeout(timer);
  }, [until, onChanged]);

  const openProvider = (url: string) => {
    savePendingCheckout(order.orderReference, username);
    window.location.assign(url);
  };

  /** Starts the payment, or finds the one that is still open. */
  const start = async () => {
    setStarting(true);
    setError(null);
    const answer = await startCheckout(order.orderReference);
    if (!active.current) return;
    setStarting(false);
    if (!answer.ok || !answer.data) {
      if (handleLiveAccessError(answer)) return;
      setError({ text: answer.message, stock: answer.code === "CLIENT_ORDER_STOCK_UNAVAILABLE" });
      if (answer.status === 409) onChanged();
      return;
    }
    setClosed(null);
    setCheckout(answer.data);
    if (answer.data.checkoutProvider === "TEST") setWindowOpen(true);
    else if (answer.data.checkoutUrl) openProvider(answer.data.checkoutUrl);
  };

  const providerUrl = until !== null ? checkout?.checkoutUrl : undefined;

  return (
    <Slip labelledBy="checkoutTitle">
      <SlipHeader title="Payment" titleID="checkoutTitle" />
      <SlipBody className="space-y-4">
        <div aria-live="polite" className="space-y-4">
          {paid || (paymentCheck && !paymentCheck.timedOut) ? (
            <InlineMessage kind="information">Checking your payment… Your order moves on as soon as the payment provider confirms it.</InlineMessage>
          ) : paymentCheck ? (
            <InlineMessage kind="information">The payment provider has not confirmed your payment yet. If you paid, this order moves on by itself.</InlineMessage>
          ) : unavailable ? (
            <InlineMessage kind="information">Online payment is not switched on yet, so this order cannot be paid here.</InlineMessage>
          ) : until !== null ? (
            <p>Your payment is still open.</p>
          ) : closed ? (
            <InlineMessage kind="information">{closed}</InlineMessage>
          ) : (
            <p>When you start, your items are held for you for 30 minutes while you pay.</p>
          )}
          {until !== null && !paid && (!paymentCheck || paymentCheck.timedOut) && <HoldTimer until={until} />}
          {error && <InlineMessage kind="error">{error.text}</InlineMessage>}
        </div>

        {paymentCheck ? (
          paymentCheck.timedOut && (
            <Button level="main" className="w-full sm:w-auto" onClick={paymentCheck.checkAgain}>
              Check again
            </Button>
          )
        ) : providerUrl ? (
          <a
            href={providerUrl}
            className={buttonClass("main", false, "w-full sm:w-auto")}
            onClick={(event) => {
              event.preventDefault();
              openProvider(providerUrl);
            }}
          >
            <span>Open the payment page</span>
            <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        ) : (
          !paid &&
          !unavailable && (
            <Button ref={button} level="main" className="w-full sm:w-auto" busy={starting} busyText="Opening the payment…" onClick={start}>
              {until !== null ? "Continue the payment" : closed ? "Start the payment again" : `Pay ${formatMoney(order.totalAmountHkd)}`}
            </Button>
          )
        )}

        {error?.stock && (
          <ButtonLink to={orderLink(order.orderReference)} className="w-full sm:w-auto">
            Open the order to cancel it
          </ButtonLink>
        )}
        <Note>A payment counts only when the payment provider confirms it. Pay by the deadline: unpaid orders are cancelled after 24 hours.</Note>
      </SlipBody>
      {windowOpen && checkout && (
        <TestPaymentWindow
          checkout={checkout}
          returnFocus={() => button.current ?? document.getElementById("main")}
          onLeave={() => setWindowOpen(false)}
          onPaid={(accepted) => {
            setWindowOpen(false);
            setPaid(accepted);
            onPaid(accepted);
          }}
          onClosed={(message) => {
            setWindowOpen(false);
            setClosed(message);
            onChanged();
          }}
        />
      )}
    </Slip>
  );
}
