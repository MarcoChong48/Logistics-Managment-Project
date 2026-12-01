// All orders history (list page, MASTER 11.2): every order from the warehouse stage onward, newest first (the
// server sends at most 500). The order reference field also takes a scanned order QR; the status filter lists
// the statuses present. Filters and page live in the address (?q=, ?status=, ?page=).

import { useMemo } from "react";
import { RefreshCw, Search } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { SelectBox, inputClass } from "../../shared/components/form";
import { Button, ButtonLink, EmptyState, Note, PageHeader, Slip, SlipStrip, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { cn } from "../../shared/lib/cn";
import { plural } from "../../shared/lib/format";
import { ORDER_STATUSES, statusLook } from "../../shared/lib/status";
import { readOrderHistory } from "../api/warehouse";
import type { OrderRow } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";

const PAGE = 20;

export function HistoryPage() {
  const loaded = useLoad(readOrderHistory, [], { live: false });
  const { values, set, clear } = useListParams({ q: "", status: "", page: "1" });
  const rows = useMemo(() => loaded.data?.orderRowList ?? [], [loaded.data]);
  const statuses = useMemo(() => ORDER_STATUSES.filter((s) => rows.some((r) => r.orderStatus === s)), [rows]);
  const query = values.q.trim().toLowerCase();
  const filtered = rows.filter((r) => (!values.status || r.orderStatus === values.status) && r.orderReference.toLowerCase().includes(query));

  if (loaded.status === "loading") return <PageLoading title="All orders history" />;
  if (loaded.status === "error" || !loaded.data) return <LoadFailed title="All orders history" message={loaded.message} onRetry={loaded.reload} />;

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(values.page) || 1));
  const shown = filtered.slice((page - 1) * PAGE, page * PAGE);
  const filtering = Boolean(query) || Boolean(values.status);

  const columns: Column<OrderRow>[] = [
    { key: "order", title: "Order", mobile: "title", cell: (r) => <TextLink to={`/warehouse/history/${encodeURIComponent(r.orderReference)}`}>{r.orderReference}</TextLink> },
    { key: "placed", title: "Placed", cell: (r) => <TimeText time={r.createdTime} /> },
    { key: "units", title: "Units", numeric: true, cell: (r) => r.unitsOrdered },
    {
      key: "picked",
      title: "Picked",
      numeric: true,
      cell: (r) => (
        <span>
          {r.unitsPicked} of {r.unitsOrdered}
        </span>
      ),
    },
    { key: "status", title: "Status", mobile: "aside", cell: (r) => <StatusBadge word={r.orderStatus} /> },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (r) => (
        <ButtonLink small to={`/warehouse/history/${encodeURIComponent(r.orderReference)}`} aria-label={`Open order ${r.orderReference}`} className="whitespace-nowrap max-sm:w-full">
          Open order
        </ButtonLink>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="All orders history"
        count={filtering ? `${plural(filtered.length, "order")} of ${rows.length}` : `${plural(rows.length, "order")} from the warehouse stage onward.`}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={loaded.reload}>
            Refresh
          </Button>
        }
      />
      <Slip labelledBy="historyTitle">
        <h2 id="historyTitle" className="sr-only">
          Orders by status
        </h2>
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4 md:flex-row md:items-end md:px-5">
          <div className="flex min-w-0 flex-col gap-1 md:w-[300px]">
            <label htmlFor="historyQuery" className="text-label font-semibold">
              Order reference
            </label>
            <span className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
              <input id="historyQuery" name="order-reference" type="search" autoComplete="off" spellCheck={false} maxLength={60} placeholder="Search or scan an order…" value={values.q} onChange={(e) => set({ q: e.target.value })} className={cn(inputClass, "pl-9 font-mono placeholder:font-sans")} />
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1 md:w-[240px]">
            <label htmlFor="historyStatus" className="text-label font-semibold">
              Status
            </label>
            <SelectBox id="historyStatus" name="status" value={values.status} onChange={(v) => set({ status: v })} options={[{ value: "", label: "All statuses" }, ...statuses.map((s) => ({ value: s, label: statusLook(s).label }))]} />
          </div>
          {filtering && (
            <div className="md:pb-0.5">
              <Button level="quiet" onClick={clear}>
                Clear
              </Button>
            </div>
          )}
        </div>
        {loaded.data.isLimited && (
          <SlipStrip>
            <Note>Showing the 500 newest orders the server returned. Search and filters apply to these orders.</Note>
          </SlipStrip>
        )}
        <DataTable
          columns={columns}
          rows={shown}
          rowKey={(r) => r.orderReference}
          label="Order history"
          empty={
            <EmptyState
              title={filtering ? "No orders match these filters." : "No orders in Warehouse history."}
              action={
                filtering ? (
                  <Button level="quiet" onClick={clear}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          }
        />
        {pages > 1 && <Pager page={page} pageCount={pages} onPage={(p) => set({ page: String(p) })} label="Pages of order history" />}
      </Slip>
    </>
  );
}
