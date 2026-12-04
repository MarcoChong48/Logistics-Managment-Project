// Check return (form page, MASTER 11.4 and 19.3; CHANGE_PLAN.md 4.7): scan the package or type its package ID, then count the good and
// the broken units of each item. The missing ones are worked out, so the numbers always add up. The card "Result" says what the check
// does to the order.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { ChangedByAdmin, isOver } from "../../shared/components/ChangedByAdmin";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { QuantityField } from "../../shared/components/QuantityField";
import { ScanBox, type ScanAnswer } from "../../shared/components/ScanBox";
import { useToast } from "../../shared/components/Toast";
import { TextAreaField } from "../../shared/components/form";
import { BackLink, Button, FactList, InlineMessage, MessagePlace, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TimeText } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { useWideTables } from "../../shared/lib/useMediaQuery";
import { cn } from "../../shared/lib/cn";
import { plural } from "../../shared/lib/format";
import { ok } from "../../shared/lib/result";
import { checkReturn, readReturn } from "../api/warehouse";
import type { ReturnRow } from "../api/types";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { useOneRequest } from "../lib/useOneRequest";
import { returnCounts } from "../lib/words";

const back = <BackLink to="/warehouse/returns">Back to returns</BackLink>;

export function CheckReturnPage() {
  const { id = "" } = useParams();
  const loaded = useLoad(() => readReturn(id), [id], { live: false });
  const [over, setOver] = useState<string | null>(null);
  if (loaded.status === "loading") return <PageLoading title="Check return" back={back} />;
  if (loaded.code === 404) return <Refused title="Check return" back={back} message={loaded.message} sentence="Open the return from the list." action={{ to: "/warehouse/returns", label: "Open returns" }} />;
  if (loaded.status === "error" || !loaded.data) return <LoadFailed title="Check return" back={back} message={loaded.message} onRetry={loaded.reload} />;
  const r = loaded.data;
  const message = over && <ChangedByAdmin message={over} to="/warehouse/returns" label="Open returns" />;
  if (r.status !== "AWAITING_WAREHOUSE")
    return (
      <>
        <PageHeader
          back={back}
          title={
            <>
              Return of package {r.packageID}
              <StatusBadge word={r.status === "CLOSED" ? "CLOSED" : (r.result ?? "RECEIVED")} />
            </>
          }
          count={`Order ${r.orderReference}.`}
        />
        {message}
        <Slip labelledBy="checkedTitle">
          <SlipHeader title={r.status === "CLOSED" ? "Closed by an Admin" : "Checked"} titleID="checkedTitle" />
          <SlipBody>
            <FactList
              columns={3}
              facts={[
                [r.status === "CLOSED" ? "Closed by" : "Checked by", r.checkedBy ?? "-"],
                ["When", <TimeText key="t" time={r.checkedTime} />],
                ["Units", returnCounts(r.lineList) || "Not counted"],
              ]}
            />
          </SlipBody>
        </Slip>
      </>
    );
  return (
    <CheckForm
      r={r}
      message={message}
      onOver={(text) => {
        setOver(text);
        loaded.reload();
      }}
    />
  );
}

