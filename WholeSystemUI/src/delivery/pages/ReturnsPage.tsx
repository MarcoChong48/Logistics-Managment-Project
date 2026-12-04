// Returns (work page, MASTER 11.1 and 19.4; CHANGE_PLAN.md 4.7): every package that goes back to the warehouse on one list, the ones to hand
// back first, then the ones the Warehouse has not checked yet. Finished returns follow with their result.

import { useState } from "react";
import { ChevronDown, RefreshCw, Undo2 } from "lucide-react";
import { AllClear, Button, EmptyState, Flag, Note, PageHeader, Slip, SlipHeader, SlipStrip, StatusBadge, TimeText } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useListParams } from "../../shared/lib/useListParams";
import { useWideTables, useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { startOfToday } from "../../shared/lib/clock";
import { plural } from "../../shared/lib/format";
import { hidePrivateValue } from "../../shared/lib/privacy";
import type { ReturnRecord, Task } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { HandBackDialog } from "../components/Dialogs";
import { LostAnswer } from "../components/LostAnswer";
import { OrderChanged, type Over } from "../components/OrderChanged";
import { PackageLink } from "../components/PackageLink";
import { countsOf, FAILURE_WORDS, mustGoBack, onTheWayBack, phaseOf, RETURNS_UNAVAILABLE, returnWord, sortTasks } from "../lib/words";
import { useWaitingChange } from "../lib/usePendingChange";

const PAGE = 20;

/** A package on its way back: still to hand back (`task`), or handed back and not checked yet. */
interface Going {
  id: string;
  orderReference: string;
  word: string;
  why: string;
  /** When it was handed back, or when its order was cancelled. */
  since: number | null;
  task: Task | null;
}

export function ReturnsPage() {
  const workspace = useDeliveryWorkspace();
  const { values, set } = useListParams({ page: "1" });
  const tableFromXl = useWideWorkTables();
  const tableFromMd = useWideTables();
  const [dialog, setDialog] = useState<Task | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const blocked = Boolean(useWaitingChange().pending);

  if (workspace.status === "loading") return <PageLoading title="Returns" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Returns" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const c = countsOf(ws, startOfToday());
  const failure = (t: Task) => ws.attempts.find((a) => a.orderReference === t.orderReference && a.outcome === "FAILED")?.reason;
  const why = (t: Task) => (phaseOf(t) === "moved" ? "An Admin moved this delivery to another worker." : `The delivery failed: ${(FAILURE_WORDS[failure(t) ?? "OTHER"] ?? "Other").toLowerCase()}.`);
  const tasks = sortTasks(ws);
  const going: Going[] = [
    ...tasks.filter(mustGoBack).map((t) => ({ id: t.id, orderReference: t.orderReference, word: t.status, why: why(t), since: null, task: t })),
    ...onTheWayBack(ws).map((r) => ({ id: r.packageId, orderReference: r.orderReference, word: returnWord(r), why: r.bringBack ? "Bring it back: the order was cancelled." : `“${hidePrivateValue(r.reason)}”`, since: r.createdAt, task: null })),
  ];
  const notDelivered = tasks.filter((t) => t.canReturn && !mustGoBack(t));
  const finished = ws.returns.filter((r) => r.status !== "AWAITING_WAREHOUSE");
  const pageCount = Math.max(1, Math.ceil(finished.length / PAGE));
  const page = Math.min(pageCount, Math.max(1, Number(values.page) || 1));

  const goingColumns: Column<Going>[] = [
    {
      key: "package",
      title: "Package ID",
      mobile: "title",
      cell: (r) => (
        <PackageLink id={r.id} orderReference={r.orderReference} isTable={tableFromXl} flag={r.task && phaseOf(r.task) === "moved" && <Flag family="closed">Reassigned</Flag>} />
      ),
    },
    { key: "state", title: "State", mobile: "aside", cell: (r) => <StatusBadge word={r.word} /> },
    { key: "why", title: "Why", mobile: "wide", className: "min-w-[220px]", cell: (r) => r.why },
    { key: "since", title: "Since", mobile: "wide", mobileHidden: (r) => r.since === null, cell: (r) => <TimeText time={r.since} /> },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      mobileHidden: (r) => !r.task,
      cell: (r) =>
        r.task ? (
          <Button small onClick={() => setDialog(r.task)} blocked={blocked} aria-label={`Hand back to the warehouse: package ${r.id}`} className="whitespace-nowrap max-md:w-full">
            Hand back to the warehouse
          </Button>
        ) : (
          <span className="text-ink-muted">Bring it to the warehouse</span>
        ),
    },
  ];

  const finishedColumns: Column<ReturnRecord>[] = [
    { key: "package", title: "Package ID", mobile: "title", className: "min-w-[132px]", cell: (r) => <PackageLink id={r.packageId} orderReference={r.orderReference} isTable={tableFromMd} /> },
    { key: "result", title: "Result", mobile: "aside", cell: (r) => <StatusBadge word={returnWord(r)} /> },
    { key: "handedBack", title: "Handed back", mobile: "field", cell: (r) => <TimeText time={r.createdAt} /> },
    { key: "checked", title: "Checked", mobile: "field", cell: (r) => <TimeText time={r.receivedAt} /> },
    { key: "reason", title: "Reason", mobile: "wide", cell: (r) => <span>“{hidePrivateValue(r.reason)}”</span> },
  ];

  return (
    <>
      <PageHeader
        title="Returns"
        count={
          going.length === 0
            ? "Nothing to bring back. All clear."
            : c.toHandBack > 0
              ? `${plural(c.toHandBack, "package")} to hand back${c.returns > 0 ? `, ${c.returns} to bring to the warehouse` : ""}.`
              : `${plural(c.returns, "package")} to bring to the warehouse.`
        }
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={workspace.reload}>
            Refresh
          </Button>
        }
      />
      {over && <OrderChanged over={over} workspace={ws} />}
      <LostAnswer className="mb-5 lg:mb-6" />
      <div className="space-y-5 lg:space-y-6">
        <Slip labelledBy="goingTitle">
          <SlipHeader title="Back to the warehouse" titleID="goingTitle" count={going.length} />
          {(going.length > 0 || !ws.capabilities.returns) && (
            <SlipStrip>
              <Note>{ws.capabilities.returns ? "You stay responsible for a package until the Warehouse has checked it." : RETURNS_UNAVAILABLE}</Note>
            </SlipStrip>
          )}
          <DataTable
            columns={goingColumns}
            rows={going}
            rowKey={(r) => r.id}
            label="Packages that go back to the warehouse"
            cardsUntil="xl"
            empty={<AllClear title="All clear">No package of yours has to go back. A failed delivery appears here.</AllClear>}
          />
          {notDelivered.length > 0 && (
            <details className="group border-t border-line">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-label font-semibold text-teal-hover hover:bg-hover md:px-5 [&::-webkit-details-marker]:hidden">
                <span>Hand back a package before its delivery ({notDelivered.length})</span>
                <ChevronDown aria-hidden="true" className="size-4 text-ink-muted transition-transform duration-[140ms] group-open:rotate-180" />
              </summary>
              <p className="border-t border-line px-4 pt-3 text-small text-ink-muted md:px-5">Only when something is wrong with it, for example a damaged box.</p>
              <ul className="divide-y divide-line">
                {notDelivered.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 md:px-5">
                    <span>
                      <span className="block font-semibold tabular">Package {t.id}</span>
                      <span className="block text-small text-ink-muted">Order {t.orderReference}</span>
                    </span>
                    <Button small onClick={() => setDialog(t)} blocked={blocked} aria-label={`Hand back package ${t.id} to the warehouse`}>
                      Hand back
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Slip>

        <Slip labelledBy="finishedTitle">
          <SlipHeader title="Finished returns" titleID="finishedTitle" count={finished.length} />
          <DataTable
            columns={finishedColumns}
            rows={finished.slice((page - 1) * PAGE, page * PAGE)}
            rowKey={(r) => r.id}
            label="Finished returns"
            minWidth="min-w-[660px]"
            empty={<EmptyState icon={<Undo2 aria-hidden="true" className="size-7" />} title="No finished return yet.">A package that the Warehouse has checked appears here.</EmptyState>}
          />
          {pageCount > 1 && <Pager page={page} pageCount={pageCount} onPage={(n) => set({ page: String(n) })} label="Pages of finished returns" />}
        </Slip>
      </div>
      {dialog && <HandBackDialog task={dialog} onClose={() => setDialog(null)} onOver={(message) => setOver({ reference: dialog.orderReference, message })} />}
    </>
  );
}
