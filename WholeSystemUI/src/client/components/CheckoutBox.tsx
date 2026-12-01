// The checkout box (MASTER 19.2): the payment card of "Pay for order". One state at a time, each with its words
// and at most one main button. A payment is shown as accepted only after the payment provider confirmed it
// (the order's own state says so); coming back from the payment page confirms nothing.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Clock, ExternalLink } from "lucide-react";
import { Button, ButtonLink, InlineMessage, MessagePlace, Note, Slip, SlipBody, SlipHeader, buttonClass } from "../../shared/components/ui";
import { afterClose } from "../../shared/components/ConfirmDialog";
import { useToast } from "../../shared/components/Toast";
import { LMS_LIVE } from "../../shared/liveMode";
import { handleLiveAccessError } from "../../shared/liveSession";
import { now } from "../../shared/lib/clock";
import { formatClock, formatMoney } from "../../shared/lib/format";
import { cn } from "../../shared/lib/cn";
import { startCheckout } from "../api/client";
import type { Checkout, OrderDetails } from "../api/types";
import { orderLink } from "../lib/orderGroups";
import { savePendingCheckout } from "../lib/pendingCheckout";
import { TestPaymentWindow } from "./TestPaymentWindow";

type State = "idle" | "starting" | "open" | "checking" | "ended" | "unavailable";

