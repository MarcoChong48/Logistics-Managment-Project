// My deliveries (work page, MASTER 11.1 and 19.4): every package with the worker and the step it needs, those on the
// way first. The phase filter lives in the address; the search stays in the page and goes into the address only when
// it is an order or package code, so a recipient's name never does (MASTER 14). A filter can be saved on this device
// (only codes are saved). On a phone each card shows the stop, its next step and the item count; search and saved
// filters sit behind "Search" (after Step C).

import { useState } from "react";
import { ChevronDown, RefreshCw, Search, Truck } from "lucide-react";
import { AllClear, Button, ButtonLink, CellMain, CellSub, EmptyState, Flag, InlineMessage, PageHeader, Slip, StatusBadge, TextLink } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { SegmentedFilter } from "../../shared/components/SegmentedFilter";
import { inputClass } from "../../shared/components/form";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useListParams } from "../../shared/lib/useListParams";
import { useWideTables } from "../../shared/lib/useMediaQuery";
import { startOfToday } from "../../shared/lib/clock";
import { formatClock, plural } from "../../shared/lib/format";
import { cn } from "../../shared/lib/cn";
import type { Task, Workspace } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { DeliveringTo } from "../components/DeliveringTo";
import { ReportReturnDialog, StartDeliveryDialog } from "../components/Dialogs";
import { ATTEMPTS_UNAVAILABLE, countsOf, FAILURE_WORDS, isCodeSearch, phaseOf, sortTasks, taskWord, type Phase } from "../lib/words";
import { anyPending } from "../lib/usePendingChange";

const FILTERS: Array<{ value: "all" | Phase; label: string }> = [
  { value: "all", label: "All" },
  { value: "road", label: "Out for delivery" },
  { value: "start", label: "To start" },
  { value: "failed", label: "Failed" },
  { value: "back", label: "On the way back" },
];

interface SavedFilter {
  q: string;
  show: string;
}

const savedKey = (user: string) => `lms-delivery-filters:${user}`;

function readSaved(user: string): SavedFilter[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(savedKey(user)) ?? "[]");
    return Array.isArray(value) ? value.filter((f) => f && typeof f.q === "string" && (!f.q || isCodeSearch(f.q)) && FILTERS.some((x) => x.value === f.show)).slice(0, 8) : [];
  } catch {
    return [];
  }
}

/** What happens now, in one sentence. */
function stepWords(task: Task, ws: Workspace): string {
  const attempt = ws.attempts.find((a) => a.id === task.activeAttemptId);
  switch (phaseOf(task, ws.capabilities.attempts)) {
    case "road":
      return attempt ? `On the way since ${formatClock(attempt.startedAt)}.` : "On the way.";
    case "start":
      return "Collected, not started.";
    case "failed": {
      const failed = ws.attempts.find((a) => a.orderReference === task.orderReference && a.outcome === "FAILED");
      return failed?.reason ? `Failed: ${FAILURE_WORDS[failed.reason]?.toLowerCase() ?? "other"}.` : "Failed.";
    }
    case "back":
      return "Return reported, still with you.";
    default:
      return "An Admin moved this delivery to another worker.";
  }
}

const itemCount = (task: Task) => plural(task.products.reduce((sum, p) => sum + p.quantity, 0), "item");

