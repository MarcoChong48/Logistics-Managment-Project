// Receive return (form page, MASTER 11.4 and 19.3; PROJECT_DETAILS 6.1, 8.9 and 10.1): scan the package code,
// count the units that came back and how many are damaged, note the outer packaging, then "Confirm receipt".
// Intact units still allocated to the order go back to physical and reserved stock; anything that does not match
// opens a shortage case for an Admin. GAP: no live endpoint yet (migration Part 4.5).

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ScanBox, type ScanAnswer } from "../../shared/components/ScanBox";
import { ProblemList } from "../../shared/components/ProblemList";
import { QuantityField } from "../../shared/components/QuantityField";
import { SelectField, TextAreaField } from "../../shared/components/form";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import type { ActionResult } from "../../shared/lib/result";
import { useToast } from "../../shared/components/Toast";
import { BackLink, Button, Empty, FactList, InlineMessage, Note, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TimeText } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { useWideTables } from "../../shared/lib/useMediaQuery";
import { displayCode } from "../../shared/lib/privacy";
import { plural } from "../../shared/lib/format";
import { confirmReturnReceipt, connected, NOT_CONNECTED, readReturn } from "../api/warehouse";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { keepCodes } from "../lib/keepCodes";

interface LineInput {
  received: string;
  damaged: string;
}

