// Pay for order (form page, DESIGN_PLAN_CLIENT 4.4 and DESIGN_PLAN_CLIENT_CHANGES 4.1): the checkout box first (the action), what is paid for
// beside it from 1024 px and under it on phones. An order that is no longer unpaid says where it stands.

import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { XCircle } from "lucide-react";
import { BackLink, ButtonLink, EmptyState, MessagePlace, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { afterClose } from "../../shared/components/ConfirmDialog";
import { ResultCard } from "../../shared/components/ResultCard";
import { Summary } from "../../shared/components/Summary";
import { useToast } from "../../shared/components/Toast";
import { handleLiveAccessError, useClientSession } from "../../shared/liveSession";
import { useLoad } from "../../shared/lib/useLoad";
import { now } from "../../shared/lib/clock";
import { formatMoney } from "../../shared/lib/format";
import { notifyClientDataChanged, readClientOrder } from "../api/client";
import type { OrderDetails } from "../api/types";
import { orderLink } from "../lib/orderGroups";
import { countingPayment, refundText, timeLeft } from "../lib/orderView";
import { clearPendingCheckout, PENDING_CHECKOUT_MAX_AGE, readPendingCheckout } from "../lib/pendingCheckout";
import { CheckoutBox } from "../components/CheckoutBox";
import { LoadFailed, OrderNotFound, PageLoading } from "../components/PageStates";

const POLL_INTERVAL = 3_000;
const POLL_DURATION = 120_000;

export function PayPage() {
  const reference = useParams().reference ?? "";
  const username = useClientSession()?.username;
  if (!username) return null;
  return <PayOrder key={JSON.stringify([reference, username])} reference={reference} username={username} />;
}

function PayOrder({ reference, username }: { reference: string; username: string }) {
  const toast = useToast();
  const details = useLoad(() => readClientOrder(reference), [reference]);
  const reload = details.reload;
  // What became of a test payment: accepted, or refunded because the order had changed.
  const [paid, setPaid] = useState<boolean | null>(null);
  const [pending, setPending] = useState(() => {
    const entry = readPendingCheckout(username);
    return entry?.orderReference === reference ? entry : null;
  });
  const [checkedOrder, setCheckedOrder] = useState<OrderDetails | null>(null);
  const [round, setRound] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const order = details.data?.orderStatus === "AWAITING_PAYMENT" ? checkedOrder ?? details.data : details.data;
  const orderStatus = order?.orderStatus;

  useEffect(() => {
    if (!pending) return;
    if (orderStatus && orderStatus !== "AWAITING_PAYMENT") {
      clearPendingCheckout(pending);
      setPending(null);
      return;
    }
    const expiresAt = pending.savedAt + PENDING_CHECKOUT_MAX_AGE;
    const timer = window.setTimeout(() => {
      clearPendingCheckout(pending);
      setPending(null);
    }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pending, orderStatus]);

  useEffect(() => {
    if (!pending || orderStatus !== "AWAITING_PAYMENT" || timedOut) return;
    const deadline = Date.now() + POLL_DURATION;
    let stopped = false;
    let timer: number;

    const finish = () => {
      stopped = true;
      window.clearTimeout(timer);
      setTimedOut(true);
    };
    const canCheck = () => {
      if (stopped) return false;
      if (Date.now() < deadline) return true;
      finish();
      return false;
    };

    const check = async () => {
      if (!canCheck()) return;
      const started = Date.now();
      const answer = await readClientOrder(reference);
      if (!canCheck()) return;
      if (answer.ok && answer.data) {
        setCheckedOrder(answer.data);
        if (answer.data.orderStatus !== "AWAITING_PAYMENT") {
          notifyClientDataChanged();
          return;
        }
      } else if (handleLiveAccessError(answer)) {
        return;
      } else if (answer.status === 404) {
        clearPendingCheckout(pending);
        setPending(null);
        reload();
        return;
      }
      timer = window.setTimeout(check, Math.max(0, POLL_INTERVAL - (Date.now() - started)));
    };

    timer = window.setTimeout(check, round === 0 ? POLL_INTERVAL : 0);
    const cutoff = window.setTimeout(finish, POLL_DURATION);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(cutoff);
    };
  }, [orderStatus, pending, reference, reload, round, timedOut]);

  // The payment card is gone then, so the keyboard goes on at the result.
  useEffect(() => {
    if (paid !== null && orderStatus !== "AWAITING_PAYMENT") document.getElementById("main")?.focus({ preventScroll: true });
  }, [paid, orderStatus]);

  const back = (
    <BackLink to={orderLink(reference)} className="max-w-full [&>span]:min-w-0 [&>span]:whitespace-normal [&>span]:[overflow-wrap:anywhere]">
      Back to order {reference}
    </BackLink>
  );
  const title = <span className="[overflow-wrap:anywhere]">Pay for order {reference}</span>;

  if (details.status === "loading") return <PageLoading title={title} back={back} />;
  if (details.status === "error" && details.code === 404) return <OrderNotFound back={back} />;
  if (details.status === "error") return <LoadFailed title={title} message={details.message} onRetry={details.reload} back={back} />;
  if (!order) return null;
  const awaitingPayment = order.orderStatus === "AWAITING_PAYMENT";
  const deadline = order.paymentDeadline;
  const payment = countingPayment(order.paymentAttempts);
  // Money that comes back: from this payment, because the order had changed meanwhile, or from an earlier one.
  const refund = paid === false
    ? "The order changed before your payment arrived. Your payment is refunded in full."
    : awaitingPayment ? refundText(order.paymentAttempts, "Your earlier payment") : null;
  const paymentCheck = pending ? {
    timedOut,
    checkAgain: () => {
      setTimedOut(false);
      setRound((value) => value + 1);
    },
  } : null;

  const onPaid = (accepted: boolean) => {
    setPaid(accepted);
    if (accepted) afterClose(() => toast.show("success", `Order ${reference} is paid.`));
    reload();
  };

  return (
    <>
      <PageHeader
        back={back}
        title={title}
        count={
          awaitingPayment && deadline !== null ? (
            <>
              <span className="tabular">{formatMoney(order.totalAmountHkd)}</span>, pay by <TimeText time={deadline} /> <span className="whitespace-nowrap">({timeLeft(deadline, now())})</span>
            </>
          ) : undefined
        }
      />
      <MessagePlace message={refund ? { kind: "information", text: refund } : null} className={refund ? "mb-5 lg:mb-6" : undefined} />
      {!awaitingPayment && order.orderStatus !== "CANCELLED" && payment && paid !== false ? (
        <ResultCard
          title={`Order ${reference} is paid`}
          facts={[
            ["Paid", <span key="a" className="tabular">{formatMoney(order.totalAmountHkd)}</span>],
            ["Confirmed", <TimeText key="t" time={payment.acceptedAt} />],
            ["Now", <StatusBadge key="s" word={order.orderStatus} />],
          ]}
          actions={
            <>
              <ButtonLink level="main" to={orderLink(reference)} aria-label={`Open order ${reference}`}>
                Open order
              </ButtonLink>
              <ButtonLink to="/client/place-order">Place another order</ButtonLink>
            </>
          }
        >
          {order.orderStatus === "READY_FOR_PICKING" ? "The warehouse picks your items next." : "Open the order to see where it is now."}
        </ResultCard>
      ) : !awaitingPayment || (deadline === null && !paymentCheck) ? (
        <Slip>
          {order.orderStatus === "CANCELLED" ? (
            <EmptyState
              icon={<XCircle aria-hidden="true" className="size-7" />}
              title="This order is cancelled, so it cannot be paid."
              action={
                <ButtonLink level="main" to="/client/place-order">
                  Place a new order
                </ButtonLink>
              }
            >
              <TextLink to={orderLink(reference)}>Open the order</TextLink> to see why.
            </EmptyState>
          ) : (
            <SlipBody>
              <StatusBadge word={order.orderStatus} />
              <p className="mt-2"><TextLink to={orderLink(reference)}>Open the order</TextLink> to see its current status.</p>
            </SlipBody>
          )}
        </Slip>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
          <CheckoutBox order={order} username={username} onChanged={reload} onPaid={onPaid} paymentCheck={paymentCheck} />
          <Slip labelledBy="payItemsTitle">
            <SlipHeader title="What you pay for" titleID="payItemsTitle" count={order.items.length} />
            <SlipBody>
              <Summary
                label="Items to pay for"
                lines={order.items.map((item, index) => ({
                  key: `${item.sku}-${index}`,
                  name: (
                    <>
                      <span className="tabular">{item.quantity} ×</span> {item.name ?? "Product name unavailable"}
                    </>
                  ),
                  sub: `${formatMoney(item.unitPriceHkd)} each`,
                  amount: Math.round(item.quantity * item.unitPriceHkd * 100) / 100,
                }))}
                total={order.totalAmountHkd}
                note="The total includes delivery."
              />
            </SlipBody>
          </Slip>
        </div>
      )}
    </>
  );
}