export function DeliveriesPage() {
  const workspace = useDeliveryWorkspace();
  const { values, set, clear } = useListParams({ q: "", show: "all" });
  const wide = useWideTables();
  const [search, setSearch] = useState(values.q);
  const [searchOpen, setSearchOpen] = useState(Boolean(values.q));
  const [dialog, setDialog] = useState<{ kind: "start" | "return"; task: Task } | null>(null);
  const [saved, setSaved] = useState<SavedFilter[] | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);

  if (workspace.status === "loading") return <PageLoading title="My deliveries" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="My deliveries" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const user = ws.user.id;
  const savedFilters = saved ?? readSaved(user);
  const c = countsOf(ws, startOfToday());
  const tasks = sortTasks(ws.tasks, ws);
  const phase = (task: Task) => phaseOf(task, ws.capabilities.attempts);
  const query = search.trim().toLowerCase();
  const matches = (t: Task) => !query || [t.orderReference, t.qrCode, t.recipientName ?? "", ...t.products.map((p) => `${p.sku} ${p.name}`)].join(" ").toLowerCase().includes(query);
  const searched = tasks.filter(matches);
  const counts = Object.fromEntries(FILTERS.map((f) => [f.value, f.value === "all" ? searched.length : searched.filter((t) => phase(t) === f.value).length]));
  const shown = searched.filter((t) => values.show === "all" || phase(t) === values.show);
  const filtered = Boolean(query) || values.show !== "all";
  const blocked = anyPending() ? "Retry the last change first." : null;

  // The search reaches the address only as an order or package code, never as a name (MASTER 14).
  const changeSearch = (text: string) => {
    setSearch(text);
    set({ q: isCodeSearch(text) ? text.trim().toUpperCase() : "" });
  };
  const clearAll = () => {
    setSearch("");
    clear();
  };
  const persist = (next: SavedFilter[]) => {
    try {
      window.localStorage.setItem(savedKey(user), JSON.stringify(next));
      setSaved(next);
      setSaveNote(null);
    } catch {
      setSaveNote("Saved filters are not available on this device.");
    }
  };
  const saveFilter = () => {
    // Only order and package codes are kept, so a name never stays on the device.
    const code = isCodeSearch(search) ? search.trim().toUpperCase() : "";
    const filter = { q: code, show: values.show };
    persist([filter, ...savedFilters.filter((f) => f.q !== filter.q || f.show !== filter.show)].slice(0, 8));
    if (search.trim() && !code) setSaveNote("Saved without the search words: only order and package codes are kept on this device.");
  };
  const filterName = (f: SavedFilter) => [f.q, FILTERS.find((x) => x.value === f.show)?.label ?? "All"].filter(Boolean).join(", ");

  const columns: Column<Task>[] = [
    {
      key: "order",
      title: "Order",
      mobile: "title",
      className: "[overflow-wrap:anywhere]",
      cell: (t) => (
        <>
          <CellMain className="[overflow-wrap:anywhere]">
            <TextLink to={`/delivery/deliveries/${t.orderReference}`}>{t.orderReference}</TextLink>
            {phase(t) === "reassigned" && <Flag family="closed">Reassigned</Flag>}
          </CellMain>
          <CellSub>
            <span className="[overflow-wrap:anywhere]">{t.qrCode}</span>
            <span className="whitespace-nowrap">{itemCount(t)}</span>
          </CellSub>
        </>
      ),
    },
    { key: "state", title: "State", mobile: "aside", cell: (t) => <StatusBadge word={taskWord(t)} /> },
    {
      key: "to",
      title: "Delivering to",
      mobile: "wide",
      className: "w-[22%] [overflow-wrap:anywhere]",
      mobileHidden: (t) => phase(t) === "reassigned" || phase(t) === "back",
      cell: (t) => <DeliveringTo task={t} items={false} call={phase(t) === "road"} compact={!wide} />,
    },
    {
      key: "items",
      title: "Items",
      mobile: "hidden",
      className: "w-[18%] [overflow-wrap:anywhere]",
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
    { key: "now", title: "Now", mobile: "wide", className: "w-[16%]", cell: (t) => <span>{stepWords(t, ws)}</span> },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      mobileHidden: (t) => !t.canStart && !t.canDeliver && !t.canReturn,
      cell: (t) => {
        if (!t.canStart && !t.canDeliver && !t.canReturn) return <span className="text-ink-muted">-</span>;
        return (
          <div className="flex flex-wrap gap-2 max-sm:[&>*]:grow xl:flex-col xl:items-stretch [&>*]:whitespace-nowrap">
            {t.canDeliver && (
              <ButtonLink small to={`/delivery/deliveries/${t.orderReference}/outcome`} aria-label={`Record outcome of order ${t.orderReference}`}>
                Record outcome
              </ButtonLink>
            )}
            {t.canStart && (
              <Button small onClick={() => setDialog({ kind: "start", task: t })} blocked={Boolean(blocked)} aria-label={`Start delivery of order ${t.orderReference}`}>
                Start delivery
              </Button>
            )}
            {t.canReturn && (
              <Button small onClick={() => setDialog({ kind: "return", task: t })} blocked={Boolean(blocked)} aria-label={`Report return of order ${t.orderReference}`}>
                Report return
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const countLine =
    c.withYou === 0
      ? "No package is with you. All clear."
      : `${plural(c.withYou, "package")} with you: ${[c.onTheWay > 0 ? `${c.onTheWay} out for delivery` : null, c.toStart > 0 ? `${c.toStart} to start` : null, c.toReport > 0 ? `${c.toReport} failed` : null, c.toBringBack > 0 ? `${c.toBringBack} on the way back` : null, c.moved > 0 ? `${c.moved} moved by an Admin` : null].filter(Boolean).join(", ")}.`;
  const showSearch = wide || searchOpen;

  return (
    <>
      <PageHeader
        title="My deliveries"
        count={countLine}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={workspace.reload}>
            Refresh
          </Button>
        }
      />
      {!ws.capabilities.attempts && <InlineMessage kind="information">{ATTEMPTS_UNAVAILABLE}</InlineMessage>}
      <Slip labelledBy="deliveriesTitle">
        <h2 id="deliveriesTitle" className="sr-only">
          Packages with you
        </h2>
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 md:px-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            {showSearch && (
              <label className="relative block min-w-0 lg:w-[360px]">
                <span className="sr-only">Search deliveries</span>
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
                <input
                  id="deliveriesSearch"
                  type="search"
                  name="search"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Search order, package or recipient…"
                  value={search}
                  onChange={(e) => changeSearch(e.target.value)}
                  className={cn(inputClass, "pl-9")}
                />
              </label>
            )}
            <SegmentedFilter label="Show" options={FILTERS.map((f) => ({ value: f.value, label: f.label, count: counts[f.value] }))} value={values.show} onChange={(v) => set({ show: v, q: isCodeSearch(search) ? search.trim().toUpperCase() : "" })} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {!wide && (
              <Button small level="quiet" className="-mx-2" icon={<ChevronDown aria-hidden="true" className={cn("size-4 transition-transform duration-[140ms]", searchOpen && "rotate-180")} />} aria-expanded={searchOpen} onClick={() => setSearchOpen((open) => !open)}>
                {searchOpen ? "Hide search" : "Search"}
              </Button>
            )}
            {showSearch && (
              <Button small level="quiet" className="-mx-2" onClick={saveFilter}>
                Save this filter
              </Button>
            )}
            {filtered && (
              <Button small level="quiet" className="-mx-2" onClick={clearAll}>
                Clear filters
              </Button>
            )}
          </div>
          {showSearch && savedFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-small text-ink-muted">Saved on this device:</span>
              {savedFilters.map((f) => (
                <Button
                  key={`${f.q}-${f.show}`}
                  small
                  onClick={() => {
                    setSearch(f.q);
                    set({ q: f.q, show: f.show });
                  }}
                  aria-label={`Use the saved filter ${filterName(f)}`}
                >
                  {filterName(f)}
                </Button>
              ))}
              <Button small level="quiet" className="-mx-2" onClick={() => persist([])}>
                Clear saved
              </Button>
            </div>
          )}
          <div aria-live="polite">{saveNote && <p className="text-small text-ink-muted">{saveNote}</p>}</div>
        </div>
        {tasks.length === 0 ? (
          <AllClear title="All clear">No package is with you. Packages you collect on a pickup list appear here.</AllClear>
        ) : shown.length === 0 ? (
          <EmptyState icon={<Truck aria-hidden="true" className="size-7" />} title="No deliveries match these filters." action={<Button onClick={clearAll}>Clear filters</Button>} />
        ) : (
          <DataTable columns={columns} rows={shown} rowKey={(t) => t.id} label="My deliveries" cardsUntil="xl" />
        )}
      </Slip>
      {dialog?.kind === "start" && <StartDeliveryDialog task={dialog.task} onClose={() => setDialog(null)} />}
      {dialog?.kind === "return" && <ReportReturnDialog task={dialog.task} onClose={() => setDialog(null)} />}
    </>
  );
}
