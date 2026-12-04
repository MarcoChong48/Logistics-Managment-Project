// Product stock (detail page, MASTER 11.3 and 19.3; CHANGE_PLAN.md 4.1): the stock of one product as a sum, the three changes the
// Warehouse records, and the last 20 stock movements.

import { useState } from "react";
import { useParams } from "react-router";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { afterClose } from "../../shared/components/ConfirmDialog";
import { useToast } from "../../shared/components/Toast";
import { BackLink, Button, CellSub, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TimeText } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { ok } from "../../shared/lib/result";
import { readStock, readStockHistory } from "../api/warehouse";
import type { StockHistory, StockMove } from "../api/types";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { StockDialog, type StockChangeKind } from "../components/StockDialog";
import { StockFlags } from "../components/StockFlags";
import { StockSum } from "../components/StockSum";
import { BROKEN_WORDS, MOVE_WORDS, unitsWord } from "../lib/words";

const back = <BackLink to="/warehouse/stock">Back to stock</BackLink>;
const ACTIONS: Array<[StockChangeKind, string]> = [["restock", "Record restock"], ["count", "Record count"], ["broken", "Record broken items"]];

function stockAfter(m: StockMove) {
  if (m.physicalBefore === null || m.physicalAfter === null) return <span className="text-ink-muted">Not recorded</span>;
  if (m.physicalBefore === m.physicalAfter) return "No change";
  return (
    <span className="whitespace-nowrap tabular">
      {m.physicalBefore} to <span className="font-bold">{m.physicalAfter}</span>
    </span>
  );
}

const COLUMNS: Column<StockMove>[] = [
  {
    key: "what",
    title: "What happened",
    mobile: "title",
    cell: (m) => (
      <>
        {MOVE_WORDS[m.kind]}, {unitsWord(m.units)}
        <CellSub className="font-normal">
          <TimeText time={m.time} />
          <span>by {m.username ?? "-"}</span>
        </CellSub>
      </>
    ),
  },
  { key: "stock", title: "Physical stock", mobile: "aside", cell: stockAfter },
  {
    key: "why",
    title: "Why",
    mobile: "wide",
    cell: (m) => {
      const why = [m.reason && BROKEN_WORDS[m.reason], m.note && `“${m.note}”`, m.orderReference && `Order ${m.orderReference}`].filter(Boolean).join(", ");
      return why || <span className="text-ink-muted">No note</span>;
    },
  },
];

export function ProductStockPage() {
  const { sku = "" } = useParams();
  const toast = useToast();
  const stock = useLoad(readStock, []);
  const product = stock.data?.productRowList.find((p) => p.sku === sku);
  const history = useLoad(() => (product ? readStockHistory(product.productID) : Promise.resolve(ok<StockHistory>("", { movementRowList: [] }))), [product?.productID]);
  const [open, setOpen] = useState<StockChangeKind | null>(null);

  if (stock.status === "loading") return <PageLoading title={sku} back={back} />;
  if (stock.status === "error") return <LoadFailed title={sku} back={back} message={stock.message} onRetry={stock.reload} />;
  if (!product) return <Refused title="Product stock" back={back} message="This product could not be found." sentence="Check the SKU, or find the product in the list." action={{ to: "/warehouse/stock", label: "Open stock" }} />;
  const moves = history.data?.movementRowList ?? [];

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <span>{product.sku}</span>
            <StockFlags product={product} />
            {product.listingStatus === "INACTIVE" && <StatusBadge word="INACTIVE" />}
          </>
        }
        count={product.name}
        actions={ACTIONS.map(([kind, label]) => (
          <Button key={kind} onClick={() => setOpen(kind)}>
            {label}
          </Button>
        ))}
      />
      <div className="grid gap-5 lg:gap-6">
        <Slip labelledBy="stockNowTitle">
          <SlipHeader title="Stock now" titleID="stockNowTitle" />
          <SlipBody>
            <StockSum physical={product.physicalStock} reserved={product.reservedStock} />
            <p className="mt-4 text-small text-ink-muted">
              Reserved units are held for paid orders. Low-stock level: <span className="tabular">{product.lowStockThreshold}</span>.
            </p>
          </SlipBody>
        </Slip>
        <Slip labelledBy="stockHistoryTitle">
          <SlipHeader title="Stock history" titleID="stockHistoryTitle" count={moves.length} />
          {history.status === "error" ? (
            <div className="flex flex-col items-start gap-3 px-4 py-4 md:px-5">
              <p>{history.message || "The stock history could not be loaded."}</p>
              <Button small onClick={history.reload}>
                Load again
              </Button>
            </div>
          ) : (
            <DataTable columns={COLUMNS} rows={moves} rowKey={(m) => m.movementID} label="Stock history" empty={<p className="px-4 py-4 text-small text-ink-muted md:px-5">{history.status === "loading" ? "Loading the stock history…" : "Nothing has changed this stock yet."}</p>} />
          )}
        </Slip>
      </div>
      {open && (
        <StockDialog
          kind={open}
          product={product}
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
