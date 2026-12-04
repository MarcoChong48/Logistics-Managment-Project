// My orders (work page, MASTER 11.1 and DESIGN_PLAN_CLIENT 4.2): every order of the client, those that need
// the client first, a segmented filter with counts and 20 rows a page; the filter and page live in the address.

import type { ReactNode } from "react";
import { ClipboardList, PackagePlus, RefreshCw } from "lucide-react";
import { useLocation } from "react-router";
import { Button, ButtonLink, CellMain, CellSub, EmptyState, Flag, InlineMessage, PageHeader, Slip, SlipHeader, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { SegmentedFilter } from "../../shared/components/SegmentedFilter";
import { keepCodes } from "../../shared/lib/keepCodes";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { now } from "../../shared/lib/clock";
import { formatMoney, plural } from "../../shared/lib/format";
import { readAllClientOrders } from "../api/client";
import type { OrderSummary } from "../api/types";
import { needsFirst, orderGroups, orderLink, payLink } from "../lib/orderGroups";
import { detailsCanChange, statusNote, timeLeft } from "../lib/orderView";
import { LoadFailed, PageLoading } from "../components/PageStates";

const PAGE_SIZE = 20;
type Show = "needs" | "progress" | "delivered" | "cancelled" | "all";

function statusLine(order: OrderSummary): ReactNode {
  if (order.orderStatus === "AWAITING_PAYMENT" && order.paymentDeadline) {
    if (order.paymentDeadline <= now()) return "The payment deadline has passed";
    return <>Pay by <TimeText time={order.paymentDeadline} />, {timeLeft(order.paymentDeadline, now())}</>;
  }
  return order.stepNote ?? statusNote(order.orderStatus);
}

export function StepButton({ order }: { order: OrderSummary }) {
  if (order.clientStep === "PAY") {
    return (
      <ButtonLink small className="whitespace-nowrap" to={payLink(order.orderReference)} aria-label={`Pay for order ${order.orderReference}`}>
        Pay for order
      </ButtonLink>
    );
  }
  if (detailsCanChange(order.orderStatus)) {
    return (
      <ButtonLink small className="whitespace-nowrap" to={orderLink(order.orderReference)} aria-label={`Check delivery details of order ${order.orderReference}`}>
        Check delivery details
      </ButtonLink>
    );
  }
  return (
    <ButtonLink small level="quiet" className="-mx-2" to={orderLink(order.orderReference)} aria-label={`Open order ${order.orderReference}`}>
      Open
    </ButtonLink>
  );
}

const COLUMNS: Column<OrderSummary>[] = [
  {
    key: "order",
    title: "Order",
    mobile: "title",
    cell: (o) => (
      <div>
        <TextLink to={orderLink(o.orderReference)}>{keepCodes(o.orderReference)}</TextLink>
        <CellSub>
          Placed <TimeText time={o.createdAt} />
        </CellSub>
      </div>
    ),
  },
  {
    key: "status",
    title: "Status",
    mobile: "wide",
    cell: (o) => (
      <div>
        <CellMain>
          <StatusBadge word={o.orderStatus} />
          {o.clientStep && <Flag family="turn">Needs you</Flag>}
        </CellMain>
        {statusLine(o) && <CellSub className="font-normal text-pretty">{statusLine(o)}</CellSub>}
      </div>
    ),
  },
  {
    key: "items",
    title: "Items",
    cell: (o) => <span className="tabular">{plural(o.itemSummary.totalQuantity, "item")}</span>,
  },
  { key: "total", title: "Total", numeric: true, cell: (o) => formatMoney(o.totalAmountHkd) },
  { key: "actions", title: "Actions", mobile: "actions", headClassName: "w-[1%]", cell: (o) => <StepButton order={o} /> },
];

export function OrdersPage() {
  const paymentReturn = useLocation().state?.paymentReturn === true;
  const { values, set, clear } = useListParams({ show: "all", page: "1" });
  const orders = useLoad(readAllClientOrders, []);

  if (orders.status === "loading") return <PageLoading title="My orders" />;
  if (orders.status === "error") return <LoadFailed title="My orders" message={orders.message} onRetry={orders.reload} />;

  const all = orders.data ?? [];
  const groups = orderGroups(all);
  const show = (["needs", "progress", "delivered", "cancelled", "all"].includes(values.show) ? values.show : "all") as Show;
  const chosen = needsFirst(show === "needs" ? groups.needsYou : show === "progress" ? groups.inProgress : show === "delivered" ? groups.delivered : show === "cancelled" ? groups.cancelled : groups.all);
  const pageCount = Math.max(1, Math.ceil(chosen.length / PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Number(values.page) || 1));
  const rows = chosen.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const countLine =
    all.length === 0 ? "You have no orders yet." : groups.needsYou.length > 0 ? `${groups.needsYou.length} ${groups.needsYou.length === 1 ? "needs" : "need"} you, ${plural(all.length, "order")} in all` : `${plural(all.length, "order")}, none needs you`;

  return (
    <>
      <PageHeader
        title="My orders"
        count={countLine}
        actions={
          <>
            <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={orders.reload}>
              Refresh
            </Button>
            <ButtonLink small to="/client/place-order" icon={<PackagePlus aria-hidden="true" className="size-4" />}>
              Place an order
            </ButtonLink>
          </>
        }
      />
      {paymentReturn && <InlineMessage kind="information">If you paid, your order shows as paid within a few minutes.</InlineMessage>}
      <Slip labelledBy="ordersTitle">
        <SlipHeader title="Orders" titleID="ordersTitle" count={chosen.length} />
        {all.length > 0 && (
          <div className="border-b border-line px-4 py-3 md:px-5">
            <SegmentedFilter
              label="Show orders"
              value={show}
              onChange={(value) => set({ show: value })}
              options={[
                { value: "needs", label: "Need you", count: groups.needsYou.length },
                { value: "progress", label: "In progress", count: groups.inProgress.length },
                { value: "delivered", label: "Delivered", count: groups.delivered.length },
                { value: "cancelled", label: "Cancelled", count: groups.cancelled.length },
                { value: "all", label: "All", count: all.length },
              ]}
            />
          </div>
        )}
        <DataTable
          columns={COLUMNS}
          rows={rows}
          rowKey={(o) => o.orderReference}
          label="Orders table"
          cardsUntil="xl"
          empty={
            all.length === 0 ? (
              <EmptyState
                icon={<ClipboardList aria-hidden="true" className="size-7" />}
                title="You have no orders yet."
                action={
                  <ButtonLink level="main" to="/client/place-order">
                    Place an order
                  </ButtonLink>
                }
              >
                Your orders show here with where each one is.
              </EmptyState>
            ) : (
              <EmptyState
                title={show === "needs" ? "No order needs you." : "No orders match this filter."}
                action={
                  <Button level="quiet" onClick={clear}>
                    Show all orders
                  </Button>
                }
              />
            )
          }
        />
        {chosen.length > PAGE_SIZE && <Pager page={page} pageCount={pageCount} onPage={(n) => set({ page: String(n) })} label="Pages of orders" />}
      </Slip>
    </>
  );
}
