// Attempt history (list page, MASTER 11.2 and 19.4): every delivery attempt of the worker, newest first, with search
// and the outcome and proof filters in the address, 20 a page; then the summaries kept after the retention period.
// A proof picture is shown only while its attempt is on the way.

import { useEffect, useState } from "react";
import { History, Search } from "lucide-react";
import { Button, CellSub, EmptyState, Note, PageHeader, Slip, SlipHeader, SlipStrip, StatusBadge, TimeText } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { SelectBox, inputClass } from "../../shared/components/form";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useListParams } from "../../shared/lib/useListParams";
import { useWideTables } from "../../shared/lib/useMediaQuery";
import { formatClock } from "../../shared/lib/format";
import { hidePrivateValue } from "../../shared/lib/privacy";
import { cn } from "../../shared/lib/cn";
import type { Attempt, RetainedSummary } from "../api/types";
import { PackageLink } from "../components/PackageLink";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { ProofWindow } from "../components/ProofWindow";
import { FAILURE_WORDS, isCodeSearch, proofWords } from "../lib/words";

const PAGE = 20;
const OUTCOMES = [
  { value: "ALL", label: "All outcomes" },
  { value: "IN_PROGRESS", label: "On the way" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "FAILED", label: "Failed" },
  { value: "STOPPED", label: "Stopped" },
];
const PROOFS = [
  { value: "ALL", label: "All proof" },
  { value: "PHOTO", label: "Photo" },
  { value: "SIGNATURE", label: "Signature" },
  { value: "NONE", label: "No proof" },
];

