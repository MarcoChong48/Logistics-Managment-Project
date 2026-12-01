// Returns (work page, MASTER 11.1 and 19.3; PROJECT_DETAILS 8.9, 9.3 and 10.1): packages a Delivery Worker
// brings back, waiting for the warehouse's check, and the returns received in the last 7 days.
// GAP: the live backend records the Delivery Worker's report (delivery_return_receipt) but has no Warehouse
// endpoint to list or receive returns yet (migration Part 4.7).

import { DataTable, type Column } from "../../shared/components/DataTable";
import { AllClear, ButtonLink, CellSub, Flag, Note, PageHeader, Slip, SlipHeader, SlipStrip, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { plural } from "../../shared/lib/format";
import { connected, NOT_CONNECTED, readReturns } from "../api/warehouse";
import type { ReturnRow } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";

export function ReturnsPage() {
  const loaded = useLoad(readReturns, []);
  if (!connected.returns)
    return (
      <>
        <PageHeader title="Returns" count={NOT_CONNECTED} />
      </>
    );
  if (loaded.status === "loading") return <PageLoading title="Returns" />;
  if (loaded.status === "error" || !loaded.data) return <LoadFailed title="Returns" message={loaded.message} onRetry={loaded.reload} />;
  const { waiting, received } = loaded.data;

  const common: Column<ReturnRow>[] = [
    {
      key: "package",
      title: "Package",
      mobile: "title",
      cell: (r) => (
        <>
          <span className="whitespace-nowrap font-semibold">{r.packageCode}</span>
          <CellSub className="font-normal">
            <span>
              Order <TextLink to={`/warehouse/history/${encodeURIComponent(r.orderReference)}`}>{r.orderReference}</TextLink>
            </span>
          </CellSub>
        </>
      ),
    },
    { key: "kind", title: "Kind", cell: (r) => (r.failedAttempt ? "After a failed delivery" : "Before delivery") },
    {
      key: "reported",
      title: "Reported",
      cell: (r) => (
        <>
          <TimeText time={r.reportedTime} />
          <CellSub className="font-normal">
            <span>by {r.reportedBy}</span>
          </CellSub>
        </>
      ),
    },
    { key: "reason", title: "Reason", mobile: "wide", cell: (r) => (r.reason ? `“${r.reason}”` : <span className="text-ink-muted">-</span>) },
  ];

  const waitingColumns: Column<ReturnRow>[] = [
    ...common,
    { key: "status", title: "Status", mobile: "aside", cell: (r) => <StatusBadge word={r.status} /> },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (r) => (
        <ButtonLink small to={`/warehouse/returns/${r.returnID}`} aria-label={`Receive return of package ${r.packageCode}`} className="whitespace-nowrap max-sm:w-full">
          Receive return
        </ButtonLink>
      ),
    },
  ];

  const receivedColumns: Column<ReturnRow>[] = [
    ...common.slice(0, 2),
    {
      key: "received",
      title: "Received",
      cell: (r) => (
        <>
          <TimeText time={r.receivedTime} />
          <CellSub className="font-normal">
            <span>by {r.receivedBy}</span>
          </CellSub>
        </>
      ),
    },
    {
      key: "outcome",
      title: "Check",
      mobile: "aside",
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusBadge word="RECEIVED" />
          {r.discrepancy && <Flag family="problem">Discrepancy</Flag>}
        </span>
      ),
    },
    { key: "note", title: "Note", mobile: "wide", cell: (r) => (r.note ? `“${r.note}”` : <span className="text-ink-muted">All units intact</span>) },
  ];

  return (
    <>
      <PageHeader title="Returns" count={waiting.length === 0 ? "No return waits for the warehouse." : `${plural(waiting.length, "return")} to receive.`} />
      <div className="grid gap-5 lg:gap-6">
        <Slip labelledBy="toReceiveTitle">
          <SlipHeader title="To receive" titleID="toReceiveTitle" count={waiting.length} />
          <SlipStrip>
            <Note>A returned package changes no stock until the warehouse has checked its units and their condition here.</Note>
          </SlipStrip>
          <DataTable columns={waitingColumns} rows={waiting} rowKey={(r) => r.returnID} label="Returns to receive" cardsUntil="xl" empty={<AllClear title="All clear">No Delivery Worker is bringing a package back. Reported returns appear here.</AllClear>} />
        </Slip>
        <Slip labelledBy="receivedTitle">
          <SlipHeader title="Received in the last 7 days" titleID="receivedTitle" count={received.length} />
          <DataTable columns={receivedColumns} rows={received} rowKey={(r) => r.returnID} label="Returns received in the last 7 days" empty={<p className="px-4 py-4 text-small text-ink-muted md:px-5">No return was received in the last 7 days.</p>} />
        </Slip>
      </div>
    </>
  );
}
