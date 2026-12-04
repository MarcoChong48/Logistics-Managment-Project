// Place an order (form page, MASTER 11.4 and DESIGN_PLAN_CLIENT 4.5). Keeps every function of the current
// create-order page: search and refresh the products, quantities checked against the available stock, the
// delivery details filled in from the saved ones, the summary, one Idempotency-Key per intended order, the
// retry of a submission whose answer was lost, "Start a different order", and the question before leaving.

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { RefreshCw, Search, X } from "lucide-react";
import { Button, ButtonLink, CellSub, EmptyState, InlineMessage, Note, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TimeText } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Pager } from "../../shared/components/Pager";
import { Dialog } from "../../shared/components/Dialog";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { QuantityField } from "../../shared/components/QuantityField";
import { Summary } from "../../shared/components/Summary";
import { ProblemList, type Problem } from "../../shared/components/ProblemList";
import { ResultCard } from "../../shared/components/ResultCard";
import { inputClass } from "../../shared/components/form";
import { useLoad } from "../../shared/lib/useLoad";
import { useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { now } from "../../shared/lib/clock";
import { formatMoney, plural } from "../../shared/lib/format";
import { cn } from "../../shared/lib/cn";
import { createClientOrder, readClientAccount, readClientProducts } from "../api/client";
import { deliveryFieldProblem, FIELD_LABEL, MAX_ORDER_TOTAL, newIdempotencyKey, quantityOf, type DeliveryField } from "../api/rules";
import type { ClientProduct, CreatedOrder, CreateOrderPayload } from "../api/types";
import { orderLink, payLink } from "../lib/orderGroups";
import { timeLeft } from "../lib/orderView";
import { DeliveryDetailsFields, type DeliveryErrors, type DeliveryValues } from "../components/DeliveryDetailsFields";
import { TotalBar } from "../components/TotalBar";

const PAGE_SIZE = 20;
const EMPTY_DELIVERY: DeliveryValues = { recipientName: "", contactPhone: "", deliveryAddress: "" };
const FIELDS: DeliveryField[] = ["recipientName", "contactPhone", "deliveryAddress"];
const FIELD_ID: Record<DeliveryField, string> = { recipientName: "orderRecipientName", contactPhone: "orderContactPhone", deliveryAddress: "orderDeliveryAddress" };

interface Pending {
  key: string;
  payload: CreateOrderPayload;
  conflict: boolean;
}

const quantityID = (productId: string) => `quantity-${productId}`;

export function PlaceOrderPage() {
  const navigate = useNavigate();
  // The product list sits beside the summary from 1024 px, so it is a real table only from 1280 px.
  const wide = useWideWorkTables();
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [page, setPage] = useState(1);
  const products = useLoad(() => readClientProducts(applied), [applied], { live: false });
  const account = useLoad(readClientAccount, []);
  const known = useRef(new Map<string, ClientProduct>());
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [delivery, setDelivery] = useState<DeliveryValues>(EMPTY_DELIVERY);
  const [deliveryErrors, setDeliveryErrors] = useState<DeliveryErrors>({});
  const [filledFromSaved, setFilledFromSaved] = useState(false);
  const touched = useRef(false);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [message, setMessage] = useState<{ kind: "error" | "information"; text: string } | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<CreatedOrder | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const resultRef = useRef<HTMLElement>(null);
  const searchTimer = useRef<number | undefined>(undefined);
  const restartRef = useRef<HTMLButtonElement>(null);

  // Remember every product seen, so a chosen product stays in the summary while the list is filtered.
  for (const product of products.data ?? []) known.current.set(product.productId, product);
  const rows = products.data ?? [];
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shown = rows.slice((Math.min(page, pageCount) - 1) * PAGE_SIZE, Math.min(page, pageCount) * PAGE_SIZE);

  // Fill in the saved delivery details once, unless the client has typed already.
  useEffect(() => {
    if (account.status !== "ready" || touched.current || filledFromSaved) return;
    const saved = account.data!.deliveryDefaults;
    setDelivery({ recipientName: saved.recipientName ?? "", contactPhone: saved.contactPhone ?? "", deliveryAddress: saved.deliveryAddress ?? "" });
    setFilledFromSaved(true);
  }, [account.status, account.data, filledFromSaved]);

  // A submission whose answer is unknown must not be lost by leaving the page (the current page does the same),
  // and neither must an order the client has started to fill in.
  const draft = !created && Object.values(quantities).some((q) => q !== "" && q !== "0");
  const guarding = pending !== null || draft;
  useEffect(() => {
    if (!guarding) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = (event.target as HTMLElement).closest("a");
      const href = link?.getAttribute("href");
      if (!link || !href || !href.startsWith("#/") || link.closest("dialog.lms-dialog")) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaveTo(href.slice(1));
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [guarding]);

  const chosen = useMemo(
    () =>
      Object.entries(quantities)
        .map(([productId, text]) => ({ product: known.current.get(productId), productId, text, quantity: quantityOf(text) }))
        .filter((line) => line.text !== "" && line.text !== "0" && line.product),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quantities, products.data],
  );
  // Only quantities that pass their row's check count in the summary and the total.
  const counted = chosen.filter((line) => line.quantity !== null && line.quantity <= (line.product?.availableStock ?? 0));
  const total = Math.round(counted.reduce((sum, line) => sum + (line.quantity ?? 0) * (line.product?.currentPriceHkd ?? 0), 0) * 100) / 100;
  const itemCount = counted.reduce((sum, line) => sum + (line.quantity ?? 0), 0);
  const uncounted = chosen.length - counted.length;
  const locked = pending !== null || submitting;

  const rowError = (productId: string): string | null => {
    const text = quantities[productId] ?? "";
    if (text === "" || text === "0") return null;
    const product = known.current.get(productId);
    const quantity = quantityOf(text);
    if (!quantity) return "Type a whole number from 1.";
    if (product && quantity > product.availableStock) return `Only ${product.availableStock} available. Type ${product.availableStock} or less.`;
    return null;
  };

  const setQuantity = (productId: string, value: string) => {
    setQuantities((q) => ({ ...q, [productId]: value.replace(/^0+(?=\d)/, "") }));
    setProblems([]);
  };

  const reloadProducts = () => {
    setNeedsRefresh(false);
    setMessage(null);
    products.reload();
  };

  const runSearch = (text: string) => {
    window.clearTimeout(searchTimer.current);
    setApplied(text.trim());
    setPage(1);
  };

  const sendOrder = useCallback(
    async (job: Pending) => {
      setSubmitting(true);
      setMessage({ kind: "information", text: "Placing your order… If you leave this page now, you cannot retry it here." });
      const answer = await createClientOrder(job.payload, job.key);
      setSubmitting(false);
      if (answer.ok && answer.data) {
        setPending(null);
        setMessage(null);
        setCreated(answer.data);
        window.setTimeout(() => resultRef.current?.focus(), 30);
        return;
      }
      const code = answer.code;
      if (code === "CLIENT_ORDER_IDEMPOTENCY_KEY_CONFLICT") {
        setPending({ ...job, conflict: true });
        setMessage({ kind: "error", text: "This submission was matched to different order details. Check My orders before you place the same order again." });
      } else if (code === "CLIENT_ORDER_PRODUCT_NOT_FOUND" || code === "CLIENT_ORDER_PRODUCT_INACTIVE" || code === "CLIENT_ORDER_STOCK_UNAVAILABLE") {
        setPending(null);
        setNeedsRefresh(true);
        setMessage({ kind: "error", text: "What is available changed while you were choosing. Refresh the product list and check your quantities, then place the order again." });
      } else if (answer.status === 400) {
        setPending(null);
        if (answer.field && FIELDS.includes(answer.field as DeliveryField)) {
          const field = answer.field as DeliveryField;
          setDeliveryErrors((e) => ({ ...e, [field]: answer.message.replace(`${FIELD_LABEL[field]}: `, "") }));
          setProblems([{ fieldID: FIELD_ID[field], text: answer.message }]);
          document.getElementById(FIELD_ID[field])?.focus();
          setMessage(null);
        } else setMessage({ kind: "error", text: answer.message });
      } else if (code === "CLIENT_ORDER_TOTAL_TOO_LARGE") {
        setPending(null);
        setMessage({ kind: "error", text: answer.message });
      } else if (code === "SHARED_SECURITY_TOKEN_INVALID") {
        setMessage({ kind: "error", text: "The page’s security token was refused. Reload your session, then retry the same order." });
      } else if (answer.status === 401) {
        navigate("/login?notice=SESSION_ENDED", { replace: true });
      } else {
        setMessage({
          kind: "error",
          text:
            answer.status === 0
              ? "The answer did not arrive. The order may already be placed. Retry the same order: it is sent with the same details and the same key, so it is never placed twice."
              : "The result could not be confirmed. Retry the same order with the same details.",
        });
      }
    },
    [navigate],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (locked || created) return;
    if (needsRefresh) {
      setMessage({ kind: "error", text: "Refresh the product list first: what is available changed." });
      return;
    }
    const found: Problem[] = [];
    const items: CreateOrderPayload["items"] = [];
    for (const line of chosen) {
      const error = rowError(line.productId);
      if (error) found.push({ fieldID: quantityID(line.productId), text: `Quantity of ${line.product!.name}: ${error}` });
      else if (line.quantity) items.push({ productId: line.productId, quantity: line.quantity });
    }
    if (chosen.length === 0) found.push({ fieldID: shown[0] ? quantityID(shown[0].productId) : "productSearch", text: "Add at least one product: type a quantity in the product list." });
    if (total > MAX_ORDER_TOTAL) found.push({ fieldID: "productSearch", text: "The total is above what one order can take. Remove some items." });
    const errors: DeliveryErrors = {};
    for (const field of FIELDS) {
      const problem = deliveryFieldProblem(field, delivery[field], true);
      errors[field] = problem;
      if (problem) found.push({ fieldID: FIELD_ID[field], text: `${FIELD_LABEL[field]}: ${problem}` });
    }
    setDeliveryErrors(errors);
    setProblems(found);
    if (found.length) {
      setMessage(null);
      const first = document.getElementById(found[0].fieldID);
      first?.focus();
      return;
    }
    const job: Pending = { key: newIdempotencyKey(), payload: { items, recipientName: delivery.recipientName, contactPhone: delivery.contactPhone, deliveryAddress: delivery.deliveryAddress }, conflict: false };
    setPending(job);
    void sendOrder(job);
  };

  const startOver = () => {
    setPending(null);
    setCreated(null);
    setQuantities({});
    setProblems([]);
    setMessage(null);
    setNeedsRefresh(false);
    setSearch("");
    setApplied("");
    setPage(1);
    touched.current = false;
    setFilledFromSaved(false);
    setDeliveryErrors({});
    products.reload();
    account.reload();
    window.setTimeout(() => document.getElementById("main")?.focus(), 30);
  };

  const columns: Column<ClientProduct>[] = [
    {
      key: "product",
      title: "Product",
      mobile: "title",
      cell: (p) => (
        <div>
          <p className="font-semibold">{p.name}</p>
          <CellSub>
            <span translate="no">{p.sku}</span>
          </CellSub>
        </div>
      ),
    },
    { key: "price", title: "Price", numeric: true, mobile: "aside", cell: (p) => <span className="whitespace-nowrap font-semibold tabular">{formatMoney(p.currentPriceHkd)}</span> },
    {
      key: "available",
      title: "Available",
      numeric: true,
      mobile: "hidden",
      cell: (p) => (p.availableStock > 0 ? p.availableStock.toLocaleString("en") : <span className="font-normal text-ink-muted">Out of stock</span>),
    },
    {
      key: "quantity",
      title: "Quantity",
      mobile: "wide",
      headClassName: "w-[1%] text-right",
      className: "w-[1%]",
      cell: (p) =>
        p.availableStock > 0 || quantities[p.productId] ? (
          <div className="flex xl:justify-end">
            <QuantityField id={quantityID(p.productId)} rowName={p.name} value={quantities[p.productId] ?? ""} onChange={(v) => setQuantity(p.productId, v)} max={p.availableStock} error={rowError(p.productId)} full={!wide} disabled={locked} />
          </div>
        ) : (
          <span className="text-small text-ink-muted">Not available now</span>
        ),
    },
  ];

  if (created) {
    return (
      <>
        <PageHeader title="Place an order" />
        <ResultCard
          ref={resultRef}
          title={`Order ${created.orderReference} is placed`}
          facts={[
            ["Status", <StatusBadge key="s" word={created.orderStatus} />],
            ["Total", <span key="t" className="tabular">{formatMoney(created.totalAmount)}</span>],
            ["Pay by", <span key="d"><TimeText time={created.paymentDeadline} /> ({timeLeft(created.paymentDeadline, now())})</span>],
          ]}
          actions={
            <>
              <ButtonLink level="main" to={payLink(created.orderReference)}>
                Pay {formatMoney(created.totalAmount)}
              </ButtonLink>
              <ButtonLink to={orderLink(created.orderReference)} aria-label={`Open order ${created.orderReference}`}>Open order</ButtonLink>
              <Button level="quiet" onClick={startOver}>
                Place another order
              </Button>
            </>
          }
        >
          Pay within 24 hours to send it on its way. An unpaid order is cancelled after that.
        </ResultCard>
      </>
    );
  }

  return (
    <div className={cn(counted.length > 0 && "max-lg:pb-[72px]")}>
      <PageHeader title="Place an order" count="Choose products and quantities, check the delivery details, then place the order." />
      <form onSubmit={submit} noValidate aria-busy={submitting || undefined} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="grid min-w-0 gap-5 lg:gap-6">
          <Slip labelledBy="productsTitle">
            <SlipHeader
              title="Products"
              titleID="productsTitle"
              count={products.status === "ready" ? rows.length : undefined}
              controls={
                <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={reloadProducts} disabled={locked}>
                  Refresh the product list
                </Button>
              }
            />
            <div className="border-b border-line px-4 py-3 md:px-5">
              <div role="search" className="flex flex-wrap items-center gap-2">
                <span className="relative min-w-0 flex-1 basis-56">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
                  <input
                    id="productSearch"
                    name="product-search"
                    type="search"
                    aria-label="Search products by name"
                    placeholder="Search products…"
                    autoComplete="off"
                    spellCheck={false}
                    value={search}
                    disabled={locked}
                    onChange={(e) => {
                      const text = e.target.value;
                      setSearch(text);
                      window.clearTimeout(searchTimer.current);
                      searchTimer.current = window.setTimeout(() => runSearch(text), 400);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        runSearch(search);
                      }
                    }}
                    className={cn(inputClass, "pl-9")}
                  />
                </span>
                <Button small onClick={() => runSearch(search)} disabled={locked}>
                  Search
                </Button>
                {applied && (
                  <Button
                    small
                    level="quiet"
                    icon={<X aria-hidden="true" className="size-4" />}
                    onClick={() => {
                      setSearch("");
                      runSearch("");
                    }}
                    disabled={locked}
                  >
                    Clear
                  </Button>
                )}
              </div>
              <p className="mt-2 text-small text-ink-muted">Type a quantity to add a product. What is available can change until you place the order.</p>
            </div>
            {products.status === "loading" ? (
              <p className="px-4 py-6 text-ink-muted md:px-5" role="status">
                Loading the products…
              </p>
            ) : products.status === "error" ? (
              <EmptyState title={products.message} action={<Button onClick={reloadProducts}>Refresh the product list</Button>} />
            ) : (
              <>
                <DataTable
                  columns={columns}
                  rows={shown}
                  rowKey={(p) => p.productId}
                  label="Products table"
                  cardsUntil="xl"
                  cardColumns={2}
                  empty={
                    <EmptyState
                      title={applied ? `No products match “${applied}”.` : "No products are on sale right now."}
                      action={
                        applied ? (
                          <Button
                            level="quiet"
                            onClick={() => {
                              setSearch("");
                              runSearch("");
                            }}
                          >
                            Clear the search
                          </Button>
                        ) : undefined
                      }
                    />
                  }
                />
                {rows.length > PAGE_SIZE && <Pager page={Math.min(page, pageCount)} pageCount={pageCount} onPage={setPage} label="Pages of products" />}
              </>
            )}
          </Slip>

          <Slip labelledBy="deliveryDetailsTitle">
            <SlipHeader title="Delivery details" titleID="deliveryDetailsTitle" />
            <SlipBody className="space-y-4">
              {account.status === "loading" && <p className="text-ink-muted">Loading your saved delivery details…</p>}
              {account.status === "error" && (
                <InlineMessage kind="error">
                  {account.message} <Button small onClick={account.reload}>Load the saved details again</Button>
                </InlineMessage>
              )}
              <DeliveryDetailsFields
                idPrefix="order"
                values={delivery}
                errors={deliveryErrors}
                disabled={locked || account.status === "loading"}
                onChange={(field, value) => {
                  touched.current = true;
                  setDelivery((d) => ({ ...d, [field]: value }));
                  setDeliveryErrors((e) => ({ ...e, [field]: null }));
                  setProblems([]);
                }}
              />
              <Note>
                {filledFromSaved && account.data && (account.data.deliveryDefaults.recipientName || account.data.deliveryDefaults.deliveryAddress)
                  ? "Filled in from your saved delivery details. Changes here apply to this order only."
                  : "Changes here apply to this order only. Save details for new orders in Account settings."}
              </Note>
            </SlipBody>
          </Slip>
        </div>

        <div id="orderSummary" className="scroll-mt-20 lg:sticky lg:top-[84px]">
          <Slip labelledBy="summaryTitle">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-3.5 md:px-5">
              <h2 id="summaryTitle" tabIndex={-1} className="text-card-title font-[650]">
                Order summary
              </h2>
            </div>
            <SlipBody className="space-y-4">
              {chosen.length === 0 ? (
                <p className="text-ink-muted">No products yet. Type a quantity in the product list to add one.</p>
              ) : null}
              {uncounted > 0 && (
                <p className="text-small font-semibold text-danger">
                  {uncounted === 1 ? "1 quantity is not counted until it is fixed in the product list." : `${uncounted} quantities are not counted until they are fixed in the product list.`}
                </p>
              )}
              <Summary
                label="Products in this order"
                lines={counted.map((line) => ({
                  key: line.productId,
                  name: (
                    <>
                      <span className="tabular">{line.quantity ?? line.text} ×</span> {line.product!.name}
                    </>
                  ),
                  sub: `${formatMoney(line.product!.currentPriceHkd)} each`,
                  amount: Math.round((line.quantity ?? 0) * line.product!.currentPriceHkd * 100) / 100,
                  action: !locked ? (
                    <Button small level="quiet" onClick={() => setQuantity(line.productId, "")} aria-label={`Remove ${line.product!.name} from the order`}>
                      Remove
                    </Button>
                  ) : undefined,
                }))}
                total={total}
                note="The total includes delivery."
              />
              <Note>After you place the order you have 24 hours to pay. Your items are held for you while you pay.</Note>
              <ProblemList id="orderProblems" title={problems.length === 1 ? "Fix 1 thing to place the order" : `Fix ${problems.length} things to place the order`} problems={problems} />
              <div aria-live="polite">{message && <InlineMessage kind={message.kind}>{message.text}</InlineMessage>}</div>
              {needsRefresh && (
                <Button className="w-full" icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={reloadProducts}>
                  Refresh the product list
                </Button>
              )}
              {pending && !submitting ? (
                <div className="space-y-2.5 rounded-control border border-line bg-sunken px-3.5 py-3">
                  <p className="text-small text-ink-muted">Retry sends exactly the details you sent before. Leaving or reloading this page loses the retry.</p>
                  <Button level="main" className="w-full" blocked={pending.conflict} aria-describedby={pending.conflict ? "retryBlocked" : undefined} onClick={() => sendOrder(pending)}>
                    Retry the same order
                  </Button>
                  {pending.conflict && (
                    <p id="retryBlocked" className="text-small text-ink-muted">
                      This retry cannot be sent. Check My orders, then start a different order.
                    </p>
                  )}
                  <Button ref={restartRef} className="w-full" onClick={() => setConfirmRestart(true)}>
                    Start a different order
                  </Button>
                </div>
              ) : (
                <>
                  <Button type="submit" level="main" className="w-full" busy={submitting} busyText="Placing order…" blocked={needsRefresh} aria-describedby={needsRefresh ? "placeBlocked" : undefined}>
                    Place order
                  </Button>
                  {needsRefresh && (
                    <p id="placeBlocked" className="text-small text-ink-muted">
                      Refresh the product list first.
                    </p>
                  )}
                </>
              )}
            </SlipBody>
          </Slip>
        </div>
      </form>

      {counted.length > 0 && <TotalBar itemCount={itemCount} total={total} targetID="orderSummary" />}

      {confirmRestart && (
        <ConfirmDialog
          title="Start a different order?"
          confirmLabel="Start a different order"
          onConfirm={async () => ({ ok: true, message: "" })}
          onSuccess={() => {
            setConfirmRestart(false);
            startOver();
          }}
          onClose={() => setConfirmRestart(false)}
          returnFocus={() => restartRef.current}
        >
          <p>The order you sent may already be placed. If you start again, you cannot retry it here. Check My orders first, so you do not order the same things twice.</p>
        </ConfirmDialog>
      )}

      {leaveTo && (
        <Dialog
          title="Leave this order?"
          onClose={() => setLeaveTo(null)}
          footer={
            <>
              <Button
                onClick={() => {
                  const to = leaveTo;
                  setLeaveTo(null);
                  setPending(null);
                  setQuantities({});
                  window.setTimeout(() => navigate(to), 0);
                }}
              >
                Leave this page
              </Button>
              <Button level="main" onClick={() => setLeaveTo(null)}>
                Stay on this page
              </Button>
            </>
          }
        >
          <p>{pending ? "The order may already be placed. If you leave this page, you cannot retry it here." : "The products and quantities you chose are not kept if you leave this page."}</p>
          {chosen.length > 0 && <p className="text-small text-ink-muted">{plural(itemCount, "item")}, {formatMoney(total)}.</p>}
        </Dialog>
      )}
    </div>
  );
}
