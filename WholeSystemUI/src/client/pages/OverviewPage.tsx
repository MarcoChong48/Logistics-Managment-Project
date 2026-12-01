// Overview, the Client's start page (MASTER 11.5, DESIGN_PLAN_CLIENT 4.1): what needs the client first, then
// how each open order is moving, the latest notifications and the counts of all orders. Every number is a link.

import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight, CreditCard, PackagePlus, RefreshCw, Undo2 } from "lucide-react";
import { Button, ButtonLink, EmptyState, PageHeader, ProgressBar, Slip, SlipHeader, StatusBadge, TextLink } from "../../shared/components/ui";
import { NoticeList } from "../../shared/components/NoticeList";
import { useLoad } from "../../shared/lib/useLoad";
import { now } from "../../shared/lib/clock";
import { formatClock, formatMoney, formatTime, plural } from "../../shared/lib/format";
import { readAllClientOrders, readClientNotifications } from "../api/client";
import type { OrderSummary } from "../api/types";
import { noticeTitle, stepsDone, timeLeft } from "../lib/orderView";
import { chooseLink, orderLink, orderGroups, payLink } from "../lib/orderGroups";
import { LoadFailed, PageLoading } from "../components/PageStates";

function NeedRow({ order }: { order: OrderSummary }) {
  const pay = order.clientStep === "PAY";
  const title = pay ? `Pay for order ${order.orderReference}` : `Choose the next step of order ${order.orderReference}`;
  const line: ReactNode = pay
    ? `${formatMoney(order.totalAmountHkd)}. Pay by ${formatTime(order.paymentDeadline)}, ${timeLeft(order.paymentDeadline ?? 0, now())}.`
    : "The delivery failed and the package is back at the warehouse. Choose redelivery or cancellation.";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 md:px-5">
      <span aria-hidden="true" className="hidden size-10 shrink-0 place-items-center rounded-control bg-apricot-tint text-terracotta sm:grid">
        {pay ? <CreditCard className="size-5" /> : <Undo2 className="size-5" />}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-semibold [overflow-wrap:anywhere]">{title}</p>
        <p className="text-small text-ink-muted">{line}</p>
      </div>
      <ButtonLink small to={pay ? payLink(order.orderReference) : chooseLink(order.orderReference)} aria-label={title} className="whitespace-nowrap max-sm:w-full">
        {pay ? "Pay for order" : "Choose next step"}
      </ButtonLink>
    </li>
  );
}

function ProgressRow({ order }: { order: OrderSummary }) {
  const done = stepsDone(order.orderStatus) ?? 0;
  const labelID = `progress-${order.orderReference}`;
  return (
    <li className="px-4 py-3.5 md:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <TextLink to={orderLink(order.orderReference)} aria-label={`Order ${order.orderReference}`}>
          {order.orderReference}
        </TextLink>
        <StatusBadge word={order.orderStatus} />
      </div>
      <p id={labelID} className="mt-2 text-small tabular text-ink-muted">
        {done} of 7 steps done{order.stepNote ? `. ${order.stepNote}.` : ""}
      </p>
      <ProgressBar value={done} max={7} labelID={labelID} tone="teal" className="mt-1.5" />
    </li>
  );
}