function HoldTimer({ until, hideWhenEnded = false }: { until: number; hideWhenEnded?: boolean }) {
  const [clock, setClock] = useState(() => now());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = until - clock;
  if (hideWhenEnded && left <= 0) return null;
  const minutes = Math.max(0, Math.ceil(left / 60_000));
  const last = left <= 120_000;
  const seconds = Math.max(0, Math.ceil(left / 1000));
  const text = last ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left` : `${minutes} min left`;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Clock aria-hidden="true" className="size-4 text-ink-muted" />
      <span>
        Held for you until <span className="font-semibold tabular">{formatClock(until)}</span>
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
  onPaid: () => void;
  paymentCheck: { timedOut: boolean; holdUntil: number | null; checkAgain: () => void } | null;
}

export function CheckoutBox({ order, username, onPaid, paymentCheck }: CheckoutBoxProps) {
  const toast = useToast();
  const amount = formatMoney(order.totalAmountHkd);
  const hasOpenAttempt = order.paymentAttempts.some((a) => a.status === "PENDING");
  const [state, setState] = useState<State>("idle");
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [windowOpen, setWindowOpen] = useState(false);
  const [error, setError] = useState<{ text: string; stock: boolean } | null>(null);
  const [tick, setTick] = useState(0);
  const active = useRef(false);

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  // The window of an open checkout ends after at most 30 minutes; then the box offers to start again.
  useEffect(() => {
    if (state !== "open" || !checkout) return;
    const wait = checkout.checkoutExpiresAt - now();
    if (wait <= 0) {
      setState("ended");
      setWindowOpen(false);
      return;
    }
    const timer = window.setTimeout(() => setTick((t) => t + 1), Math.min(wait + 50, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [state, checkout, tick]);

  const openProvider = (url: string) => {
    savePendingCheckout(order.orderReference, username);
    window.location.assign(url);
  };

  const start = async () => {
    setState("starting");
    setError(null);
    const answer = await startCheckout(order.orderReference);
    if (!active.current) return;
    if (!answer.ok || !answer.data) {
      setState("idle");
      if (handleLiveAccessError(answer)) return;
      setError({ text: answer.message, stock: answer.code === "CLIENT_ORDER_STOCK_UNAVAILABLE" });
      return;
    }
    setCheckout(answer.data);
    if (!answer.data.providerCheckoutAvailable || !answer.data.checkoutUrl) {
      setState("unavailable");
      return;
    }
    setState("open");
    if (answer.data.checkoutUrl.startsWith("stand-in:")) setWindowOpen(true);
    else openProvider(answer.data.checkoutUrl);
  };

  const paid = (message: string) => {
    setWindowOpen(false);
    setState("checking");
    afterClose(() => {
      toast.show("success", message);
      onPaid();
    });
  };

  const standIn = checkout?.checkoutUrl?.startsWith("stand-in:") ?? false;

  return (
    <Slip labelledBy="checkoutTitle">
      <SlipHeader title="Payment" titleID="checkoutTitle" />
      <SlipBody className="space-y-4">
        <div aria-live="polite" className="space-y-4">
        {!paymentCheck && (state === "idle" || state === "starting") && (
          <>
            <p>
              {hasOpenAttempt
                ? "A payment page is already open for this order. Continue there, or it closes by itself after 30 minutes."
                : "When you start, your items are held for you for 30 minutes while you pay on the payment page."}
            </p>
            <Button level="main" className="w-full sm:w-auto" busy={state === "starting"} busyText="Opening the payment page…" onClick={start}>
              {hasOpenAttempt ? "Continue the payment" : `Pay ${amount}`}
            </Button>
          </>
        )}

        {!paymentCheck && state === "open" && checkout && (
          <>
            <HoldTimer until={checkout.checkoutExpiresAt} />
            {standIn ? (
              <Button level="main" className="w-full sm:w-auto" onClick={() => setWindowOpen(true)}>
                Open the payment page
              </Button>
            ) : (
              <a
                href={checkout.checkoutUrl}
                className={buttonClass("main", false, "w-full sm:w-auto")}
                onClick={(event) => {
                  event.preventDefault();
                  if (checkout.checkoutUrl) openProvider(checkout.checkoutUrl);
                }}
              >
                <span>Open the payment page</span>
                <ExternalLink aria-hidden="true" className="size-4" />
              </a>
            )}
            <p className="text-small text-ink-muted">If a card is declined, try another card before the time runs out. Your items stay held.</p>
          </>
        )}

        {(state === "checking" || (paymentCheck && !paymentCheck.timedOut)) && (
          <InlineMessage kind="information">Checking your payment… Your order moves on as soon as the payment provider confirms it.</InlineMessage>
        )}

        {paymentCheck?.timedOut && (
          <>
            <InlineMessage kind="information">The payment provider has not confirmed your payment yet. If you paid, this order moves on by itself.</InlineMessage>
            {paymentCheck.holdUntil !== null && <HoldTimer until={paymentCheck.holdUntil} hideWhenEnded />}
            <Button level="main" className="w-full sm:w-auto" onClick={paymentCheck.checkAgain}>Check again</Button>
          </>
        )}

        {!paymentCheck && state === "ended" && (
          <>
            <InlineMessage kind="information">
              {LMS_LIVE
                ? "The payment window ended. Open the order to see the latest payment status."
                : `The payment page closed at ${checkout ? formatClock(checkout.checkoutExpiresAt) : ""} without a payment. The held items were released.`}
            </InlineMessage>
            <Button level="main" className="w-full sm:w-auto" onClick={start}>
              Start the payment again
            </Button>
          </>
        )}

        {!paymentCheck && state === "unavailable" && checkout && (
          <>
            <InlineMessage kind="information">Online payment is not switched on yet, so this order cannot be paid here.</InlineMessage>
            <HoldTimer until={checkout.checkoutExpiresAt} hideWhenEnded={LMS_LIVE} />
          </>
        )}

        </div>
        <MessagePlace message={error ? { kind: "error", text: error.text } : null} />
        {error?.stock && (
          <ButtonLink to={orderLink(order.orderReference)} className="w-full sm:w-auto">
            Open the order to cancel it
          </ButtonLink>
        )}
        <Note>A payment counts only when the payment provider confirms it. Pay by the deadline: unpaid orders are cancelled after 24 hours.</Note>
      </SlipBody>
      {windowOpen && checkout && <TestPaymentWindow checkoutId={checkout.checkoutId} reference={order.orderReference} amount={checkout.amountHkd} onClose={() => setWindowOpen(false)} onPaid={paid} />}
    </Slip>
  );
}
