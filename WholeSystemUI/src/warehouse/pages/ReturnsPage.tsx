// Returns (work page, MASTER 11.1 and 19.3; CHANGE_PLAN.md 4.7): the packages that Delivery Workers hand back and the Warehouse checks,
// the oldest first, and the ones checked in the last 7 days with their result.

import { DataTable, type Column } from "../../shared/components/DataTable";
import { AllClear, ButtonLink, CellSub, Empty, Flag, PageHeader, Slip, SlipHeader, StatusBadge, TimeText } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { useWideTables, useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { plural } from "../../shared/lib/format";
import { readReturns } from "../api/warehouse";
import type { ReturnRow } from "../api/types";
import { PackageCell } from "../components/PackageCell";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { returnCounts } from "../lib/words";

export function ReturnsPage() {
  const loaded = useLoad(readReturns, []);
  const tableFromXl = useWideWorkTables();
  const tableFromMd = useWideTables();
  if (loaded.status === "loading") return <PageLoading title="Returns" />;
  if (loaded.status === "error" || !loaded.data) return <LoadFailed title="Returns" message={loaded.message} onRetry={loaded.reload} />;
  const { waitingRowList: waiting, checkedRowList: checked } = loaded.data;

  const packageColumn = (isTable: boolean): Column<ReturnRow> => ({
    key: "package",
    title: "Package ID",
    mobile: "title",
    cell: (r) => (
      <PackageCell packageID={isTable ? r.packageID : `Package ${r.packageID}`} packageCode={r.packageCode} orderReference={r.orderReference}>
        {r.orderStatus === "CANCELLED" && r.status === "AWAITING_WAREHOUSE" && (
          <span className="mt-1.5 block">
            <Flag family="closed">Order cancelled</Flag>
          </span>
        )}
      </PackageCell>
    ),
  });

  const waitingColumns: Column<ReturnRow>[] = [
    packageColumn(tableFromXl),
    {
      key: "handedBack",
      title: "Handed back",
      mobile: "wide",
      cell: (r) => (
        <>
          <TimeText time={r.handedBackTime} />
          <CellSub className="font-normal">
            <span>by {r.handedBackBy}</span>
          </CellSub>
        </>
      ),
    },
    { key: "reason", title: "Reason", mobile: "wide", cell: (r) => (r.reason ? `“${r.reason}”` : <Empty />) },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (r) => (
        <ButtonLink small to={`/warehouse/returns/${r.returnID}`} aria-label={`Check return of package ${r.packageID}`} className="whitespace-nowrap max-sm:w-full">
          Check return
        </ButtonLink>
      ),
    },
  ];

  const checkedColumns: Column<ReturnRow>[] = [
    packageColumn(tableFromMd),
    {
      key: "checked",
      title: "Checked",
      cell: (r) => (
        <>
          <TimeText time={r.checkedTime} />
          <CellSub className="font-normal">
            <span>by {r.checkedBy}</span>
          </CellSub>
        </>
      ),
    },
    {
      key: "units",
      title: "Units",
      cell: (r) => (
        <>
          {returnCounts(r.lineList)}
          {r.note && (
            <CellSub className="font-normal">
              <span>“{r.note}”</span>
            </CellSub>
          )}
        </>
      ),
    },
    { key: "result", title: "Result", mobile: "aside", cell: (r) => <StatusBadge word={r.result ?? "RECEIVED"} /> },
  ];

  return (
    <>
      <PageHeader title="Returns" count={waiting.length === 0 ? "No return waits for a check." : `${plural(waiting.length, "return")} to check.`} />
      <div className="grid gap-5 lg:gap-6">
        <Slip labelledBy="toCheckTitle">
          <SlipHeader title="To check" titleID="toCheckTitle" count={waiting.length} />
          <DataTable columns={waitingColumns} rows={waiting} rowKey={(r) => r.returnID} label="Returns to check" cardsUntil="xl" empty={<AllClear title="All clear">No Delivery Worker is bringing a package back. A package that is handed back appears here.</AllClear>} />
        </Slip>
        <Slip labelledBy="checkedTitle">
          <SlipHeader title="Checked in the last 7 days" titleID="checkedTitle" count={checked.length} />
          <DataTable columns={checkedColumns} rows={checked} rowKey={(r) => r.returnID} label="Returns checked in the last 7 days" empty={<p className="px-4 py-4 text-small text-ink-muted md:px-5">No return was checked in the last 7 days.</p>} />
        </Slip>
      </div>
    </>
  );
}
