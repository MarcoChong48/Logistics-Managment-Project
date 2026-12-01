// Stock (list page with two form windows, MASTER 11.2 and 19.3; PROJECT_DETAILS 6 and 8.8): every product with
// its physical, reserved and available stock, the low-stock and shortfall flags, and the two changes the
// warehouse records: a restock (units received) and a count (the units on the shelves, which replaces the
// physical stock). GAP: no live endpoint yet (migration Part 4.8).

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { ActionsMenu } from "../../shared/components/ActionsMenu";
import { useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { SegmentedFilter } from "../../shared/components/SegmentedFilter";
import { Dialog } from "../../shared/components/Dialog";
import { afterClose } from "../../shared/components/ConfirmDialog";
import { useToast } from "../../shared/components/Toast";
import { ReasonField, TextAreaField, TextField, inputClass, reasonReady } from "../../shared/components/form";
import { Button, CellSub, EmptyState, Flag, InlineMessage, MessagePlace, Note, PageHeader, Slip, SlipStrip, StatusBadge, TimeText } from "../../shared/components/ui";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { cn } from "../../shared/lib/cn";
import { plural } from "../../shared/lib/format";
import { connected, NOT_CONNECTED, readStock, recordCount, recordRestock } from "../api/warehouse";
import type { StockRow } from "../api/types";
import { newRequestId } from "../lib/words";
import { LoadFailed, PageLoading } from "../components/PageStates";

const PAGE = 20;
const isLow = (p: StockRow) => p.listingStatus === "ACTIVE" && p.availableStock < p.lowStockThreshold;
const hasShortfall = (p: StockRow) => p.reservedStock > p.physicalStock;
const MOVE_WORDS: Record<string, string> = { RESTOCK: "Restock", COUNT: "Count", RETURN: "Return" };

function RestockDialog({ product, onClose, onDone }: { product: StockRow; onClose: () => void; onDone: (message: string) => void }) {
  const [units, setUnits] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [requestId] = useState(newRequestId);
  const value = Number(units);
  const valid = units !== "" && Number.isInteger(value) && value >= 1 && value <= 9999;
  const submit = async () => {
    setBusy(true);
    setError(null);
    const result = await recordRestock(product.productID, value, note, requestId);
    setBusy(false);
    if (!result.ok) return setError({ field: result.field, message: result.message });
    onDone(result.message);
  };
  return (
    <Dialog
      title={`Record restock for ${product.sku}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button level="main" busy={busy} busyText="Recording…" blocked={!valid} aria-describedby={!valid ? "restockRequirement" : undefined} onClick={submit}>
            Record restock
          </Button>
        </>
      }
    >
      <p>
        {product.name}. Physical stock now <span className="font-semibold tabular">{product.physicalStock}</span>.
      </p>
      <TextField label="Units received" inputMode="numeric" value={units} onChange={(v) => setUnits(v.replace(/[^\d]/g, "").slice(0, 4))} help="From 1 to 9,999. They add to the physical stock." error={error?.field === "units" ? error.message : null} className="max-w-[160px] text-right tabular" />
      <TextAreaField label="Note" optional value={note} onChange={setNote} help="At most 300 characters. For example: delivery note 4471." error={error?.field === "note" ? error.message : null} />
      {valid && (
        <p className="text-small tabular text-ink-muted">
          Physical stock becomes {product.physicalStock + value}; available stock becomes {Math.max(0, product.physicalStock + value - product.reservedStock)}.
        </p>
      )}
      {!valid && (
        <p id="restockRequirement" className="text-small text-ink-muted">
          Type the units received to continue.
        </p>
      )}
      <MessagePlace message={error && !error.field ? { kind: "error", text: error.message } : null} />
    </Dialog>
  );
}

function CountDialog({ product, onClose, onDone }: { product: StockRow; onClose: () => void; onDone: (message: string) => void }) {
  const [counted, setCounted] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [requestId] = useState(newRequestId);
  const value = Number(counted);
  const valid = counted !== "" && Number.isInteger(value) && value >= 0 && value <= 99999;
  const ready = valid && reasonReady(reason);
  const below = valid && value < product.reservedStock;
  const submit = async () => {
    setBusy(true);
    setError(null);
    const result = await recordCount(product.productID, value, reason, requestId);
    setBusy(false);
    if (!result.ok) return setError({ field: result.field, message: result.message });
    onDone(result.message);
  };
  return (
    <Dialog
      title={`Record count for ${product.sku}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button level="main" busy={busy} busyText="Recording…" blocked={!ready} aria-describedby={!ready ? "countRequirement" : undefined} onClick={submit}>
            Record count
          </Button>
        </>
      }
    >
      <p>
        {product.name}. Recorded physical stock <span className="font-semibold tabular">{product.physicalStock}</span>, of which <span className="font-semibold tabular">{product.reservedStock}</span> reserved for orders.
      </p>
      <TextField label="Counted units" inputMode="numeric" value={counted} onChange={(v) => setCounted(v.replace(/[^\d]/g, "").slice(0, 5))} help="Every unit inside the warehouse, packed ones included. A count of 0 can be recorded." error={error?.field === "counted" ? error.message : null} className="max-w-[160px] text-right tabular" />
      <ReasonField value={reason} onChange={setReason} error={error?.field === "reason" ? error.message : null} help="At least 5 characters. Counts are logged. For example: weekly count of aisle 4." />
      {valid && !below && (
        <p className="text-small tabular text-ink-muted">
          Physical stock becomes {value} ({value - product.physicalStock >= 0 ? "+" : ""}
          {value - product.physicalStock}); available stock becomes {Math.max(0, value - product.reservedStock)}.
        </p>
      )}
      {below && (
        <InlineMessage kind="error">
          {plural(product.reservedStock - value, "unit")} fewer than are reserved for orders. The product will show a shortfall; report the missing units as a shortage on the orders that need them.
        </InlineMessage>
      )}
      {!ready && (
        <p id="countRequirement" className="text-small text-ink-muted">
          {!valid ? "Type the counted units to continue." : "Type a reason of at least 5 characters to continue."}
        </p>
      )}
      <MessagePlace message={error && !error.field ? { kind: "error", text: error.message } : null} />
    </Dialog>
  );
}

export function StockPage() {
  const loaded = useLoad(readStock, []);
  const toast = useToast();
  const wide = useWideWorkTables();
  const { values, set, clear } = useListParams({ q: "", show: "all", page: "1" });
  const [open, setOpen] = useState<{ kind: "restock" | "count"; product: StockRow } | null>(null);

  const all = useMemo(() => loaded.data ?? [], [loaded.data]);
  const query = values.q.trim().toLowerCase();
  const searched = useMemo(() => all.filter((p) => !query || p.sku.toLowerCase().includes(query) || p.name.toLowerCase().includes(query)), [all, query]);
  const counts = { all: searched.length, low: searched.filter(isLow).length, shortfall: searched.filter(hasShortfall).length };
  const filtered = values.show === "low" ? searched.filter(isLow) : values.show === "shortfall" ? searched.filter(hasShortfall) : searched;

  if (!connected.stock) return <PageHeader title="Stock" count={NOT_CONNECTED} />;
  if (loaded.status === "loading") return <PageLoading title="Stock" />;
  if (loaded.status === "error") return <LoadFailed title="Stock" message={loaded.message} onRetry={loaded.reload} />;

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(values.page) || 1));
  const shown = filtered.slice((page - 1) * PAGE, page * PAGE);
  const filtering = Boolean(query) || values.show !== "all";
  const lowTotal = all.filter(isLow).length;

  const columns: Column<StockRow>[] = [
    {
      key: "product",
      title: "Product",
      mobile: "title",
      cell: (p) => (
        <>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold">{p.sku}</span>
            {isLow(p) && <Flag family="waiting">Low stock</Flag>}
            {hasShortfall(p) && <Flag family="problem">Shortfall {p.reservedStock - p.physicalStock}</Flag>}
            {p.listingStatus === "INACTIVE" && <StatusBadge word="INACTIVE" />}
          </span>
          <CellSub className="font-normal">
            <span className="text-ink">{p.name}</span>
          </CellSub>
          {p.lastMove && (
            <CellSub className="font-normal">
              <span>
                {MOVE_WORDS[p.lastMove.kind]} {p.lastMove.change >= 0 ? "+" : ""}
                {p.lastMove.change}, <TimeText time={p.lastMove.time} />, {p.lastMove.by}
              </span>
            </CellSub>
          )}
        </>
      ),
    },
    {
      key: "available",
      title: "Available",
      numeric: true,
      mobile: "aside",
      cell: (p) =>
        wide ? (
          <span className="font-bold">{p.availableStock}</span>
        ) : (
          <span className="block text-right">
            <span className="block text-[28px] font-bold leading-8 tabular">{p.availableStock}</span>
            <span className="block text-small font-normal text-ink-muted">available</span>
          </span>
        ),
    },
    { key: "physical", title: "Physical", numeric: true, cell: (p) => p.physicalStock },
    { key: "reserved", title: "Reserved", numeric: true, cell: (p) => p.reservedStock },
    { key: "low", title: "Low-stock level", numeric: true, cell: (p) => p.lowStockThreshold },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (p) => (
        <ActionsMenu
          label={`Actions for ${p.sku}`}
          lines={[
            { label: "Record restock", onSelect: () => setOpen({ kind: "restock", product: p }) },
            { label: "Record count", onSelect: () => setOpen({ kind: "count", product: p }) },
          ]}
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Stock" count={filtering ? `${plural(filtered.length, "product")} of ${all.length}` : `${plural(all.length, "product")}, ${lowTotal} with low stock.`} />
      <Slip labelledBy="stockTitle">
        <h2 id="stockTitle" className="sr-only">
          Products and their stock
        </h2>
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4 md:px-5 lg:flex-row lg:items-end">
          <div className="flex min-w-0 flex-col gap-1 lg:w-[320px]">
            <label htmlFor="stockSearch" className="text-label font-semibold">
              Product
            </label>
            <span className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
              <input id="stockSearch" name="product" type="search" autoComplete="off" spellCheck={false} placeholder="Search SKU or name…" value={values.q} onChange={(e) => set({ q: e.target.value })} className={cn(inputClass, "pl-9")} />
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:pb-0.5">
            <SegmentedFilter
              label="Show products"
              value={values.show}
              onChange={(v) => set({ show: v })}
              options={[
                { value: "all", label: "All", count: counts.all },
                { value: "low", label: "Low stock", count: counts.low },
                { value: "shortfall", label: "Shortfall", count: counts.shortfall },
              ]}
            />
            {filtering && (
              <Button small level="quiet" onClick={clear}>
                Clear
              </Button>
            )}
          </div>
        </div>
        <SlipStrip>
          <Note>Available is physical minus reserved, never below 0. Packing changes no stock; a collected package lowers physical and reserved together. Prices and listings are changed by an Admin.</Note>
        </SlipStrip>
        <DataTable
          columns={columns}
          rows={shown}
          rowKey={(p) => p.productID}
          label="Products and their stock"
          cardsUntil="xl"
          empty={
            <EmptyState
              title="No products match these filters."
              action={
                <Button level="quiet" onClick={clear}>
                  Clear filters
                </Button>
              }
            />
          }
        />
        {pages > 1 && <Pager page={page} pageCount={pages} onPage={(p) => set({ page: String(p) })} label="Pages of products" />}
      </Slip>

      {open?.kind === "restock" && (
        <RestockDialog
          product={open.product}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null);
            afterClose(() => toast.show("success", message));
          }}
        />
      )}
      {open?.kind === "count" && (
        <CountDialog
          product={open.product}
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
