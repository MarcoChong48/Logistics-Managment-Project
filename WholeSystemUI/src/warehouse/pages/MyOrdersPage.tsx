// My orders (work page, MASTER 11.1 and 19.3): the current picking task first, then every task of this worker
// in progress (in the order they were assigned), then what this worker packed today.

import { RefreshCw } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { Button, ButtonLink, CellMain, CellSub, Flag, Note, PageHeader, ProgressBar, Slip, SlipHeader, SlipStrip, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { AllClear } from "../../shared/components/ui";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { formatAge, plural } from "../../shared/lib/format";
import { now } from "../../shared/lib/clock";
import { readActivity, readMyOrders, readSummary } from "../api/warehouse";
import type { ActivityRow, OrderRow } from "../api/types";
import { CurrentTaskCard, currentTaskOf } from "../components/CurrentTask";
import { LoadFailed, PageLoading } from "../components/PageStates";

const PAGE = 20;

export function MyOrdersPage() {
  const list = useLoad(readMyOrders, []);
  const summary = useLoad(readSummary, []);
  const activity = useLoad(readActivity, []);
  const { values, set } = useListParams({ page: "1" });

  if (list.status === "loading") return <PageLoading title="My orders" />;
  if (list.status === "error" || !list.data) return <LoadFailed title="My orders" message={list.message} onRetry={list.reload} />;

  const rows = list.data.orderRowList;
  const current = currentTaskOf(rows);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(values.page) || 1));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);
  const packed = (activity.data?.activityRowList ?? []).filter((r) => r.kind === "PACKED").slice().reverse();
  const available = summary.data?.availableOrderCount ?? 0;

  const columns: Column<OrderRow>[] = [
    {
      key: "order",
      title: "Order",
      mobile: "title",
      cell: (r) => (
        <>
          <CellMain>
            <TextLink to={`/warehouse/tasks/${encodeURIComponent(r.orderReference)}`}>{r.orderReference}</TextLink>
            {r.hasOpenShortage && <Flag family="waiting">Open shortage case</Flag>}
          </CellMain>
          <CellSub className="font-normal">
            <span>Placed {formatAge(r.createdTime, now())} ago</span>
          </CellSub>
        </>
      ),
    },
    {
      key: "picked",
      title: "Picked",
      cell: (r) => (
        <div className="min-w-[120px]">
          <span id={`picked-${r.orderReference}`} className="whitespace-nowrap font-semibold tabular">
            {r.unitsPicked} of {r.unitsOrdered}
          </span>
          <ProgressBar value={r.unitsPicked} max={Math.max(r.unitsOrdered, 1)} labelID={`picked-${r.orderReference}`} className="mt-1.5" />
        </div>
      ),
    },
    { key: "next", title: "Next item", mobile: "wide", cell: (r) => r.remainingItemText ?? <span className="text-ink-muted">All picked: confirm packing</span> },
    { key: "assigned", title: "Yours since", cell: (r) => <TimeText time={r.assignedTime ?? null} /> },
    { key: "status", title: "Status", mobile: "aside", cell: (r) => <StatusBadge word={r.orderStatus} /> },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (r) => (
        <ButtonLink small to={`/warehouse/tasks/${encodeURIComponent(r.orderReference)}`} aria-label={`Continue picking order ${r.orderReference}`} className="whitespace-nowrap max-sm:w-full">
          Continue picking
        </ButtonLink>
      ),
    },
  ];

  const packedColumns: Column<ActivityRow>[] = [
    { key: "order", title: "Order", cell: (r) => <TextLink to={`/warehouse/history/${encodeURIComponent(r.orderReference)}`}>{r.orderReference}</TextLink> },
    { key: "time", title: "Packed", mobile: "aside", cell: (r) => <TimeText time={r.time} /> },
    {
      key: "next",
      title: "Next step",
      mobile: "wide",
      cell: (r) => (
        <TextLink to={`/warehouse/tasks/${encodeURIComponent(r.orderReference)}`} aria-label={`Open packing and pickup of order ${r.orderReference}`}>
          Open packing and pickup
        </TextLink>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="My orders"
        count={rows.length === 0 ? "No picking task is in progress." : `${plural(rows.length, "order")} in progress.`}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={list.reload}>
            Refresh
          </Button>
        }
      />
      <div className="grid gap-5 lg:gap-6">
        <CurrentTaskCard task={current} availableCount={available} />
        {rows.length > 0 && (
          <Slip labelledBy="myOrdersTitle">
            <SlipHeader title="In progress" titleID="myOrdersTitle" count={rows.length} />
            <SlipStrip>
              <Note>Only you can scan, reverse picks and confirm packing for these orders. Your accepted scans are saved as you go.</Note>
            </SlipStrip>
            <DataTable columns={columns} rows={shown} rowKey={(r) => r.orderReference} label="Orders in progress" cardsUntil="xl" />
            {pages > 1 && <Pager page={page} pageCount={pages} onPage={(p) => set({ page: String(p) })} label="Pages of orders in progress" />}
            {list.data.isLimited && (
              <SlipStrip>
                <Note>Showing the first 200 orders the server returned.</Note>
              </SlipStrip>
            )}
          </Slip>
        )}
        <Slip labelledBy="packedTodayTitle">
          <SlipHeader title="Packed today" titleID="packedTodayTitle" count={packed.length} />
          {packed.length === 0 ? (
            <p className="px-4 py-4 text-small text-ink-muted md:px-5">Nothing packed yet today. The orders you pack appear here, ready for a pickup list.</p>
          ) : (
            <DataTable columns={packedColumns} rows={packed} rowKey={(r) => `${r.orderReference}-${r.time}`} label="Orders packed today" />
          )}
        </Slip>
        {rows.length === 0 && available === 0 && (
          <Slip>
            <AllClear title="All clear">No order waits for picking. New paid orders appear in Available orders.</AllClear>
          </Slip>
        )}
      </div>
    </>
  );
}