export function OverviewPage() {
  const [loadedAt, setLoadedAt] = useState(() => now());
  const orders = useLoad(readAllClientOrders, []);
  const notices = useLoad(() => readClientNotifications(null, 3), []);

  if (orders.status === "loading") return <PageLoading title="Overview" />;
  if (orders.status === "error") return <LoadFailed title="Overview" message={orders.message} onRetry={orders.reload} />;

  const rows = orders.data ?? [];
  const groups = orderGroups(rows);
  const needs = groups.needsYou;
  const moving = groups.inProgress.filter((o) => o.clientStep === null);
  const countLine = needs.length === 0 ? "Nothing needs you. All clear." : `${plural(needs.length, "order needs", "orders need")} you.`;

  const refresh = () => {
    setLoadedAt(now());
    orders.reload();
    notices.reload();
  };

  return (
    <>
      <PageHeader
        title="Overview"
        count={countLine}
        actions={
          <>
            <div className="flex items-center gap-3 max-md:!grow-0">
              <span className="text-small text-ink-muted">
                Last loaded <span className="tabular">{formatClock(loadedAt)}</span>
              </span>
              <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={refresh}>
                Refresh
              </Button>
            </div>
            <ButtonLink small to="/client/place-order" icon={<PackagePlus aria-hidden="true" className="size-4" />}>
              Place an order
            </ButtonLink>
          </>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-6">
        <Slip labelledBy="overviewNeedsTitle">
          <SlipHeader title="Needs you" titleID="overviewNeedsTitle" count={needs.length} />
          {needs.length === 0 ? (
            <p className="flex items-center gap-2 rounded-b-card bg-done-bg/60 px-4 py-3.5 text-label font-semibold text-done-fg md:px-5">All clear. No order waits for you to pay or choose.</p>
          ) : (
            <ul className="divide-y divide-line">
              {needs.map((order) => (
                <NeedRow key={order.orderReference} order={order} />
              ))}
            </ul>
          )}
        </Slip>

        <Slip labelledBy="overviewMovingTitle">
          <SlipHeader
            title="On the way"
            titleID="overviewMovingTitle"
            count={moving.length}
            controls={
              moving.length > 0 ? (
                <ButtonLink small level="quiet" className="-mx-2" to="/client/orders?show=progress">
                  Show in My orders
                </ButtonLink>
              ) : undefined
            }
          />
          {moving.length === 0 ? (
            <EmptyState title="No order is on the way." action={<ButtonLink small to="/client/place-order">Place an order</ButtonLink>}>
              Orders you pay for show their progress here.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {moving.slice(0, 6).map((order) => (
                <ProgressRow key={order.orderReference} order={order} />
              ))}
            </ul>
          )}
        </Slip>
      </div>

      <div className="mt-5 grid items-start gap-5 lg:mt-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-6">
        <Slip labelledBy="overviewNoticesTitle">
          <SlipHeader
            title="Latest notifications"
            titleID="overviewNoticesTitle"
            controls={
              <ButtonLink small level="quiet" className="-mx-2" to="/client/notifications">
                Open notifications
              </ButtonLink>
            }
          />
          {notices.status === "error" ? (
            <p className="px-4 py-4 text-small text-ink-muted md:px-5">{notices.message}</p>
          ) : (notices.data?.notifications.length ?? 0) === 0 ? (
            <EmptyState title={notices.status === "loading" ? "Loading the notifications…" : "You have no notifications yet."} />
          ) : (
            <NoticeList
              label="Latest notifications"
              rows={notices.data!.notifications.map((n) => ({
                id: n.notificationId,
                title: noticeTitle(n.type),
                text: n.message,
                time: n.createdAt,
                isRead: n.isRead,
                link: n.orderReference ? { to: orderLink(n.orderReference), label: `Open order ${n.orderReference}` } : null,
              }))}
            />
          )}
        </Slip>

        <Slip labelledBy="overviewCountsTitle">
          <SlipHeader title="All your orders" titleID="overviewCountsTitle" count={rows.length} />
          <ul className="divide-y divide-line">
            {[
              ["Need you", needs.length, "/client/orders?show=needs"],
              ["In progress", groups.inProgress.length, "/client/orders?show=progress"],
              ["Delivered", groups.delivered.length, "/client/orders?show=delivered"],
              ["Cancelled", groups.cancelled.length, "/client/orders?show=cancelled"],
            ].map(([label, count, to]) => (
              <li key={label as string}>
                <Link to={to as string} className="flex min-h-12 items-center justify-between gap-3 px-4 hover:bg-hover md:px-5" aria-label={`${label}: ${plural(count as number, "order")}`}>
                  <span>{label}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-[20px] font-bold leading-7 tabular">{count as number}</span>
                    <ChevronRight aria-hidden="true" className="size-4 text-ink-muted" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Slip>
      </div>
    </>
  );
}