export function ReceiveReturnPage() {
  const { id = "" } = useParams();
  const returnID = Number(id);
  const navigate = useNavigate();
  const toast = useToast();
  const wide = useWideTables();
  const loaded = useLoad(() => readReturn(returnID), [returnID], { live: false });
  const [code, setCode] = useState<string | null>(null);
  const [scanAnswer, setScanAnswer] = useState<ScanAnswer | null>(null);
  const [inputs, setInputs] = useState<Record<number, LineInput>>({});
  const [packaging, setPackaging] = useState<"INTACT" | "DAMAGED">("INTACT");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<Array<{ field: string; text: string }>>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const problemRef = useRef<HTMLDivElement>(null);

  const r = loaded.data;
  // Typed counts are not saved until "Confirm receipt": the browser asks before a reload or closing the tab.
  const dirty = Boolean(code) || Object.keys(inputs).length > 0 || note.trim() !== "";
  const leaving = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const lineInput = (productID: number, _expected?: number): LineInput => inputs[productID] ?? { received: "", damaged: "0" };

  const check = useMemo(() => {
    if (!r) return null;
    const lines = r.lines.map((l) => {
      const input = lineInput(l.productID, l.expected);
      const received = input.received.trim() === "" ? NaN : Number(input.received);
      const damaged = input.damaged.trim() === "" ? NaN : Number(input.damaged);
      return { ...l, receivedValue: received, damagedValue: damaged };
    });
    const missing = lines.reduce((s, l) => s + (Number.isFinite(l.receivedValue) ? Math.max(0, l.expected - l.receivedValue) : 0), 0);
    const damaged = lines.reduce((s, l) => s + (Number.isFinite(l.damagedValue) ? l.damagedValue : 0), 0);
    const intact = lines.reduce((s, l) => s + (Number.isFinite(l.receivedValue) && Number.isFinite(l.damagedValue) ? Math.max(0, l.receivedValue - l.damagedValue) : 0), 0);
    return { lines, missing, damaged, intact, expected: lines.reduce((s, l) => s + l.expected, 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, inputs]);

  const back = <BackLink to="/warehouse/returns">Back to returns</BackLink>;
  if (!connected.returns) return <PageHeader title="Receive return" back={back} count={NOT_CONNECTED} />;
  if (loaded.status === "loading") return <PageLoading title="Receive return" back={back} />;
  if (loaded.code === 404) return <Refused title="Receive return" back={back} message={loaded.message} sentence="Open the return from Returns." action={{ to: "/warehouse/returns", label: "Open returns" }} />;
  if (loaded.status === "error" || !r || !check) return <LoadFailed title="Receive return" back={back} message={loaded.message} onRetry={loaded.reload} />;
  if (r.status !== "AWAITING_WAREHOUSE")
    return (
      <>
        <PageHeader back={back} title={`Return of ${r.packageCode}`} count={`Received by ${r.receivedBy}.`} />
        <InlineMessage kind="information">This return was already received{r.discrepancy ? ", with a discrepancy" : ""}. It is listed under “Received in the last 7 days”.</InlineMessage>
      </>
    );

  const matched = code === r.packageCode;
  const discrepancy = check.missing > 0 || check.damaged > 0;
  const uncounted = check.lines.find((l) => !Number.isFinite(l.receivedValue)) ?? null;
  const blockedReason = !matched ? "Scan or type the package code first." : uncounted ? `Count the units of ${uncounted.sku} first.` : null;

  const scan = async (value: string) => {
    if (value.trim() === r.packageCode) {
      setCode(value.trim());
      setScanAnswer({ kind: "success", text: keepCodes(`${r.packageCode} matches this return. Check the contents next.`) });
    } else setScanAnswer({ kind: "error", text: keepCodes(`${displayCode(value)} is not package ${r.packageCode}. Check the label and scan again.`) });
  };

  const setLine = (productID: number, expected: number, patch: Partial<LineInput>) => setInputs((s) => ({ ...s, [productID]: { ...lineInput(productID, expected), ...patch } }));

  const submit = async () => {
    const found: Array<{ field: string; text: string }> = [];
    for (const l of check.lines) {
      if (!Number.isInteger(l.receivedValue) || l.receivedValue < 0 || l.receivedValue > l.expected) found.push({ field: `received-${l.productID}`, text: `Units received of ${l.sku}: type a number from 0 to ${l.expected}.` });
      else if (!Number.isInteger(l.damagedValue) || l.damagedValue < 0 || l.damagedValue > l.receivedValue) found.push({ field: `damaged-${l.productID}`, text: `Damaged units of ${l.sku}: type a number from 0 to ${l.receivedValue}.` });
    }
    if (discrepancy && note.trim().length < 5) found.push({ field: "returnNote", text: "Note: describe what does not match in at least 5 characters." });
    setProblems(found);
    setRefusal(null);
    if (found.length > 0) {
      window.requestAnimationFrame(() => document.getElementById(found[0].field)?.focus());
      return;
    }
    if (discrepancy) {
      setConfirming(true);
      return;
    }
    await send();
  };

  const send = async (): Promise<ActionResult<{ discrepancy: boolean; shortageCaseID: number | null }>> => {
    setBusy(true);
    const result = await confirmReturnReceipt(r.returnID, {
      packageCode: code ?? "",
      lines: check.lines.map((l) => ({ productID: l.productID, received: l.receivedValue, damaged: l.damagedValue })),
      packaging,
      note,
    });
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.message);
      return result;
    }
    setConfirming(false);
    leaving.current = true;
    afterClose(() => toast.show("success", result.message));
    navigate("/warehouse/returns");
    return result;
  };

  const problemOf = (field: string) => problems.find((p) => p.field === field)?.text ?? null;

  const summary = (
    <Slip labelledBy="returnSummaryTitle" className="xl:sticky xl:top-[84px]">
      <SlipHeader title="What happens" titleID="returnSummaryTitle" />
      <SlipBody className="flex flex-col gap-4">
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 tabular">
          <dt className="text-ink-muted">Expected</dt>
          <dd className="text-right font-semibold">{check.expected}</dd>
          <dt className="text-ink-muted">Intact, back on the shelf</dt>
          <dd className="text-right font-semibold">{uncounted ? <Empty /> : check.intact}</dd>
          <dt className="text-ink-muted">Damaged</dt>
          <dd className="text-right font-semibold">{uncounted ? <Empty /> : check.damaged}</dd>
          <dt className="text-ink-muted">Missing</dt>
          <dd className="text-right font-semibold">{uncounted ? <Empty /> : check.missing}</dd>
        </dl>
        {uncounted ? (
          <InlineMessage kind="information">Count every line to see what happens. Type the units that are really in the package, not the expected ones.</InlineMessage>
        ) : discrepancy ? (
          <InlineMessage kind="error">
            {[check.missing > 0 ? `${plural(check.missing, "unit")} missing` : null, check.damaged > 0 ? `${plural(check.damaged, "unit")} damaged` : null].filter(Boolean).join(", ")}: a shortage case is opened for an Admin, and the package stays in the warehouse until it is decided.
          </InlineMessage>
        ) : (
          <InlineMessage kind="success">All {plural(check.expected, "unit")} intact. The package goes back on the shelf for order <span className="whitespace-nowrap">{r.orderReference}</span>.</InlineMessage>
        )}
        <Note>Intact units return to physical and reserved stock together: they stay held for this order, so the available stock does not change.</Note>
        <div ref={problemRef}>
          {problems.length > 0 && <ProblemList title="Fix these to confirm the receipt" problems={problems.map((p) => ({ fieldID: p.field, text: p.text }))} />}
          {refusal && <InlineMessage kind="error">{refusal}</InlineMessage>}
        </div>
        <div className="flex flex-col gap-2">
          <Button level="main" busy={busy} busyText="Confirming…" blocked={Boolean(blockedReason)} aria-describedby={blockedReason ? "receiptBlocked" : undefined} onClick={submit} className="w-full">
            Confirm receipt
          </Button>
          {blockedReason && (
            <p id="receiptBlocked" className="text-small text-ink-muted">
              {keepCodes(blockedReason)}
            </p>
          )}
        </div>
      </SlipBody>
    </Slip>
  );

  return (
    <>
      <PageHeader back={back} title={`Receive return of ${r.packageCode}`} count={`Order ${r.orderReference}, ${r.failedAttempt ? "after a failed delivery" : "before delivery"}.`} />
      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-5 lg:gap-6">
          <Slip labelledBy="returnPackageTitle">
            <SlipHeader title="Package" titleID="returnPackageTitle" controls={<StatusBadge word={r.status} />} />
            <SlipBody className="flex flex-col gap-5">
              <FactList
                columns={3}
                facts={[
                  ["Reported by", r.reportedBy],
                  ["Reported", <TimeText time={r.reportedTime} />],
                  ["Reason", r.reason ? `“${r.reason}”` : "-"],
                ]}
              />
              <ScanBox label="Package code" example="e.g. PKG-10240" help={`Scan the label on the package. It must be ${r.packageCode}.`} onCheck={scan} answer={scanAnswer} />
            </SlipBody>
          </Slip>

          <Slip labelledBy="returnContentsTitle">
            <SlipHeader title="Contents" titleID="returnContentsTitle" count={r.lines.length} />
            <ul className="divide-y divide-line">
              {check.lines.map((l) => (
                <li key={l.productID} className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-start md:gap-6 md:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{l.sku}</p>
                    <p className="text-small text-ink-muted">{l.productName}</p>
                    <p className="mt-1 text-small tabular">Expected {l.expected}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 md:flex md:gap-6">
                    <div className="flex flex-col gap-1">
                      <span className="text-label font-semibold" aria-hidden="true">
                        Received
                      </span>
                      <QuantityField id={`received-${l.productID}`} rowName={`${l.sku} received`} value={lineInput(l.productID, l.expected).received} onChange={(v) => setLine(l.productID, l.expected, { received: v })} max={l.expected} error={problemOf(`received-${l.productID}`)} full={!wide} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-label font-semibold" aria-hidden="true">
                        Damaged
                      </span>
                      <QuantityField
                        id={`damaged-${l.productID}`}
                        rowName={`${l.sku} damaged`}
                        value={lineInput(l.productID, l.expected).damaged}
                        onChange={(v) => setLine(l.productID, l.expected, { damaged: v })}
                        max={Number.isFinite(l.receivedValue) ? Math.max(0, l.receivedValue) : l.expected}
                        error={problemOf(`damaged-${l.productID}`)}
                        full={!wide}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </Slip>

          <Slip labelledBy="returnPackagingTitle">
            <SlipHeader title="Outer packaging" titleID="returnPackagingTitle" />
            <SlipBody className="grid gap-4">
              <SelectField
                label="Condition"
                value={packaging}
                onChange={(v) => setPackaging(v as "INTACT" | "DAMAGED")}
                options={[
                  { value: "INTACT", label: "Intact" },
                  { value: "DAMAGED", label: "Damaged: repack before the next pickup" },
                ]}
                help="Damaged packaging with intact goods is repacked; the ordered products and quantities stay the same."
              />
              <TextAreaField id="returnNote" label="Note" optional={!discrepancy} value={note} onChange={setNote} help={discrepancy ? "Needed when something does not match: at least 5 characters, at most 300." : "At most 300 characters."} error={problemOf("returnNote")} />
            </SlipBody>
          </Slip>
        </div>
        {summary}
      </div>
      {confirming && (
        <ConfirmDialog
          title={`Confirm receipt of ${r.packageCode} with a discrepancy?`}
          confirmLabel="Confirm receipt"
          busyLabel="Confirming…"
          onClose={() => setConfirming(false)}
          onConfirm={send}
          onSuccess={() => undefined}
        >
          <p>What you counted does not match the order. The package comes back into the warehouse, and an Admin decides what happens to the order.</p>
          <FactList
            facts={[
              ["Missing", plural(check.missing, "unit")],
              ["Damaged", plural(check.damaged, "unit")],
              ["Back on the shelf for this order", plural(check.intact, "unit")],
              ["Next", "A shortage case is opened for an Admin; the package is not put on a pickup list until it is decided"],
            ]}
          />
        </ConfirmDialog>
      )}
    </>
  );
}
