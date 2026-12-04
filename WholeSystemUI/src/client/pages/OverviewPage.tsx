// Overview, the Client's start page (MASTER 11.5, DESIGN_PLAN_CLIENT 4.1 and DESIGN_PLAN_CLIENT_CHANGES 4.3): what needs the client first, then
// each open order with its progress or with what happens to it, the latest notifications and the counts of all orders. Every number is a link.

import { useState } from "react";
import { Link } from "react-router";
import { ChevronRight, CreditCard, PackagePlus, RefreshCw } from "lucide-react";
import { Button, ButtonLink, EmptyState, PageHeader, ProgressBar, Slip, SlipHeader, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { NoticeList } from "../../shared/components/NoticeList";
import { keepCodes } from "../../shared/lib/keepCodes";
import { useLoad } from "../../shared/lib/useLoad";
import { now } from "../../shared/lib/clock";
import { formatClock, formatMoney, plural } from "../../shared/lib/format";
import { readAllClientOrders, readClientNotifications } from "../api/client";
import type { OrderSummary } from "../api/types";
import { detailsCanChange, isInterrupted, noticeTitle, statusNote, stepsDone, timeLeft } from "../lib/orderView";
import { orderLink, orderGroups, payLink } from "../lib/orderGroups";
import { LoadFailed, PageLoading } from "../components/PageStates";

function NeedRow({ order }: { order: OrderSummary }) {
  const title = `Pay for order ${order.orderReference}`;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 md:px-5">
      <span aria-hidden="true" className="hidden size-10 shrink-0 place-items-center rounded-control bg-apricot-tint text-terracotta sm:grid">
        <CreditCard className="size-5" />
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-semibold [overflow-wrap:anywhere]">{title}</p>
        <p className="text-small text-ink-muted">
          {formatMoney(order.totalAmountHkd)}. Pay by <TimeText time={order.paymentDeadline} />, {timeLeft(order.paymentDeadline ?? 0, now())}.
        </p>
      </div>
      <ButtonLink small to={payLink(order.orderReference)} aria-label={title} className="whitespace-nowrap max-sm:w-full">
        Pay for order
      </ButtonLink>
    </li>
  );
}

/** One open order: its progress, or what happens to it when it does not move forward. */
function ProgressRow({ order }: { order: OrderSummary }) {
  const done = stepsDone(order.orderStatus);
  const note = statusNote(order.orderStatus);
  const labelID = `progress-${order.orderReference}`;
  return (
    <li className="px-4 py-3.5 md:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <TextLink to={orderLink(order.orderReference)} aria-label={`Order ${order.orderReference}`}>
          {keepCodes(order.orderReference)}
        </TextLink>
        <StatusBadge word={order.orderStatus} />
      </div>
      {isInterrupted(order.orderStatus) ? (
        <p className="mt-2">{note}.</p>
      ) : (
        <>
          <p id={labelID} className="mt-2 text-small tabular text-ink-muted">
            {done} of 7 steps done{note ? `. ${note}.` : ""}
          </p>
          <ProgressBar value={done} max={7} labelID={labelID} tone="teal" className="mt-1.5" />
        </>
      )}
      {detailsCanChange(order.orderStatus) && (
        <p className="mt-2">
          <TextLink to={orderLink(order.orderReference)} aria-label={`Check delivery details of order ${order.orderReference}`}>
            Check delivery details
          </TextLink>
        </p>
      )}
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
  // Orders that do not move forward have news, so they come first.
  const open = groups.inProgress.filter((o) => o.clientStep === null).sort((a, b) => Number(isInterrupted(b.orderStatus)) - Number(isInterrupted(a.orderStatus)));
  const allClear = needs.length === 0 && !open.some((o) => isInterrupted(o.orderStatus));
  const countLine = needs.length === 0 ? (allClear ? "Nothing needs you. All clear." : "Nothing needs you.") : `${plural(needs.length, "order needs", "orders need")} you.`;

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
          {allClear ? (
            <p className="rounded-b-card bg-done-bg/60 px-4 py-3.5 text-label font-semibold text-done-fg md:px-5">All clear. No order waits for your payment.</p>
          ) : needs.length === 0 ? (
            <p className="px-4 py-3.5 text-ink-muted md:px-5">No order waits for your payment.</p>
          ) : (
            <ul className="divide-y divide-line">
              {needs.map((order) => (
                <NeedRow key={order.orderReference} order={order} />
              ))}
            </ul>
          )}
        </Slip>

        <Slip labelledBy="overviewOpenTitle">
          <SlipHeader
            title="In progress"
            titleID="overviewOpenTitle"
            count={open.length}
            controls={
              open.length > 0 ? (
                <ButtonLink small level="quiet" className="-mx-2" to="/client/orders?show=progress">
                  Show in My orders
                </ButtonLink>
              ) : undefined
            }
          />
          {open.length === 0 ? (
            <EmptyState title="No order is in progress." action={<ButtonLink small to="/client/place-order">Place an order</ButtonLink>}>
              Orders you pay for show their progress here.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {open.slice(0, 6).map((order) => (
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
