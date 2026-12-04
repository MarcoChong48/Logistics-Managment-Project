// Picking task (detail page with the scan box, MASTER 11.3, 12.14 and 19.3). Its one job: scan every unit, then confirm packing. Built
// for a tablet or handheld scanner held at arm's length (Step C): the Scan card holds the progress count (the page's hero), the next
// item, the scan box and "Confirm packing" together; the items follow directly, unfinished lines first; the last scans come after them.
// After packing the page shows the package label (PackedOrder). Retries keep their request ID when the answer did not arrive.

import { useMemo, useRef, useState } from "react";
import { useParams } from "react-router";
import { ArrowRight, CheckCircle2, PackageCheck, QrCode } from "lucide-react";
import { ChangedByAdmin, isOver } from "../../shared/components/ChangedByAdmin";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { LastScans, SCAN_MAX_LENGTH, ScanBox, type ScanAnswer, type ScanRow } from "../../shared/components/ScanBox";
import { ProgressCount } from "../../shared/components/ProgressCount";
import { QRWindow } from "../../shared/components/QRLabel";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { useToast } from "../../shared/components/Toast";
import { BackLink, Button, ButtonLink, CellSub, FactList, Flag, InlineMessage, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { formatClock, formatTime, plural } from "../../shared/lib/format";
import { displayCode, hidePrivateValue } from "../../shared/lib/privacy";
import { ok, type ActionResult } from "../../shared/lib/result";
import { WAREHOUSE_LIVE } from "../../shared/liveMode";
import { confirmPacking, lowerPickedQuantity, readActivity, readAvailableOrders, readMyOrders, readPickingTask, recordScan } from "../api/warehouse";
import type { OrderList, ScanAnswerData, TaskLine, WarehouseResourceId } from "../api/types";
import { codeFromText, itemsWord, newRequestId, scanAnswerText, totals, unitsWord } from "../lib/words";
import { RETRY_WORDS, awaitsRetry, usePendingChange, type PendingChange } from "../lib/usePendingChange";
import { keepCodes } from "../lib/keepCodes";
import { CancelPicking } from "../components/CancelPicking";
import { currentTaskOf } from "../components/CurrentTask";
import { PackedOrder } from "../components/PackedOrder";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { ReversePickDialog } from "../components/ReversePickDialog";

type Open = { kind: "reverse"; line: TaskLine } | { kind: "pack" } | { kind: "qr" } | null;

const lostText = (change: PendingChange) => {
  switch (change.kind) {
    case "scan":
      return `The answer did not arrive, so it is not known whether ${hidePrivateValue(displayCode(change.body.scannedIdentifier))} was recorded. Retry the same scan to find out.`;
    case "reverse":
      return `The answer did not arrive, so it is not known whether the reversal${change.sku ? ` of ${change.sku}` : ""} was recorded. Retry it to find out.`;
    default:
      return "The answer did not arrive, so it is not known whether packing was confirmed. Retry packing to find out.";
  }
};

/** A typed SKU in small letters is the same product (the backend compares the stored capitals exactly, PO-09). */
const normalCode = (code: string) => (/^(sku|test)-/i.test(code) ? code.toUpperCase() : code);

const none = <T,>(data: T) => Promise.resolve(ok("", data));

/** "Packing confirmed for order ORD-10251. dl_driver_01 collects package 238." */
function packedText(result: ActionResult<ScanAnswerData>): string {
  const p = result.data?.task.packing;
  if (!p) return result.message;
  return `${result.message} ${p.assignedDeliveryWorker ? `${p.assignedDeliveryWorker} collects package ${p.packageID}.` : `Package ${p.packageID} waits for a Delivery Worker.`}`;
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
  const finished = task?.taskStatus === "PACKED" || task?.taskStatus === "FAILED";
  const mine = useLoad(() => (finished ? readMyOrders() : none<OrderList | null>(null)), [finished]);
  const available = useLoad(() => (finished ? readAvailableOrders() : none<OrderList | null>(null)), [finished]);
  const [answer, setAnswer] = useState<ScanAnswer | null>(null);
  const [over, setOver] = useState<string | null>(null);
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
      <span className="[overflow-wrap:anywhere]">
        {finished ? "Order" : "Picking task"} {reference}
      </span>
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
          sentence={loaded.code === 404 ? "Check the order reference, or open the order from a list." : "You can still look the order up."}
          action={loaded.code === 404 ? { to: "/warehouse/available", label: "Open available orders" } : { to: `/warehouse/history/${encodeURIComponent(reference)}`, label: `Open order ${reference}` }}
        />
      );
    return <LoadFailed title={`Picking task ${reference}`} back={back} message={loaded.message} onRetry={loaded.reload} />;
  }

  const { ordered, picked, left } = totals(task.lineList);
  const mineActive = task.isMine && task.taskStatus === "IN_PROGRESS";
  const retryAvailable = pending && (!busy || busy.retrying) ? pending : null;
  const blockedByPending = retryAvailable ? "Retry the last change first." : busy ? "Wait for the current change to finish." : null;
  const lines = [...task.lineList].sort((a, b) => Number(a.pickedQuantity >= a.orderedQuantity) - Number(b.pickedQuantity >= b.orderedQuantity));
  const nextLine = lines.find((l) => l.pickedQuantity < l.orderedQuantity) ?? null;

  const show = (data: ScanAnswerData | undefined, code: string) => {
    if (!data) return;
    const line = data.task.lineList.find((l) => l.sku === code);
    if (data.result === "ACCEPTED" && line) setFlash((f) => ({ id: line.orderItemID, n: (f?.n ?? 0) + 1 }));
    setAnswer({ kind: data.result === "ACCEPTED" ? "success" : "error", text: keepCodes(scanAnswerText(data.result, code, data.task)) });
  };

  const focusRetry = () => {
    window.requestAnimationFrame(() => retryRef.current?.focus());
  };

  /** An Admin changed the order meanwhile: the page says so and shows what is true now. */
  const showOver = (message: string) => {
    setOpen(null);
    setAnswer(null);
    setOver(message);
    loaded.reload();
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
      if (isOver(result.code)) afterClose(() => showOver(result.message));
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
    } else {
      const result = await runChange(change, () => confirmPacking(reference));
      if (!result) return focusRetry();
      setAnswer(result.ok ? null : { kind: "error", text: result.message });
      if (result.ok) toast.show("success", packedText(result));
    }
  };

  // ----- why the scan box or a button cannot be used now
  const scanBlocked = (busy?.kind === "scan" && !busy.retrying ? null : blockedByPending) ?? (!task.canScan ? `This task is not open for picking. It is assigned to ${task.assignedUsername ?? "another worker"}.` : null);
  const packReason =
    blockedByPending ??
    (task.canConfirmPacking ? null
      : task.taskStatus === "PENDING" ? "Scan the first unit to start picking."
      : !mineActive ? `This task is assigned to ${task.assignedUsername ?? "another worker"}.`
      : task.hasOpenShortage ? "Packing waits for the Admin’s decision on a shortage case."
      : left > 0 ? `Pick all ${unitsWord(ordered)} first. ${unitsWord(left)} still to pick.`
      : "Packing is unavailable for this task.");
  const taskAnswer: ScanAnswer | null = retryAvailable ? { kind: "error", text: keepCodes(lostText(retryAvailable)) } : answer;
  const retryButton = retryAvailable && <Button ref={retryRef} busy={busy?.retrying} busyText="Retrying…" onClick={retry}>{RETRY_WORDS[retryAvailable.kind]}</Button>;

  const who = {
    PENDING: "Nobody has started it yet.",
    IN_PROGRESS: task.isMine ? `Yours since ${task.startTime ? formatClock(task.startTime) : "today"}.` : `Picked by ${task.assignedUsername}.`,
    PACKED: `Packed by ${task.isMine ? "you" : task.assignedUsername}${task.confirmPackingTime ? ` at ${formatClock(task.confirmPackingTime)}` : ""}.`,
    FAILED: "Picking was cancelled.",
  }[task.taskStatus];

  // After packing, the next step of the worker: the next own task, else the oldest available order.
  const nextOwn = currentTaskOf((mine.data?.orderRowList ?? []).filter((r) => r.orderReference !== reference));
  const next = nextOwn ?? available.data?.orderRowList[0] ?? null;
  const packedToday = (activity.data?.activityRowList ?? []).filter((r) => r.kind === "PACKED").length;
  const nextCard = next && (
    <Slip labelledBy="nextOrderTitle">
      <SlipHeader title="Next order" titleID="nextOrderTitle" />
      <SlipBody className="flex flex-col items-start gap-3">
        {packedToday > 0 && (
          <p>
            <span className="font-bold tabular">{packedToday}</span> {packedToday === 1 ? "order" : "orders"} packed today.
          </p>
        )}
        <ButtonLink to={`/warehouse/tasks/${encodeURIComponent(next.orderReference)}`} icon={<ArrowRight aria-hidden="true" className="size-4" />} className="[overflow-wrap:anywhere] max-sm:w-full">
          {nextOwn ? "Continue" : "Start"} picking {next.orderReference}
        </ButtonLink>
      </SlipBody>
    </Slip>
  );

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
          <span className="text-small text-ink-muted">-</span>
        ),
    },
  ];

  const scanCard = (
    <Slip labelledBy="scanTitle">
      <SlipHeader title="Scan items" titleID="scanTitle" />
      <SlipBody className="flex flex-col gap-5">
        <ProgressCount id="taskProgress" done={picked} total={ordered} words="units picked" left={`${unitsWord(left)} still to pick`} complete="All units picked: confirm packing next" />
        {nextLine && (
          <p className="-mt-2 text-body">
            <span className="text-ink-muted">Next item: </span>
            <span className="font-semibold">
              <span className="whitespace-nowrap">{nextLine.sku}</span> {nextLine.productName}
            </span>
            <span className="tabular text-ink-muted">, {nextLine.orderedQuantity - nextLine.pickedQuantity} to pick</span>
          </p>
        )}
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
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <Button level="main" icon={<PackageCheck aria-hidden="true" className="size-4" />} blocked={Boolean(packReason)} aria-describedby={packReason ? "packReason" : undefined} onClick={() => setOpen({ kind: "pack" })} className="w-full sm:w-auto sm:self-start">
            Confirm packing
          </Button>
          <p id="packReason" className="text-small text-ink-muted">
            {packReason ?? "Every line matches. Confirm packing when the package is closed."}
          </p>
        </div>
      </SlipBody>
    </Slip>
  );

  return (
    <>
      <PageHeader back={back} title={title} count={`${unitsWord(ordered)} in ${itemsWord(task.lineList.length)}. ${who}`} />
      {over && <ChangedByAdmin message={over} to="/warehouse/tasks" label="Open my orders" />}

      {finished ? (
        <PackedOrder task={task} aside={nextCard} onOver={showOver} />
      ) : (
        <>
          {task.reassigned && mineActive && (
            <InlineMessage kind="information" className="mb-5">
              This task was reassigned to you from {task.reassigned.from} by {task.reassigned.by} at {formatTime(task.reassigned.time)}. Check the items and the counts against the saved progress before you scan.{" "}
              <Flag family="closed">Reassigned</Flag>
            </InlineMessage>
          )}
          {task.hasOpenShortage && (
            <InlineMessage kind="information" className="mb-5 lg:mb-6">
              A shortage case of this order waits for an Admin. Pick the other items; packing waits for the decision.
            </InlineMessage>
          )}
          <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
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
            <div className="grid min-w-0 gap-5 lg:gap-6">
              <Slip labelledBy="orderQRTitle">
                <SlipHeader title="Packing table" titleID="orderQRTitle" />
                <SlipBody className="flex flex-col items-start gap-3">
                  <p>The order QR names this order on the packing table.</p>
                  <Button icon={<QrCode aria-hidden="true" className="size-4" />} onClick={() => setOpen({ kind: "qr" })} className="max-sm:w-full">
                    Show order QR
                  </Button>
                </SlipBody>
              </Slip>
              {task.canCancelPicking && <CancelPicking task={task} blockedReason={blockedByPending} onOver={showOver} />}
            </div>
          </div>
        </>
      )}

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
            if (!result.message) return;
            setAnswer(null);
            afterClose(() => toast.show("success", packedText(result)));
          }}
        >
          <p>All {unitsWord(ordered)} of this order are picked. Confirm only when the package is closed.</p>
          <FactList
            facts={[
              ["Order", "Becomes Ready for pickup"],
              ["Package", "Gets its package ID and label, and a Delivery Worker who collects it"],
              ["Picked counts", "Locked: a scan can no longer be reversed"],
            ]}
          />
        </ConfirmDialog>
      )}

      {open?.kind === "qr" && <QRWindow heading={`Order QR of ${reference}`} payload={reference} title={`Order ${reference}`} caption={plural(ordered, "unit")} note="The QR code holds exactly the order reference." onClose={() => setOpen(null)} />}
    </>
  );
}
