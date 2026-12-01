// Pay for order (form page, DESIGN_PLAN_CLIENT 4.4): the checkout box first (the action), what is paid for
// beside it from 1024 px and under it on phones. An order that is no longer unpaid says where it stands.

import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { XCircle } from "lucide-react";
import { BackLink, ButtonLink, EmptyState, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { ResultCard } from "../../shared/components/ResultCard";
import { Summary } from "../../shared/components/Summary";
import { handleLiveAccessError, useClientSession } from "../../shared/liveSession";
import { useLoad } from "../../shared/lib/useLoad";
import { now } from "../../shared/lib/clock";
import { formatMoney } from "../../shared/lib/format";
import { notifyClientDataChanged, readClientOrder } from "../api/client";
import type { OrderDetails } from "../api/types";
import { orderLink } from "../lib/orderGroups";
import { acceptedPayment, timeLeft } from "../lib/orderView";
import { clearPendingCheckout, PENDING_CHECKOUT_MAX_AGE, readPendingCheckout } from "../lib/pendingCheckout";
import { CheckoutBox } from "../components/CheckoutBox";
import { LoadFailed, OrderNotFound, PageLoading } from "../components/PageStates";

const POLL_INTERVAL = 3_000;
const POLL_DURATION = 120_000;
const CHECKOUT_WINDOW = 30 * 60_000;

export function PayPage() {
  const reference = useParams().reference ?? "";
  const username = useClientSession()?.username;
  if (!username) return null;
  return <PayOrder key={JSON.stringify([reference, username])} reference={reference} username={username} />;
}

function PayOrder({ reference, username }: { reference: string; username: string }) {
  const details = useLoad(() => readClientOrder(reference), [reference]);
  const reload = details.reload;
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
  const payment = acceptedPayment(order.paymentAttempts);
  const openAttempt = pending ? order.paymentAttempts.findLast((attempt) => attempt.status === "PENDING") : null;
  const paymentCheck = pending ? {
    timedOut,
    holdUntil: openAttempt && deadline !== null ? Math.min(openAttempt.createdAt + CHECKOUT_WINDOW, deadline) : null,
    checkAgain: () => {
      setTimedOut(false);
      setRound((value) => value + 1);
    },
  } : null;

  return (
    <>
      <PageHeader
        back={back}
        title={title}
        count={
          awaitingPayment && deadline !== null ? (
            <>
              <span className="tabular">{formatMoney(order.totalAmountHkd)}</span>, pay by <TimeText time={deadline} /> ({timeLeft(deadline, now())})
            </>
          ) : undefined
        }
      />
      {!awaitingPayment && order.orderStatus !== "CANCELLED" && payment ? (
        <ResultCard
          title={`Order ${reference} is paid`}
          facts={[
            ["Paid", <span key="a" className="tabular">{formatMoney(order.totalAmountHkd)}</span>],
            ["Confirmed", <TimeText key="t" time={payment.acceptedAt} />],
            ["Now", <StatusBadge key="s" word={order.orderStatus} />],
          ]}
          actions={
            <>
              <ButtonLink level="main" to={orderLink(reference)}>
                Open order {reference}
              </ButtonLink>
              <ButtonLink to="/client/place-order">Place another order</ButtonLink>
            </>
          }
        >
          The payment provider confirmed your payment. Next, the warehouse picks your items.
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
              <TextLink to={orderLink(reference)}>Open order {reference}</TextLink> to see why.
            </EmptyState>
          ) : (
            <SlipBody>
              <StatusBadge word={order.orderStatus} />
              <p className="mt-2"><TextLink to={orderLink(reference)}>Open order {reference}</TextLink> to see its current status.</p>
            </SlipBody>
          )}
        </Slip>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
          <CheckoutBox order={order} username={username} onPaid={reload} paymentCheck={paymentCheck} />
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
