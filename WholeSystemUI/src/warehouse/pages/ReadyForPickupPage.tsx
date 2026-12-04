// Ready for pickup (list page, MASTER 11.2 and 19.3; CHANGE_PLAN.md 4.6): the packages that must still stand on the pickup shelf, the
// longest wait first, and who takes each one. A package opens its packing and pickup. There is no other action.

import { DataTable, type Column } from "../../shared/components/DataTable";
import { SegmentedFilter } from "../../shared/components/SegmentedFilter";
import { AllClear, EmptyState, Flag, Note, PageHeader, Slip, SlipHeader, SlipStrip, TextLink, TimeText } from "../../shared/components/ui";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { now } from "../../shared/lib/clock";
import { formatAge, plural } from "../../shared/lib/format";
import { statusLook } from "../../shared/lib/status";
import { readReadyPackages } from "../api/warehouse";
import type { ReadyPackage } from "../api/types";
import { PackageCell } from "../components/PackageCell";
import { LoadFailed, PageLoading } from "../components/PageStates";

const FILTERS = ["READY_FOR_PICKUP", "READY_FOR_REDELIVERY"];

export function ReadyForPickupPage() {
  const loaded = useLoad(readReadyPackages, []);
  const wide = useWideWorkTables();
  const { values, set } = useListParams({ status: "" });

  if (loaded.status === "loading") return <PageLoading title="Ready for pickup" />;
  if (loaded.status === "error" || !loaded.data) return <LoadFailed title="Ready for pickup" message={loaded.message} onRetry={loaded.reload} />;
  const all = loaded.data.packageRowList;
  const count = (status: string) => all.filter((p) => !status || p.orderStatus === status).length;
  const shown = all.filter((p) => !values.status || p.orderStatus === values.status);

  const columns: Column<ReadyPackage>[] = [
    {
      key: "package",
      title: "Package ID",
      mobile: "title",
      cell: (p) => (
        <PackageCell
          packageID={
            <TextLink to={`/warehouse/ready-for-pickup/${encodeURIComponent(p.orderReference)}`} aria-label={`Package ${p.packageID} of order ${p.orderReference}`}>
              {wide ? p.packageID : `Package ${p.packageID}`}
            </TextLink>
          }
          packageCode={p.packageCode}
          orderReference={p.orderReference}
        >
          {p.orderStatus === "READY_FOR_REDELIVERY" && (
            <span className="mt-1.5 block">
              <Flag family="closed">Redelivery</Flag>
            </span>
          )}
        </PackageCell>
      ),
    },
    {
      key: "worker",
      title: "Delivery Worker",
      mobile: "wide",
      cell: (p) => p.assignedDeliveryWorker ?? <Flag family="waiting">Waiting for a Delivery Worker</Flag>,
    },
    {
      key: "since",
      title: "Waiting since",
      mobile: "wide",
      cell: (p) => (
        <>
          <TimeText time={p.readyTime} />
          <span className="text-ink-muted">, {formatAge(p.readyTime, now())}</span>
        </>
      ),
    },
    { key: "units", title: "Units", numeric: true, cell: (p) => p.units },
  ];

  return (
    <>
      <PageHeader title="Ready for pickup" count={all.length === 0 ? "No package waits for collection." : `${plural(all.length, "package")} ${all.length === 1 ? "waits" : "wait"} for collection.`} />
      <Slip labelledBy="readyTitle">
        <SlipHeader title="Packages" titleID="readyTitle" count={shown.length} />
        {all.length > 0 && (
          <div className="border-b border-line px-4 py-3 md:px-5">
            <SegmentedFilter
              label="Show packages"
              value={values.status}
              onChange={(status) => set({ status })}
              options={[{ value: "", label: "All", count: all.length }, ...FILTERS.map((status) => ({ value: status, label: statusLook(status).label, count: count(status) }))]}
            />
          </div>
        )}
        {loaded.data.isLimited && (
          <SlipStrip>
            <Note>Only the {all.length} longest waits are listed.</Note>
          </SlipStrip>
        )}
        <DataTable
          columns={columns}
          rows={shown}
          rowKey={(p) => p.packageID}
          label="Packages that wait for collection"
          cardsUntil="xl"
          empty={all.length === 0 ? <AllClear title="All clear">Every packed package is with its Delivery Worker. New ones appear here after packing.</AllClear> : <EmptyState title="No package has this status." />}
        />
      </Slip>
    </>
  );
}
