// Picking task (detail page with the scan box, MASTER 11.3, 12.14 and 19.3). Its one job: scan every unit, then
// confirm packing. Built for a tablet or handheld scanner held at arm's length (Step C): the Scan card holds the
// progress count (the page's hero), the next item, the scan box and "Confirm packing" together; the items follow
// directly, unfinished lines first; the last scans come after them; the packing card (shortage report, QR labels,
// package and pickup list) stands beside them from 1280 px. Scan, reversal and list retries keep their original
// request ID when the answer did not arrive.

import { useMemo, useRef, useState } from "react";
import { useParams } from "react-router";
import { ArrowRight, CheckCircle2, PackageCheck, QrCode, TriangleAlert } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { LastScans, SCAN_MAX_LENGTH, ScanBox, type ScanAnswer, type ScanRow } from "../../shared/components/ScanBox";
import { ProgressCount } from "../../shared/components/ProgressCount";
import { QRWindow } from "../../shared/components/QRLabel";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { useToast } from "../../shared/components/Toast";
import { BackLink, Button, ButtonLink, CellSub, FactList, Flag, InlineMessage, MessagePlace, Note, PageHeader, Part, Slip, SlipBody, SlipHeader, StatusBadge, TextLink } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { formatClock, formatTime, plural } from "../../shared/lib/format";
import { waitingLook } from "../../shared/lib/status";
import { displayCode, hidePrivateValue } from "../../shared/lib/privacy";
import { ok, type ActionResult } from "../../shared/lib/result";
import { WAREHOUSE_LIVE } from "../../shared/liveMode";
import {
  confirmPacking,
  connected,
  createOrderPickupList,
  lowerPickedQuantity,
  NOT_CONNECTED,
  readActivity,
  readAvailableOrders,
  readMyOrders,
  readOrderPickupList,
  readPackage,
  readPickingTask,
  recordScan,
  resolveShortage,
} from "../api/warehouse";
import type { OrderList, OrderPickupList, ScanAnswerData, ShortageView, TaskLine, WarehouseResourceId } from "../api/types";
import { codeFromText, itemsWord, newRequestId, scanAnswerText, totals, unitsWord } from "../lib/words";
import { RETRY_WORDS, usePendingChange, type PendingChange } from "../lib/usePendingChange";
import { keepCodes } from "../lib/keepCodes";
import { currentTaskOf } from "../components/CurrentTask";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { ReversePickDialog } from "../components/ReversePickDialog";
import { ReportShortageDialog } from "../components/ReportShortageDialog";

type Open = { kind: "reverse"; line: TaskLine } | { kind: "pack" } | { kind: "shortage" } | { kind: "resolve"; caseID: number } | { kind: "qr"; what: "order" | "package" | "list"; payload: string } | null;

const lostText = (change: PendingChange) => {
  switch (change.kind) {
    case "scan":
      return `The answer did not arrive, so it is not known whether ${hidePrivateValue(displayCode(change.body.scannedIdentifier))} was recorded. Retry the same scan to find out.`;
    case "reverse":
      return `The answer did not arrive, so it is not known whether the reversal${change.sku ? ` of ${change.sku}` : ""} was recorded. Retry it to find out.`;
    case "pack":
      return "The answer did not arrive, so it is not known whether packing was confirmed. Retry packing to find out.";
    default:
      return "The answer did not arrive, so it is not known whether the pickup list was made. Retry it to find out.";
  }
};

/** A typed SKU in small letters is the same product (the backend compares the stored capitals exactly, PO-09). */
const normalCode = (code: string) => (/^(sku|test)-/i.test(code) ? code.toUpperCase() : code);

const isOpenCase = (c: ShortageView) => c.caseStatus === "OPEN" || c.caseStatus === "WAITING_RESTOCK";
const none = <T,>(data: T) => Promise.resolve(ok("", data));

