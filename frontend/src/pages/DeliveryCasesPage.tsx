// Delivery cases (work page, MASTER 11.1): packages without a Delivery Worker, failed deliveries by stage, and the packages on the road.
// The Warehouse's return check moves a failed delivery on by itself. Only a damaged return waits for the Admin (CHANGE_PLAN.md 4.7).

import { useCallback, useRef, useState } from "react";
import { Download } from "lucide-react";
import { downloadCsv } from "../api/http";
import { apiTime, useWorkQuery, type DecidedRow } from "../api/liveWork";
import {
  countFailedCases,
  failedCasesPath,
  loadDeliveryWorkers,
  loadFailedCases,
  loadHeldPackages,
  loadWaitingPackages,
  reassignDelivery,
  type LiveFailedDeliveryRow as FailedDeliveryRow,
  type LiveHeldRow as HeldPackageRow,
} from "../api/liveCases";
import type { LiveOrderRow } from "../api/liveOrders";
import type { OrderStatus } from "../api/types";
import { Pager } from "../components/Pager";
import { WorkQueryNotice } from "../components/WorkQueryNotice";
import { AllClear, Button, CellMain, CellSub, Empty, FactList, Flag, Note, PageHeader, Slip, SlipHeader, SlipStrip, StatusBadge, TextLink, TimeText } from "../components/ui";
import { DataTable, type Column } from "../components/DataTable";
import { ChangeStatusDialog } from "../components/ChangeStatusDialog";
import { ConfirmDialog, afterClose } from "../components/ConfirmDialog";
import { DeliveryWorkerDialog } from "../components/DeliveryWorkerDialog";
import { BrokenItemLines } from "../components/StuckFacts";
import { ReasonField, SelectField, reasonReady } from "../components/form";
import { SegmentedFilter } from "../components/SegmentedFilter";
import { useToast } from "../components/Toast";
import { useListParams } from "../lib/useListParams";

type Open =
  | { kind: "cancel"; row: FailedDeliveryRow }
  | { kind: "assign"; row: LiveOrderRow }
  | { kind: "reassign"; row: HeldPackageRow }
  | null;

const FILTERS = [
  { value: "RETURN_DAMAGED", label: "Return damaged" },
  { value: "DELIVERY_FAILED", label: "With the Delivery Worker" },
  { value: "AWAITING_WAREHOUSE", label: "Awaiting Warehouse" },
  { value: "READY_FOR_REDELIVERY", label: "Ready for redelivery" },
  { value: "FLAGGED", label: "Failed twice or more" },
  { value: "ALL", label: "All" },
];

const loadFilterCounts = () => Promise.all(FILTERS.map(async (filter) => ({ ...filter, count: await countFailedCases(filter.value) })));

/** Who has or collects the package in this stage. */
function stageLine({ order, deliveryWorker }: FailedDeliveryRow): string | null {
  if (order.orderStatus === "RETURN_DAMAGED") return "At the warehouse";
  if (order.orderStatus === "READY_FOR_REDELIVERY") return deliveryWorker ? `${deliveryWorker} collects it` : "Waiting for a Delivery Worker";
  return deliveryWorker && (order.orderStatus === "AWAITING_WAREHOUSE" ? `${deliveryWorker} brings it back` : `${deliveryWorker} has it`);
}

