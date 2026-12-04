// Stock (list page, MASTER 11.2 and 19.3; CHANGE_PLAN.md 4.1): every product with its available, physical and reserved stock. The SKU opens
// the product with its stock history; the row's menu records a restock, a count or broken items.

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { ActionsMenu } from "../../shared/components/ActionsMenu";
import { useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { SegmentedFilter } from "../../shared/components/SegmentedFilter";
import { afterClose } from "../../shared/components/ConfirmDialog";
import { useToast } from "../../shared/components/Toast";
import { inputClass } from "../../shared/components/form";
import { Button, CellSub, EmptyState, Note, PageHeader, Slip, SlipStrip, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { cn } from "../../shared/lib/cn";
import { plural } from "../../shared/lib/format";
import { readStock } from "../api/warehouse";
import type { StockRow } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { StockDialog, type StockChangeKind } from "../components/StockDialog";
import { StockFlags, isLow } from "../components/StockFlags";
import { MOVE_WORDS } from "../lib/words";

const PAGE = 20;
const isShort = (p: StockRow) => p.shortfall > 0;

export function StockPage() {
  const loaded = useLoad(readStock, []);
  const toast = useToast();
  const wide = useWideWorkTables();
  const { values, set, clear } = useListParams({ q: "", show: "all", page: "1" });
  const [open, setOpen] = useState<{ kind: StockChangeKind; product: StockRow } | null>(null);

  const all = useMemo(() => loaded.data?.productRowList ?? [], [loaded.data]);
  const query = values.q.trim().toLowerCase();
  const searched = useMemo(() => all.filter((p) => !query || p.sku.toLowerCase().includes(query) || p.name.toLowerCase().includes(query)), [all, query]);
  const filtered = values.show === "low" ? searched.filter(isLow) : values.show === "shortfall" ? searched.filter(isShort) : searched;

  if (loaded.status === "loading") return <PageLoading title="Stock" />;
  if (loaded.status === "error") return <LoadFailed title="Stock" message={loaded.message} onRetry={loaded.reload} />;

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(values.page) || 1));
  const shown = filtered.slice((page - 1) * PAGE, page * PAGE);
  const filtering = Boolean(query) || values.show !== "all";

  const columns: Column<StockRow>[] = [
    {
      key: "product",
      title: "Product",
      mobile: "title",
      cell: (p) => (
        <>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <TextLink to={`/warehouse/stock/${encodeURIComponent(p.sku)}`}>{p.sku}</TextLink>
            <StockFlags product={p} />
            {p.listingStatus === "INACTIVE" && <StatusBadge word="INACTIVE" />}
          </span>
          <CellSub className="font-normal">
            <span className="text-ink">{p.name}</span>
          </CellSub>
          {p.lastMove && (
            <CellSub className="font-normal">
              <span>
                {MOVE_WORDS[p.lastMove.kind]}, <TimeText time={p.lastMove.time} />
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
            { label: "Record broken items", onSelect: () => setOpen({ kind: "broken", product: p }) },
          ]}
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Stock" count={filtering ? `${plural(filtered.length, "product")} of ${all.length}` : `${plural(all.length, "product")}, ${all.filter(isLow).length} with low stock, ${all.filter(isShort).length} with a shortfall.`} />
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
                { value: "all", label: "All", count: searched.length },
                { value: "low", label: "Low stock", count: searched.filter(isLow).length },
                { value: "shortfall", label: "Shortfall", count: searched.filter(isShort).length },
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
          <Note>Available is physical minus reserved. Packed packages count as physical stock until a Delivery Worker collects them.</Note>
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

      {open && (
        <StockDialog
          {...open}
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