function CheckForm({ r, message, onOver }: { r: ReturnRow; message: ReactNode; onOver: (text: string) => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const wide = useWideTables();
  const [matched, setMatched] = useState(false);
  const [scanAnswer, setScanAnswer] = useState<ScanAnswer | null>(null);
  const [typed, setTyped] = useState<Record<string, { good?: string; broken?: string }>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { busy, lost, send } = useOneRequest();
  const done = useRef(false);

  // Typed counts are not saved until "Confirm check": the browser asks before a reload or closing the tab.
  const dirty = matched || Object.keys(typed).length > 0 || note !== "";
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!done.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const lines = r.lineList.map((l) => {
    const input = typed[l.orderItemID] ?? {};
    const good = Number(input.good || 0);
    const broken = Number(input.broken || 0);
    return { ...l, counted: Boolean(input.good), good, broken, missing: l.quantity - good - broken };
  });
  const sum = (field: "good" | "broken" | "missing") => lines.reduce((s, l) => s + (l.counted ? Math.max(0, l[field]) : 0), 0);
  const uncounted = lines.find((l) => !l.counted);
  const tooMany = lines.find((l) => l.missing < 0);
  const bad = sum("broken") + sum("missing") > 0;
  const cancelled = r.orderStatus === "CANCELLED";
  const blockedReason = !matched
    ? "Scan the package or type its package ID first."
    : uncounted ? `Count the good units of ${uncounted.sku} first. Type 0 when there is none.`
    : tooMany ? `${tooMany.sku}: good and broken together are more than ${tooMany.quantity}.`
    : note.trim().length > 600 ? "Use at most 600 characters for the note."
    : null;
  const outcome = uncounted || tooMany
    ? "Count every item to see the result."
    : cancelled ? `The order stays cancelled.${sum("good") > 0 ? " The good items are free for other orders." : ""}`
    : bad ? "The order becomes Return damaged. An Admin refunds and cancels it."
    : "The order becomes Ready for redelivery, and a Delivery Worker collects it again.";

  const scan = async (value: string) => {
    const match = [r.packageID, r.packageCode].includes(value.trim().toUpperCase());
    if (match) setMatched(true);
    setScanAnswer(match ? { kind: "success", text: `This is package ${r.packageID}. Count what is in it.` } : { kind: "error", text: `This is not package ${r.packageID}. Check the label and try again.` });
  };
  const type = (id: string | number, value: { good?: string; broken?: string }) => setTyped((s) => ({ ...s, [id]: { ...s[id], ...value } }));

  const submit = async () => {
    setError(null);
    const input = { packageCode: r.packageID, lines: lines.map((l) => ({ orderItemID: l.orderItemID, goodUnits: l.good, brokenUnits: l.broken, missingUnits: l.missing })), note };
    const result = await send((requestId) => checkReturn(r.returnID, input, requestId));
    if (result?.ok) {
      done.current = true;
      navigate("/warehouse/returns");
      afterClose(() => toast.show("success", result.message));
    } else if (result && isOver(result.code)) afterClose(() => onOver(result.message));
    else if (result) setError(result.message);
  };

  return (
    <>
      <PageHeader back={back} title={`Check return of package ${r.packageID}`} count={`Order ${r.orderReference}, handed back by ${r.handedBackBy}.`} />
      {message}
      {cancelled && (
        <InlineMessage kind="information" className="mb-5 lg:mb-6">
          This order was cancelled. After the check its good items are free for other orders.
        </InlineMessage>
      )}
      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <fieldset disabled={lost} className="grid min-w-0 gap-5 lg:gap-6">
          <Slip labelledBy="returnPackageTitle">
            <SlipHeader title="Package" titleID="returnPackageTitle" />
            <SlipBody className="flex flex-col gap-5">
              <FactList
                columns={2}
                facts={[
                  ["Reason", r.reason ? `“${r.reason}”` : "-"],
                  ["Handed back", <TimeText key="t" time={r.handedBackTime} />],
                ]}
              />
              <ScanBox label="Package ID or QR" example={`e.g. ${r.packageID}`} help="Scan the QR on the label, or type the large number under it." onCheck={scan} answer={scanAnswer} focusOnOpen />
            </SlipBody>
          </Slip>

          <Slip labelledBy="returnItemsTitle">
            <SlipHeader title="Items" titleID="returnItemsTitle" count={lines.length} />
            <ul className="divide-y divide-line">
              {lines.map((l) => (
                <li key={l.orderItemID} className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-start md:gap-6 md:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{l.sku}</p>
                    <p>{l.productName}</p>
                    <p className="mt-1 text-small tabular text-ink-muted">
                      {plural(l.quantity, "unit")} in the package{l.counted && l.missing > 0 ? `, ${l.missing} missing` : ""}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 md:flex md:gap-6">
                    {(["good", "broken"] as const).map((field) => (
                      <div key={field} className="flex flex-col gap-1">
                        <span className="text-label font-semibold" aria-hidden="true">
                          {field === "good" ? "Good" : "Broken"}
                        </span>
                        <QuantityField id={`${field}-${l.orderItemID}`} rowName={`${field} units of ${l.sku}`} value={typed[l.orderItemID]?.[field] ?? ""} onChange={(v) => type(l.orderItemID, { [field]: v })} max={l.quantity} full={!wide} />
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-line px-4 py-4 md:px-5">
              <TextAreaField label="Note" name="note" optional value={note} onChange={setNote} help="For the Admin, at most 600 characters. The client never sees it." />
            </div>
          </Slip>
        </fieldset>

        <Slip labelledBy="returnResultTitle" className="xl:sticky xl:top-[84px]">
          <SlipHeader title="Result" titleID="returnResultTitle" />
          <SlipBody className="flex flex-col gap-4">
            <dl className="grid grid-cols-3 gap-3">
              {(["good", "broken", "missing"] as const).map((field) => (
                <div key={field} className="flex flex-col-reverse">
                  <dt className="text-ink-muted">{{ good: "Good", broken: "Broken", missing: "Missing" }[field]}</dt>
                  <dd className={cn("text-big-number font-bold tabular", uncounted && "text-ink-muted")}>{sum(field)}</dd>
                </div>
              ))}
            </dl>
            <p aria-live="polite" className="min-h-[44px] font-medium">
              {outcome}
            </p>
            <MessagePlace message={lost ? { kind: "error", text: "The answer did not arrive, so it is not known whether the check was recorded. Retry the same check to find out." } : error ? { kind: "error", text: error } : null} />
            <div className="flex flex-col gap-2">
              <Button level="main" busy={busy} busyText="Confirming…" blocked={Boolean(blockedReason)} aria-describedby={blockedReason ? "checkBlocked" : undefined} onClick={() => (bad && !lost ? setConfirming(true) : submit())} className="w-full">
                {lost ? "Retry the same check" : "Confirm check"}
              </Button>
              {blockedReason && (
                <p id="checkBlocked" className="text-small text-ink-muted">
                  {blockedReason}
                </p>
              )}
            </div>
          </SlipBody>
        </Slip>
      </div>

      {confirming && (
        <ConfirmDialog
          title={`Confirm that items of package ${r.packageID} are broken or missing?`}
          confirmLabel="Confirm check"
          busyLabel="Confirming…"
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            await submit();
            return ok("");
          }}
          onSuccess={() => setConfirming(false)}
        >
          <FactList
            facts={[
              ["Good", `${plural(sum("good"), "unit")}, ${cancelled ? "free for other orders" : "held for this order until an Admin decides"}`],
              ["Broken or missing", `${plural(sum("broken") + sum("missing"), "unit")}, recorded in the stock history`],
              ["Order", outcome],
            ]}
          />
        </ConfirmDialog>
      )}
    </>
  );
}
