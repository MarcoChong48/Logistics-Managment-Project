// Returns (work page, MASTER 11.1 and 19.4): report the return of a package (after a failed delivery, or before any
// attempt when something is wrong), and follow the returns already reported: the warehouse's receipt and what
// happens next.

import { useState } from "react";
import { RefreshCw, Undo2 } from "lucide-react";
import { AllClear, Button, CellMain, CellSub, EmptyState, Flag, Note, PageHeader, Slip, SlipHeader, SlipStrip, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useListParams } from "../../shared/lib/useListParams";
import { startOfToday } from "../../shared/lib/clock";
import { plural } from "../../shared/lib/format";
import { hidePrivateValue } from "../../shared/lib/privacy";
import type { ReturnRecord, Task } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { ReportReturnDialog } from "../components/Dialogs";
import { countsOf, FAILURE_WORDS, RETURNS_UNAVAILABLE, reviewLine } from "../lib/words";
import { anyPending } from "../lib/usePendingChange";

const PAGE = 20;

export function ReturnsPage() {
  const workspace = useDeliveryWorkspace();
  const { values, set } = useListParams({ page: "1" });
  const [dialog, setDialog] = useState<Task | null>(null);

  if (workspace.status === "loading") return <PageLoading title="Returns" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Returns" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const c = countsOf(ws, startOfToday());
  const blocked = anyPending() ? "Retry the last change first." : null;
  const returnable = ws.tasks.filter((t) => t.canReturn).sort((a, b) => (a.status === "DELIVERY_FAILED" ? 0 : 1) - (b.status === "DELIVERY_FAILED" ? 0 : 1) || a.orderReference.localeCompare(b.orderReference));
  const records = ws.returns;
  const pageCount = Math.max(1, Math.ceil(records.length / PAGE));
  const page = Math.min(pageCount, Math.max(1, Number(values.page) || 1));
  const flags = new Map(ws.reviewQueue.filter((r) => r.type === "CLIENT_REMINDER" || r.type === "FINAL_REVIEW").map((r) => [r.reference, reviewLine(r, ws).flag.label]));

  const lastFailure = (ref: string) => ws.attempts.find((a) => a.orderReference === ref && a.outcome === "FAILED");

  const returnColumns: Column<Task>[] = [
    {
      key: "order",
      title: "Order",
      mobile: "title",
      cell: (t) => (
        <>
          <CellMain>
            <TextLink to={`/delivery/deliveries/${t.orderReference}`}>{t.orderReference}</TextLink>
          </CellMain>
          <CellSub>
            <span className="whitespace-nowrap">{t.qrCode}</span>
          </CellSub>
        </>
      ),
    },
    { key: "state", title: "State", mobile: "aside", cell: (t) => <StatusBadge word={t.status} /> },
    {
      key: "why",
      title: "Why it goes back",
      mobile: "wide",
      cell: (t) => {
        const failure = lastFailure(t.orderReference);
        return t.status === "DELIVERY_FAILED" ? <span>The delivery failed{failure?.reason ? `: ${FAILURE_WORDS[failure.reason]?.toLowerCase() ?? "other"}` : ""}.</span> : <span>Not delivered yet. Return it only when something is wrong with it.</span>;
      },
    },
    {
      key: "items",
      title: "Items",
      mobile: "wide",
      cell: (t) => (
        <ul className="space-y-0.5">
          {t.products.map((p) => (
            <li key={p.sku} className="tabular text-pretty">
              {p.quantity} × {p.name}
            </li>
          ))}
        </ul>
      ),
    },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (t) => (
        <Button small level="secondary" onClick={() => setDialog(t)} blocked={Boolean(blocked)} aria-label={`Report return of order ${t.orderReference}`}>
          Report return
        </Button>
      ),
    },
  ];

  const recordColumns: Column<ReturnRecord>[] = [
    {
      key: "order",
      title: "Order",
      mobile: "title",
      cell: (r) => (
        <>
          <CellMain>
            <TextLink to={`/delivery/deliveries/${r.orderReference}`}>{r.orderReference}</TextLink>
            {flags.has(r.orderReference) && r.followUpStatus === "AWAITING_CLIENT_INSTRUCTION" && <Flag family="waiting">{flags.get(r.orderReference)}</Flag>}
          </CellMain>
          <CellSub>Return {r.id}</CellSub>
        </>
      ),
    },
    { key: "state", title: "State", mobile: "aside", cell: (r) => <StatusBadge word={r.status} /> },
    { key: "followUp", title: "Follow-up", mobile: "field", mobileHidden: (r) => !r.followUpStatus, cell: (r) => (r.followUpStatus ? <StatusBadge word={r.followUpStatus} /> : <span className="text-ink-muted">-</span>) },
    { key: "reported", title: "Reported", mobile: "field", cell: (r) => <TimeText time={r.createdAt} /> },
    { key: "received", title: "Received", mobile: "field", mobileHidden: (r) => r.receivedAt === null, cell: (r) => <TimeText time={r.receivedAt} /> },
    { key: "condition", title: "Condition", mobile: "field", mobileHidden: (r) => r.condition === null, cell: (r) => (r.condition ? (r.condition === "DAMAGED" ? "Damaged" : "Intact") : <span className="text-ink-muted">-</span>) },
    { key: "reason", title: "Reason", mobile: "wide", className: "min-w-[200px]", cell: (r) => <span>“{hidePrivateValue(r.reason)}”</span> },
  ];

  return (
    <>
      <PageHeader
        title="Returns"
        count={c.returns === 0 ? "Nothing to bring back. All clear." : [c.toReport > 0 ? `${plural(c.toReport, "failed delivery", "failed deliveries")} to report` : null, c.toBringBack > 0 ? `${plural(c.toBringBack, "package")} to hand over` : null].filter(Boolean).join(", ") + "."}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={workspace.reload}>
            Refresh
          </Button>
        }
      />
      <div className="space-y-5 lg:space-y-6">
        <Slip labelledBy="returnableTitle">
          <SlipHeader title="Packages you can return" titleID="returnableTitle" count={returnable.length} />
          <SlipStrip>
            <Note>{ws.capabilities.returns ? "The warehouse confirms each return. Until then the package stays with you and no stock changes." : RETURNS_UNAVAILABLE}</Note>
          </SlipStrip>
          <DataTable
            columns={returnColumns}
            rows={returnable}
            rowKey={(t) => t.id}
            label="Packages you can return"
            cardsUntil="xl"
            empty={<AllClear title="All clear">No package of yours needs to go back. Failed deliveries you hold appear here.</AllClear>}
          />
        </Slip>

        <Slip labelledBy="recordsTitle">
          <SlipHeader title="Return records" titleID="recordsTitle" count={records.length} />
          <DataTable
            columns={recordColumns}
            rows={records.slice((page - 1) * PAGE, page * PAGE)}
            rowKey={(r) => r.id}
            label="Return records"
            minWidth="min-w-[860px]"
            empty={<EmptyState icon={<Undo2 aria-hidden="true" className="size-7" />} title="No return reported yet.">Returns you report appear here with what the warehouse found.</EmptyState>}
          />
          {pageCount > 1 && <Pager page={page} pageCount={pageCount} onPage={(n) => set({ page: String(n) })} label="Pages of return records" />}
        </Slip>
      </div>
      {dialog && <ReportReturnDialog task={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}