function awaitsRetry(result: ActionResult<unknown>): boolean {
  if (result.ok) return false;
  if (!WAREHOUSE_LIVE) return result.status === 0;
  const status = result.status ?? 0;
  return status < 400 || status >= 500 || status === 401 || status === 403 || result.code === "SHARED_SECURITY_TOKEN_INVALID";
}

/** The route: a new task gets a fresh page, so no answer or highlight carries over from the last one. */
export function PickingTaskPage() {
  const { reference = "" } = useParams();
  return <TaskView key={reference} reference={reference} />;
}

function TaskView({ reference }: { reference: string }) {
  const toast = useToast();
  const loaded = useLoad(() => readPickingTask(reference), [reference]);
  const activity = useLoad(readActivity, []);
  const task = loaded.data;
  const packed = task?.taskStatus === "PACKED";
  const pkg = useLoad(() => (packed ? readPackage(reference) : none<{ packageQrCode: string } | null>(null)), [reference, packed]);
  const list = useLoad(() => (packed ? readOrderPickupList(reference) : none<OrderPickupList | null>(null)), [reference, packed]);
  const mine = useLoad(() => (packed ? readMyOrders() : none<OrderList | null>(null)), [packed]);
  const available = useLoad(() => (packed ? readAvailableOrders() : none<OrderList | null>(null)), [packed]);
  const [answer, setAnswer] = useState<ScanAnswer | null>(null);
  const { pending, pendingRef, savePending } = usePendingChange(reference);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState<{ kind: PendingChange["kind"]; retrying: boolean } | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [flash, setFlash] = useState<{ id: WarehouseResourceId; n: number } | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);

  const lastScans: ScanRow[] = useMemo(() => {
    const a = activity.data;
    if (!a) return [];
    return [...a.activityRowList.filter((r) => r.kind === "ACCEPTED" || r.kind === "REVERSED"), ...a.scanErrorRowList]
      .filter((r) => r.orderReference === reference)
      .sort((x, y) => y.time - x.time)
      .slice(0, 5)
      .map((r, i) => {
        const code = r.scanned ?? codeFromText(r.text);
        return {
          key: `${r.time}-${i}`,
          time: r.time,
          code: WAREHOUSE_LIVE && !task?.lineList.some((line) => line.sku === code) ? "" : code,
          result: r.kind as ScanRow["result"],
        };
      });
  }, [activity.data, reference, task]);

  const back = task && !task.isMine && task.taskStatus === "PENDING" ? <BackLink to="/warehouse/available">Back to available orders</BackLink> : <BackLink to="/warehouse/tasks">Back to my orders</BackLink>;
  const title = (
    <>
      <span className="[overflow-wrap:anywhere]">Picking task {reference}</span>
      {task && <StatusBadge word={task.orderStatus} />}
    </>
  );

  if (loaded.status === "loading") return <PageLoading title={`Picking task ${reference}`} back={back} />;
  if (loaded.status === "error" || !task) {
    if (loaded.code === 403 || loaded.code === 404 || loaded.code === 409)
      return (
        <Refused
          title={`Picking task ${reference}`}
          back={back}
          message={loaded.message}
          sentence={loaded.code === 404 ? "Check the order reference, or open the order from a list." : "Only the worker who picks an order can open its task. You can still look the order up."}
          action={loaded.code === 404 ? { to: "/warehouse/available", label: "Open available orders" } : { to: `/warehouse/history/${encodeURIComponent(reference)}`, label: `Open order ${reference}` }}
        />
      );
    return <LoadFailed title={`Picking task ${reference}`} back={back} message={loaded.message} onRetry={loaded.reload} />;
  }

  const { ordered, picked, left } = totals(task.lineList);
  const mineActive = task.isMine && task.taskStatus === "IN_PROGRESS";
  const retryAvailable = pending && (!busy || busy.retrying) ? pending : null;
  const blockedByPending = retryAvailable ? "Retry the last change first." : busy ? "Wait for the current change to finish." : null;
  const cases = WAREHOUSE_LIVE ? [] : task.shortageCases ?? [];
  const openCases = cases.filter(isOpenCase);
  const shortSkus = new Set(openCases.map((c) => c.sku));
  const waitingUnits = task.lineList.filter((l) => shortSkus.has(l.sku)).reduce((s, l) => s + Math.max(0, l.orderedQuantity - l.pickedQuantity), 0);
  const lines = [...task.lineList].sort((a, b) => Number(a.pickedQuantity >= a.orderedQuantity) - Number(b.pickedQuantity >= b.orderedQuantity));
  const nextLine = lines.find((l) => l.pickedQuantity < l.orderedQuantity && !shortSkus.has(l.sku)) ?? null;

  const show = (data: ScanAnswerData | undefined, code: string) => {
    if (!data) return;
    const line = data.task.lineList.find((l) => l.sku === code);
    if (data.result === "ACCEPTED" && line) setFlash((f) => ({ id: line.orderItemID, n: (f?.n ?? 0) + 1 }));
    setAnswer({ kind: data.result === "ACCEPTED" ? "success" : "error", text: keepCodes(scanAnswerText(data.result, code, data.task)) });
  };

  const focusRetry = () => {
    window.requestAnimationFrame(() => retryRef.current?.focus());
  };

  const runChange = async <T,>(change: PendingChange, send: () => Promise<ActionResult<T>>): Promise<ActionResult<T> | null> => {
    // A queued scan can reach this function before React renders the blocked controls.
    if (inFlight.current || (pendingRef.current && pendingRef.current !== change)) return null;
    inFlight.current = true;
    setBusy({ kind: change.kind, retrying: pendingRef.current === change });
    savePending(change);
    try {
      const result = await send();
      if (awaitsRetry(result)) return null;
      savePending(null);
      return result;
    } catch {
      return null;
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  const sendScan = async (change: Extract<PendingChange, { kind: "scan" }>) => {
    const { scannedIdentifier, requestId } = change.body;
    const result = await runChange(change, () => recordScan(reference, scannedIdentifier, requestId));
    if (!result) return focusRetry();
    if (result.ok) show(result.data, scannedIdentifier);
    else setAnswer({ kind: "error", text: hidePrivateValue(result.message) ?? "" });
    return result;
  };

  const scan = async (typed: string) => {
    if (pendingRef.current || inFlight.current) return;
    const scannedIdentifier = normalCode(typed).slice(0, SCAN_MAX_LENGTH);
    await sendScan({ kind: "scan", body: { scannedIdentifier, requestId: newRequestId() } });
  };

  const sendReversal = (change: Extract<PendingChange, { kind: "reverse" }>) => {
    const { pickedQuantity, reason, requestId } = change.body;
    return runChange(change, () => lowerPickedQuantity(reference, change.orderItemID, pickedQuantity, reason, requestId));
  };

  const sendList = async (change: Extract<PendingChange, { kind: "list" }>) => {
    const result = await runChange(change, () => createOrderPickupList(reference, change.body.requestId));
    if (!result) return focusRetry();
    setAnswer(null);
    if (result.ok) toast.show("success", `Pickup list ${result.data?.pickupListId} is ready for a Delivery Worker to claim.`);
    else toast.show("error", result.message);
  };

  const retry = async () => {
    const change = pendingRef.current;
    if (!change || inFlight.current) return;
    if (change.kind === "scan") {
      if (await sendScan(change)) window.requestAnimationFrame(() => scanRef.current?.focus());
    } else if (change.kind === "reverse") {
      const result = await sendReversal(change);
      if (!result) return focusRetry();
      const message = `${change.sku ? `${change.sku}: the` : "The"} reversal is recorded. Picked count is now ${change.body.pickedQuantity}.`;
      setAnswer({ kind: result.ok ? "success" : "error", text: result.ok ? message : result.message });
    } else if (change.kind === "pack") {
      const result = await runChange(change, () => confirmPacking(reference));
      if (!result) return focusRetry();
      setAnswer(result.ok ? null : { kind: "error", text: result.message });
      if (result.ok) toast.show("success", `${result.message} The package waits for a pickup list.`);
    } else {
      await sendList(change);
    }
  };

  // ----- why the scan box or a button cannot be used now
  const scanBlocked = (busy?.kind === "scan" && !busy.retrying ? null : blockedByPending) ?? (!task.canScan ? `This task is not open for picking. It is assigned to ${task.assignedUsername ?? "another worker"}.` : null);
  const firstCase = openCases[0];
  const packReason =
    blockedByPending ??
    (task.canConfirmPacking ? null
      : task.taskStatus === "PENDING" ? "Scan the first unit to start picking."
      : !mineActive ? `This task is assigned to ${task.assignedUsername ?? "another worker"}.`
      : firstCase?.caseStatus === "WAITING_RESTOCK" ? `Packing waits for the restock of ${firstCase.sku} (shortage case ${firstCase.shortageCaseID}).`
      : firstCase ? `Packing waits for the Admin’s decision on shortage case ${firstCase.shortageCaseID}.`
      : task.hasOpenShortage ? "Packing waits for the Admin’s decision on a shortage case."
      : left > 0 ? `Pick all ${unitsWord(ordered)} first. ${unitsWord(left)} still to pick.`
      : "Packing is unavailable for this task.");
  const shortageReason = blockedByPending ?? (!connected.reportShortage ? NOT_CONNECTED : !mineActive ? "Start picking first. A shortage is reported on your own task." : left === 0 ? "Every unit is picked. Reverse a damaged unit first, then report it." : null);
  const taskAnswer: ScanAnswer | null = retryAvailable ? { kind: "error", text: keepCodes(lostText(retryAvailable)) } : answer;
  const retryButton = retryAvailable && <Button ref={retryRef} busy={busy?.retrying} busyText="Retrying…" onClick={retry}>{RETRY_WORDS[retryAvailable.kind]}</Button>;

  const leftText =
    left > 0 && waitingUnits === left ? `${unitsWord(left)} ${left === 1 ? "waits" : "wait"} for the shortage case` : `${unitsWord(left)} still to pick${waitingUnits > 0 ? `, ${waitingUnits} of them waiting for the shortage case` : ""}`;
  const who =
    task.taskStatus === "PENDING"
      ? "Nobody has started it yet."
      : packed
        ? `Packed by ${task.isMine ? "you" : task.assignedUsername}${task.confirmPackingTime ? ` at ${formatClock(task.confirmPackingTime)}` : ""}.`
        : task.isMine
          ? `Yours since ${task.startTime ? formatClock(task.startTime) : "today"}.`
          : `Picked by ${task.assignedUsername}.`;

  // After packing, the next step of the worker: the next own task, else the oldest available order.
  const nextOwn = currentTaskOf((mine.data?.orderRowList ?? []).filter((r) => r.orderReference !== reference));
  const nextAvailable = available.data?.orderRowList[0] ?? null;
  const packageCode = pkg.data?.packageQrCode;
  const listId = list.data?.pickupListId;
  const listQR = list.data?.listQrCode;

  const columns: Column<TaskLine>[] = [
    {
      key: "product",
      title: "Product",
      mobile: "title",
      cell: (l) => (
        <>
          <span className="font-semibold">{l.sku}</span>
          <CellSub className="font-normal">
            <span className="text-body text-ink">{l.productName}</span>
          </CellSub>
          {shortSkus.has(l.sku) && l.pickedQuantity < l.orderedQuantity && (
            <span className="mt-1.5 block">
              <Flag family="waiting">Open shortage case</Flag>
            </span>
          )}
        </>
      ),
    },
    { key: "ordered", title: "Ordered", numeric: true, mobile: "hidden", cell: (l) => l.orderedQuantity },
    {
      key: "picked",
      title: "Picked",
      numeric: true,
      cell: (l) => (
        <span className="font-semibold">
          {l.pickedQuantity} of {l.orderedQuantity}
        </span>
      ),
    },
    {
      key: "left",
      title: "Still to pick",
      mobile: "aside",
      cell: (l) =>
        l.pickedQuantity >= l.orderedQuantity ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-done-fg">
            <CheckCircle2 aria-hidden="true" className="size-4" />
            All picked
          </span>
        ) : (
          <span className="whitespace-nowrap font-semibold tabular">{l.orderedQuantity - l.pickedQuantity} to pick</span>
        ),
    },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      mobileHidden: (l) => !(mineActive && l.pickedQuantity > 0),
      cell: (l) =>
        mineActive && l.pickedQuantity > 0 ? (
          <Button small blocked={Boolean(blockedByPending)} aria-label={`Reverse pick of ${l.sku} ${l.productName}`} onClick={() => setOpen({ kind: "reverse", line: l })} className="whitespace-nowrap">
            Reverse pick
          </Button>
        ) : (
          <span className="text-small text-ink-muted">{packed ? "Locked" : "-"}</span>
        ),
    },
  ];

  const caseMessage = openCases.length > 0 && (
    <div className="mb-5 grid gap-3 lg:mb-6">
      {openCases.map((c) => (
        <InlineMessage key={c.shortageCaseID} kind="information">
          <p>
            Shortage case {c.shortageCaseID} {c.caseStatus === "WAITING_RESTOCK" ? "waits for restock" : "waits for an Admin decision"}: {c.missingQuantity} of{" "}
            <span className="whitespace-nowrap">{c.sku}</span> {c.productName}.{" "}
            {c.caseStatus === "WAITING_RESTOCK" ? "Resolve it when the restocked units are on the shelf, then pick the rest." : "Pick the other items; packing waits for the decision."}
          </p>
          {c.caseStatus === "WAITING_RESTOCK" && mineActive && (
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              <Button small blocked={!connected.resolveShortage || Boolean(blockedByPending)} aria-describedby={!connected.resolveShortage ? `resolveReason-${c.shortageCaseID}` : undefined} onClick={() => setOpen({ kind: "resolve", caseID: c.shortageCaseID })}>
                Resolve after restock
              </Button>
              {!connected.resolveShortage && (
                <span id={`resolveReason-${c.shortageCaseID}`} className="text-small">
                  {NOT_CONNECTED}
                </span>
              )}
            </div>
          )}
        </InlineMessage>
      ))}
    </div>
  );

  const scanCard = (
    <Slip labelledBy="scanTitle">
      <SlipHeader title="Scan items" titleID="scanTitle" />
      <SlipBody className="flex flex-col gap-5">
        <ProgressCount id="taskProgress" done={picked} total={ordered} words="units picked" left={leftText} complete={packed ? "All units picked and packed" : "All units picked: confirm packing next"} />
        {nextLine && !packed && (
          <p className="-mt-2 text-body">
            <span className="text-ink-muted">Next item: </span>
            <span className="font-semibold">
              <span className="whitespace-nowrap">{nextLine.sku}</span> {nextLine.productName}
            </span>
            <span className="tabular text-ink-muted">, {nextLine.orderedQuantity - nextLine.pickedQuantity} to pick</span>
          </p>
        )}
        {!packed && (
        <ScanBox
          label="Product code"
          help={task.taskStatus === "PENDING" ? "Scan the QR code on the product, or type its SKU. The first accepted scan makes this order yours." : "Scan the QR code on the product, or type its SKU. Scan one unit at a time; Enter checks the code too."}
          onCheck={scan}
          answer={taskAnswer}
          answerAction={retryButton}
          focusOnOpen
          blockedReason={scanBlocked}
          inputRef={scanRef}
        />
        )}
        {!packed ? (
          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <Button level="main" icon={<PackageCheck aria-hidden="true" className="size-4" />} blocked={Boolean(packReason)} aria-describedby={packReason ? "packReason" : undefined} onClick={() => setOpen({ kind: "pack" })} className="w-full sm:w-auto sm:self-start">
              Confirm packing
            </Button>
            <p id="packReason" className="text-small text-ink-muted">
              {keepCodes(packReason ?? "Every line matches. Confirm packing when the package is closed.")}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <InlineMessage kind="success">Packing confirmed{task.confirmPackingTime ? ` at ${formatTime(task.confirmPackingTime)}` : ""}. The contents are locked.</InlineMessage>
            <MessagePlace message={taskAnswer} />
            {retryButton && <div>{retryButton}</div>}
            {!pending && nextOwn ? (
              <div>
                <ButtonLink to={`/warehouse/tasks/${encodeURIComponent(nextOwn.orderReference)}`} icon={<ArrowRight aria-hidden="true" className="size-4" />} className="[overflow-wrap:anywhere] max-sm:w-full">
                  Continue picking {nextOwn.orderReference}
                </ButtonLink>
              </div>
            ) : !pending && nextAvailable ? (
              <div>
                <ButtonLink to={`/warehouse/tasks/${encodeURIComponent(nextAvailable.orderReference)}`} icon={<ArrowRight aria-hidden="true" className="size-4" />} className="[overflow-wrap:anywhere] max-sm:w-full">
                  Start picking {nextAvailable.orderReference}
                </ButtonLink>
              </div>
            ) : null}
          </div>
        )}
      </SlipBody>
    </Slip>
  );

  const packingCard = (
    <Slip labelledBy="packingTitle" className="xl:sticky xl:top-[84px]">
      <SlipHeader title={packed ? "Package and pickup" : "Packing"} titleID="packingTitle" />
      <SlipBody className="flex flex-col gap-4">
        {!packed ? (
          <>
            <p className="text-small text-ink-muted">{connected.reportShortage && "Report missing or damaged stock for an Admin decision. "}The order QR identifies this order on the packing table.</p>
            <div className="flex flex-wrap gap-2">
              <Button icon={<TriangleAlert aria-hidden="true" className="size-4" />} blocked={Boolean(shortageReason)} aria-describedby={shortageReason ? "shortageReason" : undefined} onClick={() => setOpen({ kind: "shortage" })}>
                Report shortage
              </Button>
              <Button icon={<QrCode aria-hidden="true" className="size-4" />} onClick={() => setOpen({ kind: "qr", what: "order", payload: task.orderReference })}>
                Show order QR
              </Button>
            </div>
            {shortageReason && (
              <p id="shortageReason" className="-mt-2 text-small text-ink-muted">
                Report shortage: {shortageReason}
              </p>
            )}
          </>
        ) : (
          <>
            <Part title="Package label">
              <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
                <span translate="no" className="min-w-0 text-[20px] font-bold leading-7 [overflow-wrap:anywhere]">
                  {packageCode ?? (pkg.status === "error" ? "Could not load the package label." : "Loading…")}
                </span>
                {packageCode && (
                  <Button small icon={<QrCode aria-hidden="true" className="size-4" />} onClick={() => setOpen({ kind: "qr", what: "package", payload: packageCode })}>
                    Show package QR
                  </Button>
                )}
              </div>
            </Part>
            <Part title="Pickup list">
              <div className="flex flex-col gap-3 px-3.5 py-3">
                {list.status === "error" ? (
                  <>
                    <p className="text-small text-ink-muted">{list.message || "Could not load the pickup list."}</p>
                    {list.code !== 404 && <div><Button small onClick={list.reload}>Retry loading the pickup list</Button></div>}
                  </>
                ) : !list.data ? (
                  <p className="text-small text-ink-muted">Loading the pickup list…</p>
                ) : listId && listQR ? (
                  <>
                    <p>
                      {WAREHOUSE_LIVE ? <>On pickup list {listId}.</> : <>On <TextLink to={`/warehouse/pickup-lists/${listId}`}>pickup list {listId}</TextLink>. Open the list to see whether it was collected.</>}
                    </p>
                    <div>
                      <Button small icon={<QrCode aria-hidden="true" className="size-4" />} onClick={() => setOpen({ kind: "qr", what: "list", payload: listQR })}>
                        Show list QR
                      </Button>
                    </div>
                  </>
                ) : task.orderStatus === "READY_FOR_PICKUP" ? (
                  <>
                    <p className="text-small text-ink-muted">The package is ready for a pickup list.{!WAREHOUSE_LIVE && " To put several packages on one list, use Pickup lists."}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <Button level="main" busy={busy?.kind === "list" && !busy.retrying} busyText="Creating…" blocked={Boolean(blockedByPending)} onClick={() => sendList({ kind: "list", body: { requestId: newRequestId() } })}>
                        Create pickup list
                      </Button>
                      {!WAREHOUSE_LIVE && <TextLink to="/warehouse/pickup-lists">Open pickup lists</TextLink>}
                    </div>
                  </>
                ) : (
                  <p className="text-small text-ink-muted">No active pickup list. The package has left the warehouse or waits for a check.</p>
                )}
              </div>
            </Part>
            <div>
              <Button icon={<QrCode aria-hidden="true" className="size-4" />} onClick={() => setOpen({ kind: "qr", what: "order", payload: task.orderReference })}>
                Show order QR
              </Button>
            </div>
          </>
        )}
        {cases.length > 0 ? (
          <Part title="Shortage cases" count={cases.length}>
            <ul className="divide-y divide-line">
              {cases.map((c) => (
                <li key={c.shortageCaseID} className="flex flex-col gap-1.5 px-3.5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">Case {c.shortageCaseID}</span>
                    <StatusBadge look={waitingLook(c.caseStatus)} />
                  </div>
                  <p className="text-small text-ink-muted">
                    <span className="font-semibold tabular text-ink">
                      {c.missingQuantity} of {c.sku}
                    </span>
                    , reported by {c.reportedBy} at {formatTime(c.reportedTime)}
                    {c.note ? `: “${c.note}”` : "."}
                  </p>
                </li>
              ))}
            </ul>
          </Part>
        ) : task.hasOpenShortage ? (
          <Note>A shortage case of this order waits for an Admin decision.</Note>
        ) : null}
      </SlipBody>
    </Slip>
  );

  return (
    <>
      <PageHeader back={back} title={title} count={`${unitsWord(ordered)} in ${itemsWord(task.lineList.length)}. ${who}`} />

      {!WAREHOUSE_LIVE && task.reassigned && mineActive && (
        <InlineMessage kind="information" className="mb-5">
          This task was reassigned to you from {task.reassigned.from} by {task.reassigned.by} at {formatTime(task.reassigned.time)}. Check the items and the counts against the saved progress before you scan.{" "}
          <Flag family="closed">Reassigned</Flag>
        </InlineMessage>
      )}
      {caseMessage}

      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid min-w-0 gap-5 lg:gap-6">
          {scanCard}
          <Slip labelledBy="itemsTitle">
            <SlipHeader title="Items to pick" titleID="itemsTitle" count={task.lineList.length} />
            <DataTable
              columns={columns}
              rows={lines}
              rowKey={(l) => (flash && flash.id === l.orderItemID ? `${l.orderItemID}-${flash.n}` : String(l.orderItemID))}
              rowProps={(l) => ({ className: flash && flash.id === l.orderItemID ? "lms-decided-row" : undefined })}
              label="Items to pick"
              cardsUntil="xl"
            />
          </Slip>
          {lastScans.length > 0 && (
            <Slip labelledBy="lastScansTitle">
              <SlipHeader title="Last scans" titleID="lastScansTitle" count={lastScans.length} />
              <LastScans rows={lastScans} framed={false} />
            </Slip>
          )}
        </div>
        {packingCard}
      </div>

      {open?.kind === "reverse" && (
        <ReversePickDialog
          line={open.line}
          onClose={() => setOpen(null)}
          onReverse={async (pickedQuantity, reason) => {
            const result = await sendReversal({
              kind: "reverse",
              orderItemID: open.line.orderItemID,
              sku: open.line.sku,
              body: { pickedQuantity, reason, requestId: newRequestId() },
            });
            if (!result) {
              setOpen(null);
              afterClose(focusRetry);
            }
            return result;
          }}
          onDone={(message) => {
            setOpen(null);
            setFlash((f) => ({ id: open.line.orderItemID, n: (f?.n ?? 0) + 1 }));
            afterClose(() => toast.show("success", message));
          }}
        />
      )}

      {open?.kind === "pack" && (
        <ConfirmDialog
          title={<span className="[overflow-wrap:anywhere]">Confirm packing of order {reference}?</span>}
          confirmLabel="Confirm packing"
          busyLabel="Confirming…"
          onClose={() => setOpen(null)}
          onConfirm={async () => {
            const result = await runChange({ kind: "pack", body: null }, () => confirmPacking(reference));
            if (result) return result;
            afterClose(focusRetry);
            return ok<ScanAnswerData>("");
          }}
          onSuccess={(result) => {
            setOpen(null);
            if (result.message) {
              setAnswer(null);
              afterClose(() => toast.show("success", `${result.message} The package waits for a pickup list.`));
            }
          }}
        >
          <p>All {unitsWord(ordered)} of this order are picked. Confirm only when the package is closed.</p>
          <FactList
            facts={[
              ["Order", "Becomes Ready for pickup"],
              ["Package", "A package and its label are made; it waits in the warehouse for a pickup list"],
              ["Picked counts", "Locked: a scan can no longer be reversed"],
            ]}
          />
        </ConfirmDialog>
      )}

      {open?.kind === "shortage" && (
        <ReportShortageDialog
          reference={reference}
          lines={task.lineList}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null);
            afterClose(() => toast.show("success", message));
          }}
        />
      )}

      {open?.kind === "resolve" && (
        <ConfirmDialog
          title={`Resolve shortage case ${open.caseID}?`}
          confirmLabel="Resolve after restock"
          busyLabel="Resolving…"
          onClose={() => setOpen(null)}
          onConfirm={() => resolveShortage(reference, open.caseID)}
          onSuccess={(result) => {
            setOpen(null);
            afterClose(() => toast.show("success", result.message));
          }}
        >
          <p>Do this only when the restocked units are on the shelf. Picking of this item can then go on, and packing is no longer blocked by the case.</p>
        </ConfirmDialog>
      )}

      {open?.kind === "qr" && (
        <div className="[&_h2]:[overflow-wrap:anywhere] [&_.lms-print-area_p]:[overflow-wrap:anywhere]">
          <QRWindow
            heading={open.what === "order" ? `Order QR of ${reference}` : open.what === "package" ? `Package QR of ${reference}` : `Pickup list QR of ${reference}`}
            payload={open.payload}
            title={open.what === "order" ? `Order ${reference}` : open.what === "package" ? open.payload : `Pickup list ${listId ?? ""}`}
            caption={open.what === "order" ? plural(ordered, "unit") : open.what === "package" ? `Package of order ${reference}` : "Claimed by one Delivery Worker"}
            note={open.what === "package" ? "The Delivery Worker scans this label to collect the package." : open.what === "list" ? "The Delivery Worker scans this code to claim the list." : "The QR code holds exactly the order reference."}
            onClose={() => setOpen(null)}
          />
        </div>
      )}
    </>
  );
}
