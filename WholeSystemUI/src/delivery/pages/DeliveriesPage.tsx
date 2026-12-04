// My deliveries (work page, MASTER 11.1 and 19.4): every package to deliver and the step it needs, those on the way first.
// A package that goes back to the warehouse is on Returns. The phase filter lives in the address; the search stays in the page and goes into the address only when
// it is an order or package code, so a recipient's name never does (MASTER 14). A filter can be saved on this device
// (only codes are saved). On a phone each card shows the stop, its next step and the item count; search and saved
// filters sit behind "Search" (after Step C).

import { useState } from "react";
import { ChevronDown, RefreshCw, Search, Truck } from "lucide-react";
import { AllClear, Button, ButtonLink, EmptyState, Flag, InlineMessage, PageHeader, Slip, StatusBadge, TextLink } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { SegmentedFilter } from "../../shared/components/SegmentedFilter";
import { inputClass } from "../../shared/components/form";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useListParams } from "../../shared/lib/useListParams";
import { useWideTables, useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { startOfToday } from "../../shared/lib/clock";
import { formatClock, plural } from "../../shared/lib/format";
import { cn } from "../../shared/lib/cn";
import type { Task, Workspace } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { DeliveringTo } from "../components/DeliveringTo";
import { HandBackDialog, StartDeliveryDialog } from "../components/Dialogs";
import { LostAnswer } from "../components/LostAnswer";
import { OrderChanged, type Over } from "../components/OrderChanged";
import { PackageLink } from "../components/PackageLink";
import { ATTEMPTS_UNAVAILABLE, countsOf, FAILURE_WORDS, isCodeSearch, phaseOf, sortTasks, type Phase } from "../lib/words";
import { useWaitingChange } from "../lib/usePendingChange";

const FILTERS: Array<{ value: "all" | Phase; label: string }> = [
  { value: "all", label: "All" },
  { value: "road", label: "Out for delivery" },
  { value: "start", label: "To start" },
  { value: "failed", label: "Failed" },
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
  switch (phaseOf(task)) {
    case "road":
      return attempt ? `On the way since ${formatClock(attempt.startedAt)}.` : "On the way.";
    case "start":
      return "Ready to start.";
    case "failed": {
      const failed = ws.attempts.find((a) => a.orderReference === task.orderReference && a.outcome === "FAILED");
      return failed?.reason ? `Failed: ${FAILURE_WORDS[failed.reason]?.toLowerCase() ?? "other"}.` : "Failed.";
    }
    default:
      return "An Admin moved this delivery to another worker.";
  }
}

const itemCount = (task: Task) => plural(task.products.reduce((sum, p) => sum + p.quantity, 0), "item");

export function DeliveriesPage() {
  const workspace = useDeliveryWorkspace();
  const { values, set, clear } = useListParams({ q: "", show: "all" });
  const wide = useWideTables();
  const isTable = useWideWorkTables();
  const [search, setSearch] = useState(values.q);
  const [searchOpen, setSearchOpen] = useState(Boolean(values.q));
  const [dialog, setDialog] = useState<{ kind: "start" | "back"; task: Task } | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const blocked = Boolean(useWaitingChange().pending);
  const [saved, setSaved] = useState<SavedFilter[] | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);

  if (workspace.status === "loading") return <PageLoading title="My deliveries" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="My deliveries" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const user = ws.user.id;
  const savedFilters = saved ?? readSaved(user);
  const c = countsOf(ws, startOfToday());
  const tasks = sortTasks(ws);
  const query = search.trim().toLowerCase();
  const matches = (t: Task) => !query || [t.id, t.orderReference, t.qrCode, t.recipientName ?? "", ...t.products.map((p) => `${p.sku} ${p.name}`)].join(" ").toLowerCase().includes(query);
  const searched = tasks.filter(matches);
  const counts = Object.fromEntries(FILTERS.map((f) => [f.value, f.value === "all" ? searched.length : searched.filter((t) => phaseOf(t) === f.value).length]));
  const shown = searched.filter((t) => values.show === "all" || phaseOf(t) === values.show);
  const filtered = Boolean(query) || values.show !== "all";
  // A failed delivery is rare, and its filter would take a line of its own on a phone.
  const filters = FILTERS.filter((f) => f.value !== "failed" || f.value === values.show || tasks.some((t) => phaseOf(t) === "failed"));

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
      key: "package",
      title: "Package ID",
      mobile: "title",
      cell: (t) => (
        <PackageLink id={t.id} orderReference={t.orderReference} isTable={isTable} note={!isTable && itemCount(t)} flag={phaseOf(t) === "moved" && <Flag family="closed">Reassigned</Flag>} />
      ),
    },
    { key: "state", title: "State", mobile: "aside", cell: (t) => <StatusBadge word={t.status} /> },
    {
      key: "to",
      title: "Delivering to",
      mobile: "wide",
      className: "w-[22%] [overflow-wrap:anywhere]",
      mobileHidden: (t) => phaseOf(t) === "moved",
      cell: (t) => <DeliveringTo task={t} items={false} call={phaseOf(t) === "road"} compact={!wide} />,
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
              <ButtonLink small to={`/delivery/deliveries/${t.orderReference}/outcome`} aria-label={`Record outcome of package ${t.id}`}>
                Record outcome
              </ButtonLink>
            )}
            {t.canStart && (
              <Button small onClick={() => setDialog({ kind: "start", task: t })} blocked={blocked} aria-label={`Start delivery of package ${t.id}`}>
                Start delivery
              </Button>
            )}
            {t.canReturn && (
              <Button small onClick={() => setDialog({ kind: "back", task: t })} blocked={blocked} aria-label={`Hand back package ${t.id} to the warehouse`}>
                Hand back
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const failed = tasks.filter((t) => phaseOf(t) === "failed").length;
  const countLine =
    c.withYou === 0
      ? "No package is with you. All clear."
      : `${plural(c.withYou, "package")} with you: ${[c.onTheWay > 0 ? `${c.onTheWay} out for delivery` : null, c.toStart > 0 ? `${c.toStart} to start` : null, failed > 0 ? `${failed} failed` : null, c.moved > 0 ? `${c.moved} moved by an Admin` : null, c.returns > 0 ? `${c.returns} on the way back` : null].filter(Boolean).join(", ")}.`;
  const showSearch = wide || searchOpen;
  const Window = dialog?.kind === "start" ? StartDeliveryDialog : HandBackDialog;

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
      {over && <OrderChanged over={over} workspace={ws} />}
      <LostAnswer className="mb-5 lg:mb-6" />
      {!ws.capabilities.attempts && <InlineMessage kind="information">{ATTEMPTS_UNAVAILABLE}</InlineMessage>}
      <Slip labelledBy="deliveriesTitle">
        <h2 id="deliveriesTitle" className="sr-only">
          Packages with you
        </h2>
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 md:px-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            {showSearch && (
              <label className="relative block min-w-0 lg:w-[340px]">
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
            <SegmentedFilter label="Show" options={filters.map((f) => ({ value: f.value, label: f.label, count: counts[f.value] }))} value={values.show} onChange={(v) => set({ show: v, q: isCodeSearch(search) ? search.trim().toUpperCase() : "" })} />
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
        </div>
        <div aria-live="polite">{saveNote && <p className="border-b border-line px-4 py-2.5 text-small text-ink-muted md:px-5">{saveNote}</p>}</div>
        {tasks.length === 0 ? (
          <AllClear title="All clear">No package waits for its delivery. Packages that you collect appear here.</AllClear>
        ) : shown.length === 0 ? (
          <EmptyState icon={<Truck aria-hidden="true" className="size-7" />} title="No deliveries match these filters." action={<Button onClick={clearAll}>Clear filters</Button>} />
        ) : (
          <DataTable columns={columns} rows={shown} rowKey={(t) => t.id} label="My deliveries" cardsUntil="xl" />
        )}
        {c.returns > 0 && (
          <p className="border-t border-line px-4 py-3.5 md:px-5">
            {plural(c.returns, "more package")} {c.returns === 1 ? "goes" : "go"} back to the warehouse. <TextLink to="/delivery/returns">Open returns</TextLink>
          </p>
        )}
      </Slip>
      {dialog && <Window task={dialog.task} onClose={() => setDialog(null)} onOver={(message) => setOver({ reference: dialog.task.orderReference, message })} />}
    </>
  );
}
