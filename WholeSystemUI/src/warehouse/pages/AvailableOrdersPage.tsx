// Available orders (work page, MASTER 11.1 and 19.3): paid orders that nobody started, oldest first. The first
// accepted scan on the picking task makes an order the scanning worker's own (WarehousePickingService).

import { RefreshCw } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { AllClear, Button, ButtonLink, CellMain, CellSub, Note, PageHeader, Slip, SlipHeader, SlipStrip, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { formatAge, plural } from "../../shared/lib/format";
import { now } from "../../shared/lib/clock";
import { readAvailableOrders } from "../api/warehouse";
import type { OrderRow } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";

const PAGE = 20;

export function AvailableOrdersPage() {
  const list = useLoad(readAvailableOrders, []);
  const { values, set } = useListParams({ page: "1" });

  if (list.status === "loading") return <PageLoading title="Available orders" />;
  if (list.status === "error" || !list.data) return <LoadFailed title="Available orders" message={list.message} onRetry={list.reload} />;

  const rows = list.data.orderRowList;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(values.page) || 1));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);

  const columns: Column<OrderRow>[] = [
    {
      key: "order",
      title: "Order",
      mobile: "title",
      cell: (r) => (
        <>
          <CellMain>
            <TextLink to={`/warehouse/tasks/${encodeURIComponent(r.orderReference)}`}>{r.orderReference}</TextLink>
          </CellMain>
          <CellSub className="font-normal">
            <span>Waiting {formatAge(r.createdTime, now())}</span>
          </CellSub>
        </>
      ),
    },
    { key: "placed", title: "Placed", mobile: "hidden", cell: (r) => <TimeText time={r.createdTime} /> },
    { key: "units", title: "Units", numeric: true, cell: (r) => r.unitsOrdered },
    { key: "status", title: "Status", mobile: "aside", cell: (r) => <StatusBadge word={r.orderStatus} /> },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (r) => (
        <ButtonLink small to={`/warehouse/tasks/${encodeURIComponent(r.orderReference)}`} aria-label={`Start picking order ${r.orderReference}`} className="whitespace-nowrap max-sm:w-full">
          Start picking
        </ButtonLink>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Available orders"
        count={rows.length === 0 ? "No order waits for picking." : `${plural(rows.length, "order")} ready for picking.`}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={list.reload}>
            Refresh
          </Button>
        }
      />
      <Slip labelledBy="availableTitle">
        <SlipHeader title="Ready for picking" titleID="availableTitle" count={rows.length} />
        <SlipStrip>
          <Note>The oldest orders are first. The first accepted scan of an order makes it yours; until then anyone may start it.</Note>
        </SlipStrip>
        <DataTable
          columns={columns}
          rows={shown}
          rowKey={(r) => r.orderReference}
          label="Orders ready for picking"
          cardsUntil="xl"
          empty={
            <AllClear
              title="All clear"
              action={
                <ButtonLink level="quiet" to="/warehouse/tasks">
                  Open my orders
                </ButtonLink>
              }
            >
              No paid order waits for picking. New orders appear here as soon as their payment is accepted.
            </AllClear>
          }
        />
        {pages > 1 && <Pager page={page} pageCount={pages} onPage={(p) => set({ page: String(p) })} label="Pages of available orders" />}
        {list.data.isLimited && (
          <SlipStrip>
            <Note>Showing the first 200 orders the server returned.</Note>
          </SlipStrip>
        )}
      </Slip>
    </>
  );
}