export function HistoryPage() {
  const workspace = useDeliveryWorkspace();
  const { values, set, clear } = useListParams({ q: "", outcome: "ALL", proof: "ALL", page: "1" });
  const [localSearch, setLocalSearch] = useState("");
  const [previewID, setPreviewID] = useState<string | null>(null);
  const isTable = useWideTables();
  const urlSearch = isCodeSearch(values.q) ? values.q : "";
  const search = urlSearch || localSearch;

  useEffect(() => {
    if (values.q && !urlSearch) set({ q: "", page: values.page });
  }, [set, urlSearch, values.page, values.q]);

  if (workspace.status === "loading") return <PageLoading title="Attempt history" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Attempt history" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const query = search.trim().toLowerCase();
  const all = ws.attempts;
  const preview = previewID ? all.flatMap((attempt) => attempt.proofs).find((proof) => proof.id === previewID && proof.url) : null;
  const rows = all.filter((a) => {
    if (values.outcome !== "ALL" && a.outcome !== values.outcome) return false;
    if (values.proof === "NONE" && a.proofs.length > 0) return false;
    if (values.proof !== "ALL" && values.proof !== "NONE" && !a.proofs.some((p) => p.type === values.proof)) return false;
    return !query || `${a.orderReference} ${a.packageId} ${a.id}`.toLowerCase().includes(query);
  });
  const filtered = Boolean(query) || values.outcome !== "ALL" || values.proof !== "ALL";
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(pageCount, Math.max(1, Number(values.page) || 1));

  const columns: Column<Attempt>[] = [
    {
      key: "package",
      title: "Package ID",
      mobile: "title",
      className: "min-w-[148px]",
      cell: (a) => <PackageLink id={a.packageId} orderReference={a.orderReference} isTable={isTable} />,
    },
    {
      key: "outcome",
      title: "Outcome",
      mobile: "aside",
      cell: (a) => (a.outcome === "IN_PROGRESS" ? <span className="font-semibold">On the way</span> : <StatusBadge word={a.outcome} />),
    },
    {
      key: "reason",
      title: "Reason and note",
      mobile: "wide",
      mobileHidden: (a) => a.outcome !== "FAILED" && a.outcome !== "STOPPED",
      className: "min-w-[200px]",
      cell: (a) =>
        a.outcome === "FAILED" ? (
          <div>
            <p>{FAILURE_WORDS[a.reason ?? "OTHER"] ?? "Other"}</p>
            {a.note && <p className="text-small text-ink-muted">“{hidePrivateValue(a.note)}”</p>}
          </div>
        ) : a.outcome === "STOPPED" ? (
          "An Admin changed the order."
        ) : (
          <span className="text-ink-muted">-</span>
        ),
    },
    {
      key: "started",
      title: "Started",
      mobile: "field",
      cell: (a) => (
        <>
          <TimeText time={a.startedAt} />
          <CellSub>Attempt {a.id}</CellSub>
        </>
      ),
    },
    { key: "finished", title: "Finished", mobile: "field", mobileHidden: (a) => a.endedAt === null, cell: (a) => <TimeText time={a.endedAt} /> },
    {
      key: "proof",
      title: "Proof",
      mobile: "wide",
      mobileHidden: (a) => a.proofs.length === 0,
      cell: (a) =>
        a.proofs.length === 0 ? (
          <span className="text-ink-muted">-</span>
        ) : (
          <ul className="space-y-1">
            {a.proofs.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="whitespace-nowrap">
                  {proofWords(p.type)}, <span className="tabular">{formatClock(p.createdAt)}</span>
                </span>
                {p.url ? (
                  <Button small level="quiet" className="-mx-2" onClick={() => setPreviewID(p.id)} aria-label={`Show the ${proofWords(p.type).toLowerCase()} of attempt ${a.id}`}>
                    Show
                  </Button>
                ) : (
                  <span className="text-small text-ink-muted">Saved, not shown</span>
                )}
              </li>
            ))}
          </ul>
        ),
    },
  ];

  const retainedColumns: Column<RetainedSummary>[] = [
    { key: "package", title: "Package ID", mobile: "title", cell: (r) => <PackageLink id={r.packageId} orderReference={r.orderReference} isTable={isTable} /> },
    { key: "outcome", title: "Outcome", mobile: "aside", cell: (r) => <StatusBadge word={r.outcome} /> },
    { key: "time", title: "Time", mobile: "field", cell: (r) => <TimeText time={r.eventAt} /> },
  ];

  return (
    <>
      <PageHeader title="Attempt history" count={filtered ? `${rows.length} of ${all.length} attempts` : `${all.length} attempts`} />
      <div className="space-y-5 lg:space-y-6">
        <Slip labelledBy="attemptsTitle">
          <h2 id="attemptsTitle" className="sr-only">
            Delivery attempts
          </h2>
          <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 md:flex-row md:flex-wrap md:items-end md:px-5">
            <label className="relative block min-w-0 md:w-[300px]">
              <span className="sr-only">Search attempt history</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
              <input type="search" name="search" autoComplete="off" spellCheck={false} placeholder="Search order, package or attempt…" value={search} onChange={(event) => {
                const input = event.target.value;
                const code = isCodeSearch(input);
                setLocalSearch(code ? "" : input);
                set({ q: code ? input : "" });
              }} className={cn(inputClass, "pl-9")} />
            </label>
            <div className="grid grid-cols-2 gap-3 md:flex">
              <div className="flex flex-col gap-1">
                <label htmlFor="historyOutcome" className="text-label font-semibold">
                  Outcome
                </label>
                <SelectBox id="historyOutcome" name="outcome" value={values.outcome} onChange={(v) => set({ outcome: v })} options={OUTCOMES} className="md:w-[180px]" />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="historyProof" className="text-label font-semibold">
                  Proof
                </label>
                <SelectBox id="historyProof" name="proof" value={values.proof} onChange={(v) => set({ proof: v })} options={PROOFS} className="md:w-[160px]" />
              </div>
            </div>
            {filtered && (
              <Button level="quiet" className="self-start md:self-end" onClick={() => {
                setLocalSearch("");
                clear();
              }}>
                Clear
              </Button>
            )}
          </div>
          <DataTable
            columns={columns}
            rows={rows.slice((page - 1) * PAGE, page * PAGE)}
            rowKey={(a) => a.id}
            label="Delivery attempts"
            minWidth="min-w-[920px]"
            empty={
              <EmptyState icon={<History aria-hidden="true" className="size-7" />} title={filtered ? "No attempts match these filters." : "No delivery attempt yet."} action={filtered ? <Button onClick={clear}>Clear filters</Button> : undefined}>
                {filtered ? undefined : "Attempts you start appear here."}
              </EmptyState>
            }
          />
          {pageCount > 1 && <Pager page={page} pageCount={pageCount} onPage={(n) => set({ page: String(n) })} label="Pages of attempts" />}
        </Slip>

        {ws.retainedSummaries.length > 0 && (
          <Slip labelledBy="retainedTitle">
            <SlipHeader title="Retained summaries" titleID="retainedTitle" count={ws.retainedSummaries.length} />
            <SlipStrip>
              <Note>The details and proof of these attempts were removed after the retention period of one year. Only the outcome and its time are kept.</Note>
            </SlipStrip>
            <DataTable columns={retainedColumns} rows={ws.retainedSummaries} rowKey={(r) => `${r.packageId}-${r.eventAt}`} label="Retained summaries" />
          </Slip>
        )}
      </div>
      {preview && <ProofWindow proof={preview} onClose={() => setPreviewID(null)} />}
    </>
  );
}
