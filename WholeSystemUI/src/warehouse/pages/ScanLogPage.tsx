// Scan log (list page, MASTER 11.2): the current picking task, this worker's picking activity today (accepted
// scans, reversals, packing; newest first) and every refused scan. Unknown codes and long digit runs are hidden
// (MASTER 14 and 19.3).

import { RefreshCw } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { useListParams } from "../../shared/lib/useListParams";
import { Button, EmptyState, PageHeader, Slip, SlipHeader, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { plural } from "../../shared/lib/format";
import { readActivity, readMyOrders, readSummary } from "../api/warehouse";
import type { ActivityRow } from "../api/types";
import { CurrentTaskCard, currentTaskOf } from "../components/CurrentTask";
import { LoadFailed, PageLoading } from "../components/PageStates";

export function ScanLogPage() {
  const activity = useLoad(readActivity, []);
  const mine = useLoad(readMyOrders, []);
  const summary = useLoad(readSummary, []);
  const { values, set } = useListParams({ activity: "1", errors: "1" });

  if (activity.status === "loading") return <PageLoading title="Scan log" />;
  if (activity.status === "error" || !activity.data) return <LoadFailed title="Scan log" message={activity.message} onRetry={activity.reload} />;

  const today = activity.data.activityRowList.slice().reverse();
  const errors = activity.data.scanErrorRowList.slice().reverse();
  const accepted = today.filter((r) => r.kind === "ACCEPTED").length;
  const reversed = today.filter((r) => r.kind === "REVERSED").length;
  const packed = today.filter((r) => r.kind === "PACKED").length;
  const PAGE = 20;
  const pageOf = (rows: ActivityRow[], wanted: string) => {
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    const page = Math.min(pages, Math.max(1, Number(wanted) || 1));
    return { pages, page, shown: rows.slice((page - 1) * PAGE, page * PAGE) };
  };
  const activityPage = pageOf(today, values.activity);
  const errorPage = pageOf(errors, values.errors);

  const columns: Column<ActivityRow>[] = [
    { key: "time", title: "Time", mobile: "aside", cell: (r) => <TimeText time={r.time} /> },
    { key: "order", title: "Order", mobile: "title", cell: (r) => <TextLink to={`/warehouse/history/${encodeURIComponent(r.orderReference)}`}>{r.orderReference}</TextLink> },
    { key: "event", title: "Event", cell: (r) => <StatusBadge word={r.kind} /> },
    { key: "details", title: "Details", mobile: "wide", cell: (r) => <span className="[overflow-wrap:anywhere]">{r.text}</span> },
  ];

  return (
    <>
      <PageHeader
        title="Scan log"
        count={`Today: ${plural(accepted, "unit")} picked, ${plural(reversed, "reversal")}, ${packed} packed.`}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={activity.reload}>
            Refresh
          </Button>
        }
      />
      <div className="grid gap-5 lg:gap-6">
        {mine.data && <CurrentTaskCard task={currentTaskOf(mine.data.orderRowList)} availableCount={summary.data?.availableOrderCount ?? 0} main={false} />}
        <Slip labelledBy="activityTitle">
          <SlipHeader title="Activity today" titleID="activityTitle" count={today.length} />
          <DataTable columns={columns} rows={activityPage.shown} rowKey={(r) => `${r.time}-${r.kind}-${r.orderReference}-${r.text}`} label="Picking activity today" empty={<EmptyState title="No picking activity today.">Your accepted scans, reversals and packing appear here.</EmptyState>} />
          {activityPage.pages > 1 && <Pager page={activityPage.page} pageCount={activityPage.pages} onPage={(n) => set({ activity: String(n), errors: values.errors })} label="Pages of activity today" />}
        </Slip>
        <Slip labelledBy="errorsTitle">
          <SlipHeader title="Scan errors" titleID="errorsTitle" count={errors.length} />
          <DataTable columns={columns} rows={errorPage.shown} rowKey={(r) => `${r.time}-${r.orderReference}-${r.text}`} label="Scan errors" empty={<EmptyState title="No scan errors recorded." />} />
          {errorPage.pages > 1 && <Pager page={errorPage.page} pageCount={errorPage.pages} onPage={(n) => set({ errors: String(n), activity: values.activity })} label="Pages of scan errors" />}
        </Slip>
      </div>
    </>
  );
}