export function DeliveryCasesPage() {
  const toast = useToast();
  const { values, set } = useListParams({ show: "ALL", page: "1", heldPage: "1" });
  // Old addresses of this page name filters that are gone with the client requests.
  const show = FILTERS.some((f) => f.value === values.show) ? values.show : "ALL";
  /** Orders that were decided during this visit, with their new status: the row keeps its place. */
  const [decided, setDecided] = useState<Map<number, OrderStatus>>(new Map());
  const [heldDecisions, setHeldDecisions] = useState<Map<number, DecidedRow>>(new Map());
  const [open, setOpen] = useState<Open>(null);
  const [reason, setReason] = useState("");
  const [worker, setWorker] = useState("");
  const [downloading, setDownloading] = useState(false);
  const focusAfter = useRef<string | null>(null);
  const page = Number(values.page) || 1;
  const heldPage = Number(values.heldPage) || 1;
  const cases = useWorkQuery(useCallback(() => loadFailedCases(show, page), [show, page]));
  const waiting = useWorkQuery(loadWaitingPackages);
  const packages = useWorkQuery(useCallback(() => loadHeldPackages(heldPage), [heldPage]));
  const counts = useWorkQuery(loadFilterCounts);
  const workers = useWorkQuery(loadDeliveryWorkers);
  const eligible = workers.data?.filter((w) => open?.kind === "reassign" && w.id !== open.row.pkg.responsibleWorkerID) ?? [];
  const selectedWorker = eligible.find((w) => String(w.id) === worker) ?? eligible[0];
  const damaged = counts.data?.find((f) => f.value === "RETURN_DAMAGED")?.count;
  const needYou = damaged === undefined || !waiting.data ? undefined : damaged + waiting.data.length;

  const start = (next: Open) => {
    focusAfter.current = null;
    setReason("");
    setWorker("");
    setOpen(next);
  };

  const chooseFilter = (next: string) => {
    setDecided(new Map());
    set({ show: next, page: "1" });
  };

  const download = async () => {
    setDownloading(true);
    try {
      await downloadCsv(failedCasesPath(show), "failed-deliveries.csv");
    } catch (error) {
      toast.show("error", error instanceof Error ? error.message : "The download failed.");
    } finally {
      setDownloading(false);
    }
  };

  const waitingColumns: Column<LiveOrderRow>[] = [
    { key: "package", title: "Package ID", mobile: "title", cell: (r) => <span className="tabular"><span className="md:hidden">Package </span>{r.packageID}</span> },
    { key: "order", title: "Order", cell: (r) => <TextLink to={`/admin/orders/${r.order.orderID}`} state={{ from: "delivery" }}>{r.order.orderReference}</TextLink> },
    { key: "status", title: "Order status", mobile: "aside", cell: (r) => <StatusBadge word={r.order.orderStatus} /> },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (r) => (
        <Button small aria-label={`Assign Delivery Worker to package ${r.packageID}`} onClick={() => start({ kind: "assign", row: r })}>
          Assign Delivery Worker
        </Button>
      ),
    },
  ];

  const columns: Column<FailedDeliveryRow>[] = [
    {
      key: "order",
      title: "Order",
      mobile: "title",
      cell: (r) => (
        <>
          <CellMain>
            <TextLink to={`/admin/orders/${r.order.orderID}`} state={{ from: "delivery" }}>
              {r.order.orderReference}
            </TextLink>
            {r.isRepeatedFailure && <Flag family="problem">Failed {r.failureCount} times</Flag>}
            {r.hasOpenShortage && <Flag family="turn">Open shortage case</Flag>}
          </CellMain>
          {r.packageID !== null && <CellSub className="font-normal tabular">Package {r.packageID}</CellSub>}
        </>
      ),
    },
    {
      key: "failure",
      title: "Last failure",
      mobile: "wide",
      className: "min-w-[220px]",
      cell: (r) =>
        r.latest ? (
          <>
            <p className="font-semibold">{r.latest.reason}</p>
            <CellSub>
              <TimeText time={r.latest.endedTime} />, {r.latest.workerUsername}
            </CellSub>
            {r.latest.note && <CellSub>Note: “{r.latest.note}”</CellSub>}
          </>
        ) : (
          <span className="text-ink-muted">Came back before any delivery attempt</span>
        ),
    },
    {
      key: "stage",
      title: "Stage",
      mobile: "wide",
      className: "min-w-[230px]",
      cell: (r) => {
        const newStatus = decided.get(r.order.orderID);
        if (newStatus) return <div data-decided-cell><StatusBadge word={newStatus} /></div>;
        const line = stageLine(r);
        return (
          <div data-decided-cell>
            <StatusBadge word={r.order.orderStatus} />
            <CellSub>
              {line}
              {r.stageTime && <>{line ? ", since " : "Since "}<TimeText time={r.stageTime} /></>}
            </CellSub>
            {r.facts && r.facts.brokenItems.length > 0 && <div className="mt-1.5"><BrokenItemLines items={r.facts.brokenItems} /></div>}
          </div>
        );
      },
    },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      mobileHidden: (r) => r.order.orderStatus !== "RETURN_DAMAGED" || decided.has(r.order.orderID),
      cell: (r) => {
        if (r.order.orderStatus !== "RETURN_DAMAGED" || decided.has(r.order.orderID)) return <Empty />;
        const label = r.facts?.refundable === 0 ? "Cancel order" : "Refund and cancel";
        return (
          <Button small level="danger" className="whitespace-nowrap" aria-label={`${label}: order ${r.order.orderReference}`} onClick={() => start({ kind: "cancel", row: r })}>
            {label}
          </Button>
        );
      },
    },
  ];

  const heldColumns: Column<HeldPackageRow>[] = [
    {
      key: "package",
      title: "Package ID",
      mobile: "title",
      cell: (r) => (
        <>
          <span className="tabular"><span className="xl:hidden">Package </span>{r.pkg.packageID}</span>
          <CellSub className="font-normal tabular [overflow-wrap:anywhere]">{r.pkg.packageCode}</CellSub>
        </>
      ),
    },
    {
      key: "order",
      title: "Order",
      cell: (r) => (
        <TextLink to={`/admin/orders/${r.order.orderID}`} state={{ from: "delivery" }}>
          {r.order.orderReference}
        </TextLink>
      ),
    },
    { key: "status", title: "Order status", mobile: "aside", cell: (r) => <StatusBadge word={r.order.orderStatus} /> },
    {
      key: "heldBy",
      title: "Held by",
      mobile: "wide",
      className: "min-w-[220px]",
      cell: (r) => {
        const saved = heldDecisions.get(r.pkg.packageID);
        const responsible = saved?.adminDecidedRowWorkerUsername ?? r.pkg.responsibleWorker;
        const reassigned = saved ? apiTime(saved.adminDecidedRowDecidedTime) : r.pkg.lastReassignedTime;
        return (
          <div data-decided-cell>
            <CellMain>
              <span className="font-medium">{r.pkg.heldBy}</span>
              {r.holderNotActive && <Flag family="problem">Worker not active</Flag>}
            </CellMain>
            {responsible && responsible !== r.pkg.heldBy && (
              <CellSub>
                Responsible: <span className="font-semibold text-ink">{responsible}</span>
                {saved && `, reassigned by ${saved.adminDecidedRowDecidedByUsername}`}
                {reassigned && <>, <TimeText time={reassigned} /></>}
              </CellSub>
            )}
          </div>
        );
      },
    },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (r) => {
        if (heldDecisions.has(r.pkg.packageID)) return <Empty />;
        if (r.order.orderStatus === "CANCELLED") return <span className="text-small text-ink-muted">Comes back to the warehouse</span>;
        return (
          <Button small aria-label={`Reassign delivery of order ${r.order.orderReference}`} onClick={() => start({ kind: "reassign", row: r })}>
            Reassign
          </Button>
        );
      },
    },
  ];

  const returnFocus = () => (focusAfter.current ? document.querySelector<HTMLElement>(focusAfter.current) : null);

  return (
    <>
      <PageHeader title="Delivery cases" count={needYou === undefined ? undefined : needYou === 0 ? "Nothing waits for a decision." : `${needYou} ${needYou === 1 ? "needs" : "need"} a decision`} />

      {waiting.error && <Slip className="mb-5"><WorkQueryNotice {...waiting} /></Slip>}
      {waiting.data && waiting.data.length > 0 && (
        <Slip labelledBy="waitingTitle" className="mb-5">
          <SlipHeader title="Waiting for a Delivery Worker" titleID="waitingTitle" count={waiting.data.length} />
          {workers.data?.length === 0 && (
            <SlipStrip>
              <Note>
                No Delivery Worker is active. As soon as one is, the packages are assigned by themselves. <TextLink to="/admin/users?role=DELIVERY_WORKER">Open Delivery Workers</TextLink>
              </Note>
            </SlipStrip>
          )}
          <DataTable label="Packages that wait for a Delivery Worker" columns={waitingColumns} rows={waiting.data} rowKey={(r) => r.order.orderID} />
        </Slip>
      )}

      <Slip labelledBy="failedTitle">
        <SlipHeader
          title="Failed deliveries"
          titleID="failedTitle"
          count={cases.data?.total}
          controls={
            <Button small icon={<Download aria-hidden="true" className="size-4" />} onClick={download} busy={downloading} disabled={!cases.data || cases.pending}>
              Download CSV
            </Button>
          }
        />
        <div className="border-b border-line px-4 py-3 md:px-5">
          <SegmentedFilter label="Stage" options={counts.data ?? FILTERS} value={show} onChange={chooseFilter} />
        </div>
        <SlipStrip>
          <Note>The Warehouse checks each package that comes back. When all items are good, the order is delivered again by itself.</Note>
        </SlipStrip>
        {(cases.error || !cases.data) && <WorkQueryNotice {...cases} />}
        {cases.data && <DataTable
          cardsUntil="xl"
          label="Failed deliveries table"
          columns={columns}
          rows={cases.data.rows}
          rowKey={(r) => r.order.orderID}
          rowProps={(r) => ({ id: `row-delivery-${r.order.orderID}`, className: decided.has(r.order.orderID) ? "lms-decided-row" : undefined })}
          empty={
            <AllClear title="All clear" action={show !== "ALL" ? <Button small level="quiet" onClick={() => chooseFilter("ALL")}>Show all failed deliveries</Button> : undefined}>
              {show === "RETURN_DAMAGED" ? "No damaged return waits for a decision." : "No failed delivery is in this stage."}
            </AllClear>
          }
        />}
        {cases.data && <Pager label="Failed delivery pages" page={cases.data.page} pageCount={cases.data.pageCount} onPage={(n) => { setDecided(new Map()); set({ page: String(n) }); }} />}
      </Slip>

      <Slip labelledBy="heldTitle" className="mt-5">
        <SlipHeader title="Held packages" titleID="heldTitle" count={packages.data?.total} />
        {(packages.error || !packages.data) && <WorkQueryNotice {...packages} />}
        {packages.data && <DataTable
          cardsUntil="xl"
          label="Held packages table"
          columns={heldColumns}
          rows={packages.data.rows}
          rowKey={(r) => r.pkg.packageID}
          rowProps={(r) => ({ id: `row-held-${r.pkg.packageID}`, className: heldDecisions.has(r.pkg.packageID) ? "lms-decided-row" : undefined })}
          empty={<AllClear title="No package is on the road">Packages appear here while a Delivery Worker holds them.</AllClear>}
        />}
        {packages.data && <Pager label="Held package pages" page={packages.data.page} pageCount={packages.data.pageCount} onPage={(n) => { setHeldDecisions(new Map()); set({ heldPage: String(n) }); }} />}
      </Slip>

      {open?.kind === "cancel" && (
        <ChangeStatusDialog
          orderID={open.row.order.orderID}
          reference={open.row.order.orderReference}
          status={open.row.order.orderStatus}
          start="CANCELLED"
          onClose={() => setOpen(null)}
          returnFocus={returnFocus}
          onDone={(newStatus) => {
            setDecided((previous) => new Map(previous).set(open.row.order.orderID, newStatus));
            counts.refresh();
            packages.refresh();
            focusAfter.current = `#row-delivery-${open.row.order.orderID} a`;
            setOpen(null);
          }}
        />
      )}

      {open?.kind === "assign" && (
        <DeliveryWorkerDialog
          packageID={open.row.packageID!}
          reference={open.row.order.orderReference}
          assigned={null}
          onClose={() => setOpen(null)}
          returnFocus={returnFocus}
          onDone={() => {
            waiting.refresh();
            cases.refresh();
            workers.refresh();
            focusAfter.current = "#main";
            setOpen(null);
          }}
        />
      )}

      {open?.kind === "reassign" && (
        <ConfirmDialog
          title={`Reassign the delivery of order ${open.row.order.orderReference}`}
          confirmLabel="Reassign delivery"
          busyLabel="Reassigning…"
          canConfirm={reasonReady(reason) && Boolean(selectedWorker)}
          requirement={selectedWorker ? "Type a reason of at least 5 characters to continue." : "No other active Delivery Worker can take the delivery."}
          onClose={() => setOpen(null)}
          returnFocus={returnFocus}
          onConfirm={() => reassignDelivery(open.row.pkg.packageID, selectedWorker!.id, reason)}
          onSuccess={(r) => {
            if (r.data) setHeldDecisions((previous) => new Map(previous).set(open.row.pkg.packageID, r.data!));
            focusAfter.current = `#row-held-${open.row.pkg.packageID} a`;
            setOpen(null);
            afterClose(() => toast.show("success", r.message));
          }}
        >
          <FactList
            columns={2}
            facts={[
              ["Held by", open.row.pkg.heldBy ?? "-"],
              ["Responsible worker", open.row.pkg.responsibleWorker ?? "-"],
            ]}
          />
          {(workers.error || !workers.data) && <WorkQueryNotice {...workers} />}
          <SelectField
            label="New worker"
            value={selectedWorker ? String(selectedWorker.id) : ""}
            onChange={setWorker}
            options={eligible.map((w) => ({
              value: String(w.id),
              label: `${w.username} (${w.toCollect} to collect, ${w.held} held)`,
            }))}
          />
          <ReasonField value={reason} onChange={setReason} />
          <p className="text-small text-ink-muted">The package only changes hands after Warehouse confirms its return and the new worker collects it.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
