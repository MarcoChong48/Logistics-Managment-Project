// Order (detail page, MASTER 11.3, DESIGN_PLAN_CLIENT 4.3 and DESIGN_PLAN_CLIENT_CHANGES 4.2): where one order is, and the client's own step
// (pay, or change the delivery details while the package is on its way back); then the items, payment and refunds, delivery attempts and the
// tracking timeline. "Cancel order" while the backend allows it (canCancel).

import { useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { CreditCard, RefreshCw, XCircle } from "lucide-react";
import {
  BackLink,
  Button,
  ButtonLink,
  EmptyState,
  FactList,
  Note,
  PageHeader,
  Slip,
  SlipBody,
  SlipHeader,
  StatusBadge,
  TimeText,
} from "../../shared/components/ui";
import { Journey } from "../../shared/components/Journey";
import { Summary } from "../../shared/components/Summary";
import { groupByDay, Timeline } from "../../shared/components/Timeline";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { useToast } from "../../shared/components/Toast";
import { useLoad } from "../../shared/lib/useLoad";
import { now } from "../../shared/lib/clock";
import { formatClock, formatMoney } from "../../shared/lib/format";
import { cancelClientOrder, readAfterFailure, readClientOrder, readClientOrderTracking } from "../api/client";
import type { DeliveryAttemptRow, OrderDetails } from "../api/types";
import { clientJourney, countingPayment, eventText, openPaymentUntil, refundText, timeLeft } from "../lib/orderView";
import { payLink } from "../lib/orderGroups";
import { DeliveryDetailsCard } from "../components/DeliveryDetailsCard";
import { LoadFailed, OrderNotFound, PageLoading } from "../components/PageStates";

const back = <BackLink to="/client/orders">Back to my orders</BackLink>;

/** What a payment means that the provider has not answered yet. */
function pendingText(order: OrderDetails, isNewest: boolean): string {
  if (!isNewest || order.orderStatus !== "AWAITING_PAYMENT") return "This payment was not finished. If money still arrives, it is refunded in full.";
  const until = openPaymentUntil(order, now());
  return `${until === null ? "" : `Its payment page is open until ${formatClock(until)}. `}Nothing counts as paid until the payment provider confirms it.`;
}

/** Every payment of the order, the newest first. */
function PaymentsCard({ order }: { order: OrderDetails }) {
  const attempts = order.paymentAttempts.map((attempt, index) => ({ ...attempt, number: index + 1 })).reverse();
  return (
    <Slip labelledBy="paymentsTitle">
      <SlipHeader title="Payment and refunds" titleID="paymentsTitle" />
      {attempts.length === 0 ? (
        <p className="px-4 py-4 text-ink-muted md:px-5">No payment yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {attempts.map((attempt, index) => (
            <li key={attempt.number} className="px-4 py-3.5 md:px-5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <p className="font-semibold">Payment {attempt.number}</p>
                <StatusBadge word={attempt.status} />
              </div>
              <p className="mt-1 text-small text-ink-muted">
                Started <TimeText time={attempt.createdAt} />
                {attempt.acceptedAt !== null && (
                  <>
                    , accepted <TimeText time={attempt.acceptedAt} />
                  </>
                )}
              </p>
              {attempt.status === "ENDED_UNPAID" && <p className="mt-1 text-small text-ink-muted">This payment ended. Nothing was charged.</p>}
              {attempt.status === "PENDING" && <p className="mt-1 text-small text-ink-muted">{pendingText(order, index === 0)}</p>}
              {attempt.status === "REFUND_REQUIRED" && <p className="mt-1 text-small text-ink-muted">The order had changed before this payment arrived, so it is refunded in full.</p>}
              {attempt.refunds.map((refund, r) => (
                <div key={`${refund.requestedAt}-${r}`} className="mt-2.5 rounded-control bg-sunken px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <p className="font-semibold tabular">Refund of {formatMoney(refund.amountHkd)}</p>
                    <StatusBadge word={refund.status} />
                  </div>
                  <p className="mt-0.5 text-small text-ink-muted">
                    Requested <TimeText time={refund.requestedAt} />
                    {refund.completedAt !== null && (
                      <>
                        , confirmed <TimeText time={refund.completedAt} />
                      </>
                    )}
                  </p>
                  {refund.status === "FAILED" && <p className="mt-0.5 text-small text-ink-muted">The payment provider refused this refund. The shop retries it; nothing is needed from you.</p>}
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </Slip>
  );
}

function CancelFacts({ order }: { order: OrderDetails }) {
  const paid = countingPayment(order.paymentAttempts);
  const open = order.paymentAttempts.some((a) => a.status === "PENDING");
  const facts: Array<[string, ReactNode]> = [["Order", "Cancelled for good. Nothing more happens to it."]];
  if (paid) {
    facts.push(["Payment", `Accepted, ${formatMoney(order.totalAmountHkd)}`]);
    facts.push(["Refund", "What you paid is refunded in full. It shows as refunded once the payment provider confirms it."]);
  } else if (open) {
    facts.push(["Payment", "A payment page may still be open. If a payment still arrives, it is refunded in full."]);
  } else {
    facts.push(["Payment", "Nothing was paid, so there is nothing to refund."]);
  }
  return <FactList facts={facts} />;
}

/** Every delivery attempt, the newest first. One that an Admin ended reads Stopped. */
function AttemptsCard({ attempts }: { attempts: DeliveryAttemptRow[] }) {
  return (
    <Slip labelledBy="attemptsTitle">
      <SlipHeader title="Delivery attempts" titleID="attemptsTitle" count={attempts.length} />
      <ul className="divide-y divide-line">
        {[...attempts].reverse().map((attempt) => (
          <li key={attempt.attemptNumber} className="px-4 py-3.5 md:px-5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <p className="font-semibold">Attempt {attempt.attemptNumber}</p>
              {attempt.outcome === "IN_PROGRESS" ? <span className="text-small font-semibold text-ink-muted">On the way</span> : <StatusBadge word={attempt.outcome === "UNKNOWN" ? "STOPPED" : attempt.outcome} />}
            </div>
            <p className="mt-1 text-small text-ink-muted">
              Started <TimeText time={attempt.startedAt} />
              {attempt.endedAt !== null && (
                <>
                  , ended <TimeText time={attempt.endedAt} />
                </>
              )}
              .{attempt.deliveryAddressVersion > 1 ? " Sent to the changed delivery details." : ""}
            </p>
            {attempt.failureReason && <p className="mt-0.5">{attempt.failureReason}</p>}
          </li>
        ))}
      </ul>
    </Slip>
  );
}

export function OrderPage() {
  const reference = decodeURIComponent(useParams().reference ?? "");
  const toast = useToast();
  const [cancelling, setCancelling] = useState(false);
  const details = useLoad(() => readClientOrder(reference), [reference]);
  const tracking = useLoad(() => readClientOrderTracking(reference), [reference]);
  const after = useLoad(() => readAfterFailure(reference), [reference]);

  if (details.status === "loading" || tracking.status === "loading" || after.status === "loading") return <PageLoading title={`Order ${reference}`} back={back} />;
  if (details.status === "error" && details.code === 404) return <OrderNotFound back={back} />;
  if (details.status === "error") return <LoadFailed title={`Order ${reference}`} message={details.message} onRetry={details.reload} back={back} />;

  const order = details.data!;
  const journey = clientJourney(order, tracking.data);
  const reload = () => {
    details.reload();
    tracking.reload();
    after.reload();
  };

  const steps = tracking.data?.progression ?? [];
  const days = groupByDay([...steps].reverse().map((e) => ({ time: e.occurredAt, text: eventText(e.type, e.attemptNumber, e.cycleNumber) })));
  const attempts = tracking.data?.deliveryAttempts ?? [];
  const unpaid = order.orderStatus === "AWAITING_PAYMENT" && order.paymentDeadline !== null;
  const openUntil = openPaymentUntil(order, now());
  const deliveryDetails = <DeliveryDetailsCard reference={order.orderReference} details={order.deliveryDetails} after={after.data} onChanged={reload} />;
  const canChangeDetails = after.data?.canChangeDetails === true;

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <span className="[overflow-wrap:anywhere]">Order {order.orderReference}</span>
            <StatusBadge word={order.orderStatus} />
          </>
        }
        count={
          <>
            Placed <TimeText time={order.createdAt} />, <span className="tabular">{formatMoney(order.totalAmountHkd)}</span>
          </>
        }
        actions={
          <>
            <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={reload}>
              Refresh
            </Button>
          </>
        }
      />

      <div className="space-y-5 lg:space-y-6">
        {unpaid && (
          <section aria-labelledby="payTitle" className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-apricot-tint px-4 py-4 md:px-5">
            <div className="flex min-w-0 items-start gap-3">
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-control bg-surface text-terracotta">
                <CreditCard className="size-5" />
              </span>
              <div className="min-w-0">
                <h2 id="payTitle" className="text-card-title font-[650]">
                  Pay for this order
                </h2>
                <p className="text-ink">
                  <span className="font-semibold tabular">{formatMoney(order.totalAmountHkd)}</span> by <TimeText time={order.paymentDeadline} className="font-semibold" />, <span className="whitespace-nowrap">{timeLeft(order.paymentDeadline!, now())}.</span>
                </p>
                <p className="text-small text-ink-muted">
                  {[
                    refundText(order.paymentAttempts, "Your earlier payment"),
                    openUntil === null ? "An order that is not paid within 24 hours is cancelled." : `Your payment is still open. Your items are held for you until ${formatClock(openUntil)}.`,
                  ].filter(Boolean).join(" ")}
                </p>
              </div>
            </div>
            <ButtonLink level="main" to={payLink(order.orderReference)} className="max-sm:w-full">
              {openUntil === null ? `Pay ${formatMoney(order.totalAmountHkd)}` : "Continue the payment"}
            </ButtonLink>
          </section>
        )}

        {canChangeDetails && deliveryDetails}

        <Slip labelledBy="journeyTitle">
          <SlipHeader title="Journey" titleID="journeyTitle" />
          <SlipBody>
            <Journey stops={journey.stops} now={journey.now} nowFirst />
            {tracking.status === "error" && <p className="mt-3 text-small text-ink-muted">The tracking steps could not be loaded. {tracking.message}</p>}
          </SlipBody>
        </Slip>

        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
          <div className="grid gap-5 lg:gap-6">
            <Slip labelledBy="itemsTitle">
              <SlipHeader title="Items" titleID="itemsTitle" count={order.items.length} />
              <SlipBody>
                <Summary
                  label="Items of this order"
                  lines={order.items.map((item, index) => ({
                    key: `${item.sku}-${index}`,
                    name: (
                      <>
                        <span className="tabular">{item.quantity} ×</span> {item.labelSource === "CURRENT_CATALOGUE" && item.name ? item.name : "Product name unavailable"}
                      </>
                    ),
                    sub: (
                      <>
                        {item.sku && <span translate="no">{item.sku}</span>}
                        {item.sku ? ", " : ""}
                        {formatMoney(item.unitPriceHkd)} each
                      </>
                    ),
                    amount: Math.round(item.quantity * item.unitPriceHkd * 100) / 100,
                  }))}
                  total={order.totalAmountHkd}
                  note="The total includes delivery. Prices are as they were when you placed the order."
                />
              </SlipBody>
            </Slip>
            {!canChangeDetails && <PaymentsCard order={order} />}
          </div>

          <div className="grid gap-5 lg:gap-6">
            {canChangeDetails ? <PaymentsCard order={order} /> : deliveryDetails}
            {attempts.length > 0 && <AttemptsCard attempts={attempts} />}
          </div>
        </div>

        {order.canCancel && (
          <Slip labelledBy="cancelTitle">
            <SlipHeader title="Cancel this order" titleID="cancelTitle" />
            <SlipBody className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-64 text-ink-muted">
                {order.orderStatus === "AWAITING_PAYMENT" ? "You can cancel while the order is unpaid." : "You can cancel until the warehouse starts picking your items. What you paid is refunded in full."}
              </p>
              <Button level="danger" icon={<XCircle aria-hidden="true" className="size-4" />} onClick={() => setCancelling(true)} className="max-sm:w-full">
                Cancel order
              </Button>
            </SlipBody>
          </Slip>
        )}

        <Slip labelledBy="trackingTitle">
          <SlipHeader title="Tracking" titleID="trackingTitle" count={steps.length} />
          <SlipBody className="space-y-4">
            {days.length === 0 ? <EmptyState title="No tracking steps yet." /> : <Timeline days={days} />}
            {tracking.data && !tracking.data.historyComplete && <Note>The newest step is first. Only the steps that were recorded are listed.</Note>}
          </SlipBody>
        </Slip>
      </div>

      {cancelling && (
        <ConfirmDialog
          title={`Cancel order ${order.orderReference}?`}
          confirmLabel="Cancel order"
          busyLabel="Cancelling…"
          level="danger-filled"
          closeLabel="Close"
          onConfirm={() => cancelClientOrder(order.orderReference)}
          onSuccess={(result) => {
            setCancelling(false);
            afterClose(() => toast.show("success", result.message));
            reload();
          }}
          onClose={() => setCancelling(false)}
        >
          <p>
            You can cancel while the order is unpaid, or after paying until the warehouse starts picking it.
            {order.paymentDeadline !== null && <> Unpaid orders are also cancelled at <TimeText time={order.paymentDeadline} />.</>}
          </p>
          <CancelFacts order={order} />
        </ConfirmDialog>
      )}
    </>
  );
}
