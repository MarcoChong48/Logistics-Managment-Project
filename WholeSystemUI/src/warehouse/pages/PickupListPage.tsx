// Pickup list (detail page, MASTER 11.3 and 19.3): its QR label (what a Delivery Worker scans to claim it), its
// facts, and each package with its collection outcome.

import { useParams } from "react-router";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { QRLabel, printLabel } from "../../shared/components/QRLabel";
import { ProgressCount } from "../../shared/components/ProgressCount";
import { BackLink, Button, CellSub, FactList, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { plural } from "../../shared/lib/format";
import { connected, NOT_CONNECTED, readPickupList } from "../api/warehouse";
import type { ListPackage } from "../api/types";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { Printer } from "lucide-react";

export function PickupListPage() {
  const { id = "" } = useParams();
  const listID = Number(id);
  const loaded = useLoad(() => readPickupList(listID), [listID]);
  const back = <BackLink to="/warehouse/pickup-lists">Back to pickup lists</BackLink>;
  const title = `Pickup list ${Number.isFinite(listID) ? listID : ""}`;

  if (!connected.pickupListsPage) return <PageHeader title="Pickup list" back={back} count={NOT_CONNECTED} />;
  if (loaded.status === "loading") return <PageLoading title={title} back={back} />;
  if (loaded.code === 404) return <Refused title={title} back={back} message={loaded.message} sentence="Open the list from Pickup lists." action={{ to: "/warehouse/pickup-lists", label: "Open pickup lists" }} />;
  if (loaded.status === "error" || !loaded.data) return <LoadFailed title={title} back={back} message={loaded.message} onRetry={loaded.reload} />;

  const l = loaded.data;
  const collected = l.packages.filter((p) => p.outcome === "COLLECTED").length;
  const look = l.status === "OPEN" ? { label: "Open", family: "waiting" as const } : undefined;

  const columns: Column<ListPackage>[] = [
    { key: "package", title: "Package", mobile: "title", cell: (p) => <span className="whitespace-nowrap font-semibold">{p.packageCode}</span> },
    { key: "order", title: "Order", cell: (p) => <TextLink to={`/warehouse/history/${encodeURIComponent(p.orderReference)}`}>{p.orderReference}</TextLink> },
    {
      key: "outcome",
      title: "Outcome",
      mobile: "aside",
      cell: (p) => <StatusBadge look={p.outcome === "PENDING" ? { label: "Pending", family: "waiting" } : undefined} word={p.outcome} />,
    },
    {
      key: "when",
      title: "When",
      cell: (p) =>
        p.outcomeTime ? (
          <>
            <TimeText time={p.outcomeTime} />
            <CellSub className="font-normal">
              <span>by {p.outcomeBy}</span>
            </CellSub>
          </>
        ) : (
          <span className="text-ink-muted">Not collected yet</span>
        ),
    },
    {
      key: "details",
      title: "Details",
      mobile: "wide",
      cell: (p) =>
        p.reason ? (
          <>
            <span className="font-semibold">{p.reason}</span>
            {p.note && <CellSub className="font-normal">“{p.note}”</CellSub>}
            {p.settledBy && (
              <CellSub className="font-normal">
                Settled by {p.settledBy}, <TimeText time={p.settledTime} />
              </CellSub>
            )}
          </>
        ) : (
          <span className="text-ink-muted">-</span>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <span>Pickup list {l.pickupListID}</span>
            <StatusBadge look={look} word={l.status} />
          </>
        }
        count={`${plural(l.packages.length, "package")}, ${collected} collected.`}
      />
      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-5 lg:gap-6">
          <Slip labelledBy="listFactsTitle">
            <SlipHeader title="Collection" titleID="listFactsTitle" />
            <SlipBody className="flex flex-col gap-5">
              <ProgressCount id="listProgress" done={collected} total={l.packages.length} words="packages collected" left={l.status === "OPEN" ? "Waiting for a Delivery Worker to claim the list" : `${plural(l.packages.length - collected, "package")} not collected`} complete="Every package collected" compact />
              <FactList
                columns={2}
                facts={[
                  ["Made by", l.createdBy],
                  ["Made", <TimeText time={l.createdTime} />],
                  ["Claimed by", l.claimedBy ?? "Not claimed yet"],
                  ["Claimed", <TimeText time={l.claimedTime} />],
                  ["Closed", <TimeText time={l.closedTime} />],
                ]}
              />
            </SlipBody>
          </Slip>
          <Slip labelledBy="listPackagesTitle">
            <SlipHeader title="Packages" titleID="listPackagesTitle" count={l.packages.length} />
            <DataTable columns={columns} rows={l.packages} rowKey={(p) => p.packageID} label="Packages on this list" />
          </Slip>
        </div>
        <Slip labelledBy="listQrTitle" className="xl:sticky xl:top-[84px]">
          <SlipHeader title="List QR" titleID="listQrTitle" />
          <SlipBody className="flex flex-col gap-4">
            <QRLabel payload={l.listCode} title={`Pickup list ${l.pickupListID}`} caption={plural(l.packages.length, "package")} />
            <p className="text-small text-ink-muted">The Delivery Worker scans this code to claim the list. Claiming changes no order and moves no package.</p>
            <div>
              <Button icon={<Printer aria-hidden="true" className="size-4" />} onClick={printLabel}>
                Print label
              </Button>
            </div>
          </SlipBody>
        </Slip>
      </div>
    </>
  );
}
