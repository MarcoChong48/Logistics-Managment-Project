// Pickup lists (work page, MASTER 11.1 and 19.3; PROJECT_DETAILS 9): choose packed packages and create a list a
// Delivery Worker can claim, settle the packages a Delivery Worker could not collect, and follow the lists.
// GAP: the live backend creates one list per order from the picking task; this page needs the endpoints of
// migration Part 4.4.

import { useMemo, useState } from "react";
import { Truck } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { SegmentedFilter } from "../../shared/components/SegmentedFilter";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { useToast } from "../../shared/components/Toast";
import { AllClear, Button, CellMain, CellSub, EmptyState, Flag, Note, PageHeader, Slip, SlipHeader, SlipStrip, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { startOfToday } from "../../shared/lib/clock";
import { plural } from "../../shared/lib/format";
import { connected, createPickupList, NOT_CONNECTED, readOrder, readPickupWork, releaseForNewList, reportCollectionShortage } from "../api/warehouse";
import type { CollectionProblem, PickupListView, ReadyPackage, TaskLine } from "../api/types";
import { newRequestId } from "../lib/words";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { ReportShortageDialog } from "../components/ReportShortageDialog";

type Open = { kind: "release"; problem: CollectionProblem } | { kind: "shortage"; problem: CollectionProblem; lines: TaskLine[] } | null;

export function PickupListsPage() {
  const work = useLoad(readPickupWork, []);
  const toast = useToast();
  const { values, set } = useListParams({ show: "active" });
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [requestId, setRequestId] = useState(newRequestId);

  const ready = useMemo(() => work.data?.ready ?? [], [work.data]);
  const chosenReady = ready.filter((p) => chosen.has(p.packageID));

  if (!connected.pickupListsPage) return <PageHeader title="Pickup lists" count={NOT_CONNECTED} />;
  if (work.status === "loading") return <PageLoading title="Pickup lists" />;
  if (work.status === "error" || !work.data) return <LoadFailed title="Pickup lists" message={work.message} onRetry={work.reload} />;

  const { problems, lists } = work.data;
  const today = startOfToday();
  const groups: Record<string, PickupListView[]> = {
    active: lists.filter((l) => l.status !== "CLOSED"),
    open: lists.filter((l) => l.status === "OPEN"),
    claimed: lists.filter((l) => l.status === "CLAIMED"),
    closed: lists.filter((l) => l.status === "CLOSED" && (l.closedTime ?? 0) >= today),
    all: lists,
  };
  const show = groups[values.show] ? values.show : "active";
  const shownLists = groups[show];

  const multiBlocked = !connected.multiPackageLists && chosenReady.length > 1 ? "On the live system a pickup list holds one package for now. Choose one package." : null;
  const createBlocked = !connected.pickupListsPage ? NOT_CONNECTED : chosenReady.length === 0 ? "Choose at least one package." : multiBlocked;

  const create = async () => {
    setBusy(true);
    setError(null);
    const result = await createPickupList(chosenReady.map((p) => p.packageID), requestId);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setChosen(new Set());
    setRequestId(newRequestId());
    toast.show("success", result.message);
  };

  const toggle = (id: number, on: boolean) =>
    setChosen((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const allChosen = ready.length > 0 && chosenReady.length === ready.length;

  const readyColumns: Column<ReadyPackage>[] = [
    {
      key: "choose",
      title: "Choose",
      mobile: "title",
      headClassName: "w-14",
      cell: (p) => (
        <div>
          <label className="flex min-h-10 cursor-pointer items-center gap-3 pointer-coarse:min-h-11">
            <input type="checkbox" name="package" checked={chosen.has(p.packageID)} onChange={(e) => toggle(p.packageID, e.target.checked)} aria-label={`Choose package ${p.packageCode}`} className="size-5 shrink-0 cursor-pointer accent-teal" />
            <span className="whitespace-nowrap font-semibold xl:sr-only">{p.packageCode}</span>
          </label>
          {p.redelivery && (
            <span className="mt-1 block pl-8 xl:hidden">
              <Flag family="closed">Redelivery</Flag>
            </span>
          )}
        </div>
      ),
    },
    {
      key: "package",
      title: "Package",
      mobile: "hidden",
      cell: (p) => (
        <>
          <CellMain>
            <span className="whitespace-nowrap font-semibold">{p.packageCode}</span>
            {p.redelivery && <Flag family="closed">Redelivery</Flag>}
          </CellMain>
        </>
      ),
    },
    { key: "order", title: "Order", cell: (p) => <TextLink to={`/warehouse/history/${encodeURIComponent(p.orderReference)}`}>{p.orderReference}</TextLink> },
    { key: "packed", title: "Packed", cell: (p) => <TimeText time={p.packedTime} /> },
    { key: "units", title: "Units", numeric: true, cell: (p) => p.units },
    { key: "status", title: "Status", mobile: "aside", cell: (p) => <StatusBadge word={p.orderStatus} /> },
  ];

  const problemColumns: Column<CollectionProblem>[] = [
    {
      key: "package",
      title: "Package",
      mobile: "title",
      cell: (p) => (
        <>
          <span className="whitespace-nowrap font-semibold">{p.packageCode}</span>
          <CellSub className="font-normal">
            <span>
              Order <TextLink to={`/warehouse/history/${encodeURIComponent(p.orderReference)}`}>{p.orderReference}</TextLink>, on <TextLink to={`/warehouse/pickup-lists/${p.pickupListID}`}>pickup list {p.pickupListID}</TextLink>
            </span>
          </CellSub>
        </>
      ),
    },
    { key: "outcome", title: "Outcome", mobile: "aside", cell: () => <StatusBadge word="CANNOT_COLLECT" /> },
    { key: "reason", title: "Reason", cell: (p) => <span className="font-semibold">{p.reason}</span> },
    {
      key: "who",
      title: "Recorded",
      cell: (p) => (
        <>
          <TimeText time={p.recordedTime} />
          <CellSub className="font-normal">
            <span>by {p.recordedBy}</span>
          </CellSub>
        </>
      ),
    },
    { key: "note", title: "Note", mobile: "wide", cell: (p) => (p.note ? `“${p.note}”` : <span className="text-ink-muted">-</span>) },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (p) => (
        <div className="flex flex-wrap gap-2">
          <Button small blocked={!connected.collectionProblems} onClick={() => setOpen({ kind: "release", problem: p })} aria-label={`Release package ${p.packageCode} for a new list`} className="whitespace-nowrap">
            Release for a new list
          </Button>
          <Button
            small
            blocked={!connected.collectionProblems}
            onClick={async () => {
              const order = await readOrder(p.orderReference);
              if (order.ok && order.data) setOpen({ kind: "shortage", problem: p, lines: order.data.lineList });
              else toast.show("error", order.message);
            }}
            aria-label={`Report shortage for package ${p.packageCode}`}
            className="whitespace-nowrap"
          >
            Report shortage
          </Button>
        </div>
      ),
    },
  ];

  const listColumns: Column<PickupListView>[] = [
    {
      key: "list",
      title: "List",
      mobile: "title",
      cell: (l) => (
        <>
          <TextLink to={`/warehouse/pickup-lists/${l.pickupListID}`} aria-label={`Open pickup list ${l.pickupListID}`}>
            Pickup list {l.pickupListID}
          </TextLink>
          <CellSub className="font-normal">
            <span>
              Made by {l.createdBy}, <TimeText time={l.createdTime} />
            </span>
          </CellSub>
        </>
      ),
    },
    { key: "status", title: "Status", mobile: "aside", cell: (l) => <StatusBadge look={l.status === "OPEN" ? { label: "Open", family: "waiting" } : undefined} word={l.status} /> },
    { key: "packages", title: "Packages", numeric: true, cell: (l) => l.packages.length },
    {
      key: "collected",
      title: "Collected",
      numeric: true,
      cell: (l) => (
        <span className="font-semibold">
          {l.packages.filter((p) => p.outcome === "COLLECTED").length} of {l.packages.length}
        </span>
      ),
    },
    { key: "driver", title: "Delivery Worker", cell: (l) => l.claimedBy ?? <span className="text-ink-muted">Not claimed yet</span> },
  ];

  const problemsCount = problems.length;

  return (
    <>
      <PageHeader
        title="Pickup lists"
        count={ready.length + problemsCount === 0 ? "No package waits for a pickup list." : [ready.length > 0 ? `${plural(ready.length, "package")} ready for a list` : null, problemsCount > 0 ? plural(problemsCount, "collection problem") : null].filter(Boolean).join(", ") + "."}
      />
      <div className="grid gap-5 lg:gap-6">
        <Slip labelledBy="readyTitle">
          <SlipHeader
            title="Ready for a list"
            titleID="readyTitle"
            count={ready.length}
            controls={
              ready.length > 0 ? (
                <>
                  <Button small level="quiet" className="-mx-2" onClick={() => setChosen(allChosen ? new Set() : new Set(ready.map((p) => p.packageID)))}>
                    {allChosen ? "Clear choice" : "Choose all"}
                  </Button>
                  <Button small level="main" icon={<Truck aria-hidden="true" className="size-4" />} busy={busy} busyText="Creating…" blocked={Boolean(createBlocked)} aria-describedby={createBlocked ? "createBlocked" : undefined} onClick={create}>
                    {chosenReady.length > 1 ? `Create list of ${chosenReady.length} packages` : chosenReady.length === 1 ? "Create list of 1 package" : "Create list"}
                  </Button>
                </>
              ) : undefined
            }
          />
          {ready.length > 0 && (
            <SlipStrip>
              <p id="createBlocked" className="text-small text-ink-muted" aria-live="polite">
                {createBlocked ?? `${plural(chosenReady.length, "package")} chosen. The first Delivery Worker who claims the list collects them.`}
              </p>
            </SlipStrip>
          )}
          {error && (
            <div className="px-4 pt-4 md:px-5">
              <p role="alert" className="rounded-control bg-danger-tint px-3.5 py-2.5 font-medium text-problem-fg">
                {error}
              </p>
            </div>
          )}
          <DataTable
            columns={readyColumns}
            rows={ready}
            rowKey={(p) => p.packageID}
            label="Packages ready for a pickup list"
            cardsUntil="xl"
            empty={<AllClear title="All clear">Every packed package is on a pickup list. New packages appear here when packing is confirmed.</AllClear>}
          />
        </Slip>

        <Slip labelledBy="problemsTitle">
          <SlipHeader title="Collection problems" titleID="problemsTitle" count={problemsCount} />
          <SlipStrip>
            <Note>A package that could not be collected stays in the warehouse. Release it for a new list (after repacking, if its packaging is damaged), or report a shortage when goods are damaged or missing.</Note>
          </SlipStrip>
          <DataTable columns={problemColumns} rows={problems} rowKey={(p) => `${p.pickupListID}-${p.packageID}`} label="Collection problems" cardsUntil="xl" empty={<AllClear title="All clear">Every package on a claimed list was collected or is still waiting.</AllClear>} />
        </Slip>

        <Slip labelledBy="listsTitle">
          <SlipHeader title="Lists" titleID="listsTitle" count={lists.length} />
          <div className="border-b border-line px-4 py-3 md:px-5">
            <SegmentedFilter
              label="Show lists"
              value={show}
              onChange={(v) => set({ show: v })}
              options={[
                { value: "active", label: "Open and claimed", count: groups.active.length },
                { value: "open", label: "Open", count: groups.open.length },
                { value: "claimed", label: "Claimed", count: groups.claimed.length },
                { value: "closed", label: "Closed today", count: groups.closed.length },
                { value: "all", label: "All", count: groups.all.length },
              ]}
            />
          </div>
          <DataTable
            columns={listColumns}
            rows={shownLists}
            rowKey={(l) => l.pickupListID}
            label="Pickup lists"
            empty={
              <EmptyState
                title="No pickup list matches this filter."
                action={
                  <Button level="quiet" onClick={() => set({ show: "all" })}>
                    Show all lists
                  </Button>
                }
              />
            }
          />
        </Slip>
      </div>

      {open?.kind === "release" && (
        <ConfirmDialog
          title={`Release package ${open.problem.packageCode} for a new list?`}
          confirmLabel="Release for a new list"
          busyLabel="Releasing…"
          onClose={() => setOpen(null)}
          onConfirm={() => releaseForNewList(open.problem.pickupListID, open.problem.packageID)}
          onSuccess={(result) => {
            setOpen(null);
            afterClose(() => toast.show("success", result.message));
          }}
        >
          <p>
            {open.problem.recordedBy} could not collect it: {open.problem.reason.toLowerCase()}. The package stays on pickup list {open.problem.pickupListID} as Released, and it appears in “Ready for a list” again.
          </p>
          {open.problem.reason === "Packaging damaged" && <Note>Repack it first: the ordered products and quantities stay the same, and the history is kept.</Note>}
        </ConfirmDialog>
      )}

      {open?.kind === "shortage" && (
        <ReportShortageDialog
          reference={open.problem.orderReference}
          lines={open.lines}
          packed
          send={(input, id) => reportCollectionShortage(open.problem.pickupListID, open.problem.packageID, input, id)}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null);
            afterClose(() => toast.show("success", message));
          }}
        />
      )}
    </>
  );
}
