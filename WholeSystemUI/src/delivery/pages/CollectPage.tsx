// Collect (work page, MASTER 11.1, 12.14 and 19.4; CHANGE_PLAN.md 4.6): the packages at the warehouse that are assigned to the worker, by the
// large number on their labels. Each scan collects one; its row keeps its place and gets a tick. On a phone the numbers come first and the
// camera stands at the thumb. With a mouse the scan field comes first, because a hardware scanner types into it.

import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, RefreshCw } from "lucide-react";
import { AllClear, Button, ButtonLink, CellSub, Empty, Flag, InlineMessage, MessagePlace, Note, PageHeader, Slip, SlipBody, SlipHeader, TextLink, TimeText } from "../../shared/components/ui";
import { CameraScanWindow } from "../../shared/components/CameraScanWindow";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { ProgressCount } from "../../shared/components/ProgressCount";
import { ScanBox, type ScanAnswer } from "../../shared/components/ScanBox";
import { useWideTables, useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { now } from "../../shared/lib/clock";
import { formatAge, plural } from "../../shared/lib/format";
import { collectPackage, readWorkspace } from "../api/delivery";
import type { Workspace } from "../api/types";
import { ActionBar } from "../components/ActionBar";
import { LostAnswer } from "../components/LostAnswer";
import { OrderCode } from "../components/OrderCode";
import { PackageNumbers } from "../components/PackageNumbers";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { usePendingChange, useWaitingChange } from "../lib/usePendingChange";
import { useTouchScreen } from "../lib/useTouch";
import { COLLECT_UNAVAILABLE, collectionOf, isMoved, normaliseCode } from "../lib/words";

interface Row {
  id: string;
  orderReference: string;
  itemCount: number;
  flag: string | null;
  readyAt: number | null;
  collectedAt: number | null;
}

function rowsOf(workspace: Workspace): Row[] {
  const { waiting, collected } = collectionOf(workspace);
  return [
    ...waiting.map((p) => ({ id: p.id, orderReference: p.orderReference, itemCount: p.itemCount, flag: p.isRedelivery ? "Redelivery" : null, readyAt: p.readyAt, collectedAt: null })),
    ...collected.map((t) => ({ id: t.id, orderReference: t.orderReference, itemCount: t.products.reduce((sum, p) => sum + p.quantity, 0), flag: isMoved(t) ? "Reassigned" : null, readyAt: null, collectedAt: t.collectedAt })),
  ];
}

/** What to do with the box in the hand after each refusal. The server's own words come first. */
const NEXT_STEP: Record<string, string> = {
  DELIVERY_PACKAGE_NOT_FOUND: "Check the label and scan again.",
  DELIVERY_PACKAGE_COLLECTED: "Scan the next one.",
  DELIVERY_PACKAGE_NOT_YOURS: "Leave it on the shelf.",
  DELIVERY_PACKAGE_NOT_READY: "Leave it there and tell a Warehouse Worker.",
};

export function CollectPage() {
  const workspace = useDeliveryWorkspace();
  const wide = useWideTables();
  const isTable = useWideWorkTables();
  const touch = useTouchScreen();
  const change = usePendingChange("collect");
  const { pending } = useWaitingChange();
  const [answer, setAnswer] = useState<ScanAnswer | null>(null);
  const [camera, setCamera] = useState(false);
  const [latest, setLatest] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const typeRef = useRef<HTMLDivElement>(null);
  const countRef = useRef<HTMLDivElement>(null);
  const places = useRef(new Map<string, number>());

  // On a phone the answer to a typed code would stand under the bar at the thumb.
  useEffect(() => {
    if (answer && !camera) typeRef.current?.scrollIntoView({ block: "nearest" });
    // Only when there is a new answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer]);

  // The bar with the retry stands under a phone's open keyboard.
  useEffect(() => {
    if (pending && !wide) fieldRef.current?.blur();
  }, [pending, wide]);

  // The scan box goes away with the last package, so the keyboard goes on at the result.
  const isDone = workspace.data?.toCollect.length === 0 && latest !== null && !camera;
  useEffect(() => {
    if (isDone && document.activeElement === document.body) countRef.current?.focus();
  }, [isDone]);

  if (workspace.status === "loading") return <PageLoading title="Collect" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Collect" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const rows = rowsOf(ws);
  for (const row of rows) if (!places.current.has(row.id)) places.current.set(row.id, places.current.size);
  rows.sort((a, b) => places.current.get(a.id)! - places.current.get(b.id)!);
  const waiting = ws.toCollect.length;
  const total = rows.length;
  const blocked = !ws.capabilities.pickup ? COLLECT_UNAVAILABLE : pending ? "Retry the last change first." : undefined;

  const check = async (raw: string, withCamera = false) => {
    if (blocked) return;
    const code = normaliseCode(raw);
    const known = ws.toCollect.find((p) => p.id === code || p.qrCode === code);
    await change.run({
      what: known ? `package ${known.id}` : "this package",
      retryLabel: "Retry the same scan",
      send: (requestId) => collectPackage(code, requestId),
      after: async (result) => {
        if (withCamera) navigator.vibrate?.(result.ok ? 60 : [60, 80, 60]);
        if (!result.ok) {
          setAnswer({ kind: "error", text: `${result.message} ${NEXT_STEP[result.code ?? ""] ?? ""}`.trim() });
          return;
        }
        setLatest(result.data?.packageId ?? null);
        const fresh = (await readWorkspace()).data ?? ws;
        const { waiting: left, collected } = collectionOf(fresh);
        setAnswer({ kind: "success", text: left.length > 0 ? `${result.message} ${collected.length} of ${collected.length + left.length} collected.` : result.message });
      },
    });
  };

  // The answer to the last scan stands here, because the scan box is gone by then.
  const progress = (
    <div ref={countRef} tabIndex={-1} className="rounded-control">
      <ProgressCount id="collectProgress" done={total - waiting} total={total} words="packages collected" left={`${waiting} still to collect`} complete="Every package is collected" />
      <MessagePlace message={waiting === 0 ? answer : null} className="[&>*]:mt-4" />
    </div>
  );
  const lost = pending && <LostAnswer />;
  const leads = touch || !wide;
  const cameraButton = (
    <Button level={leads ? "main" : "secondary"} className={leads ? "w-full" : "self-start"} icon={<Camera aria-hidden="true" className="size-4" />} onClick={() => setCamera(true)} blocked={Boolean(blocked)}>
      Scan with camera
    </Button>
  );
  const next = (
    <ButtonLink level="main" to="/delivery/deliveries" className="max-md:w-full md:self-start">
      Open my deliveries
    </ButtonLink>
  );
  const scanBox = (
    <ScanBox
      id="packageCode"
      label="Package ID or QR"
      help="Type the large number on the label, or scan its QR."
      example={`e.g. ${ws.toCollect[0]?.id ?? "236"}`}
      keypad="numeric"
      inputRef={fieldRef}
      focusOnOpen={!touch}
      onCheck={check}
      answer={blocked ? null : answer}
      blockedReason={blocked}
    />
  );

  const columns: Column<Row>[] = [
    {
      key: "package",
      title: "Package ID",
      mobile: "title",
      cell: (r) => (
        <>
          <span className="block text-[28px] font-bold leading-8 tabular">
            <span className="sr-only">Package </span>
            {r.id}
          </span>
          <CellSub className="font-normal">
            <span>
              Order <OrderCode reference={`${r.orderReference},`} />{" "}
              <TextLink to={`/delivery/deliveries/${r.orderReference}`} aria-label={`${plural(r.itemCount, "item")} in package ${r.id}`} className="min-w-10">
                {plural(r.itemCount, "item")}
              </TextLink>
            </span>
          </CellSub>
          {!isTable && r.readyAt !== null && (
            <CellSub className="font-normal">
              Waiting since <TimeText time={r.readyAt} />
            </CellSub>
          )}
        </>
      ),
    },
    {
      key: "state",
      title: "State",
      mobile: "aside",
      cell: (r) => (
        <div className="flex flex-col items-end gap-2 xl:items-start">
          {r.collectedAt !== null ? (
            <span className="flex items-center gap-1.5 text-label font-semibold text-done-fg">
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
              Collected
            </span>
          ) : (
            isTable && "To collect"
          )}
          {r.flag && <Flag family="closed">{r.flag}</Flag>}
        </div>
      ),
    },
    {
      key: "since",
      title: "Waiting since",
      mobile: "hidden",
      cell: (r) =>
        r.readyAt === null ? (
          <Empty />
        ) : (
          <>
            <TimeText time={r.readyAt} />
            <CellSub>{formatAge(r.readyAt, now())}</CellSub>
          </>
        ),
    },
  ];

  const packages = (
    <Slip labelledBy="packagesTitle">
      {wide ? (
        <SlipHeader title="Your packages" titleID="packagesTitle" count={total} />
      ) : (
        <SlipBody className="border-b border-line">
          <h2 id="packagesTitle" className="sr-only">
            Your packages
          </h2>
          {progress}
        </SlipBody>
      )}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => (r.id === latest ? `${r.id}-collected` : r.id)}
        rowProps={(r) => ({ className: r.id === latest ? "lms-decided-row" : undefined })}
        label="Your packages"
        cardsUntil="xl"
        cardColumns={2}
      />
      {waiting > 0 && (
        <SlipBody className="border-t border-line">
          <Note>Leave a damaged package on the shelf and tell a Warehouse Worker.</Note>
        </SlipBody>
      )}
    </Slip>
  );

  return (
    <>
      <PageHeader
        title="Collect"
        count={waiting === 0 ? "No package waits for you at the warehouse." : `${plural(waiting, "package")} ${waiting === 1 ? "waits" : "wait"} for you at the warehouse.`}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={workspace.reload}>
            Refresh
          </Button>
        }
      />

      {total === 0 ? (
        <Slip>
          {lost && <SlipBody>{lost}</SlipBody>}
          <AllClear title="All clear">No package is assigned to you. A new one appears here as soon as it is packed.</AllClear>
        </Slip>
      ) : wide ? (
        <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <Slip labelledBy="scanTitle" className="xl:sticky xl:top-[84px]">
            <SlipHeader title="Scan" titleID="scanTitle" />
            <SlipBody className="flex flex-col gap-5">
              {progress}
              {lost}
              {waiting > 0 ? (
                <>
                  {touch && cameraButton}
                  {scanBox}
                  {!touch && cameraButton}
                </>
              ) : (
                next
              )}
            </SlipBody>
          </Slip>
          {packages}
        </div>
      ) : (
        <div className="grid gap-5">
          {packages}
          {waiting > 0 && (
            <Slip labelledBy="typeTitle">
              <SlipHeader title="Type a package ID" titleID="typeTitle" />
              <SlipBody>
                <div ref={typeRef}>{scanBox}</div>
              </SlipBody>
            </Slip>
          )}
          <ActionBar>{waiting > 0 ? cameraButton : next}</ActionBar>
        </div>
      )}

      {camera && (
        <CameraScanWindow
          title="Scan the package labels"
          hint={waiting > 0 ? "Point the camera at each package label in turn." : "Every package is collected."}
          field={() => fieldRef.current}
          onClose={() => setCamera(false)}
          onCode={(code) => check(code, true)}
          status={
            <div className="flex flex-col gap-3">
              {lost || (answer && <InlineMessage kind={answer.kind}>{answer.text}</InlineMessage>)}
              {waiting > 0 && (
                <div>
                  <p className="text-label font-semibold">Still to collect</p>
                  <PackageNumbers ids={ws.toCollect.map((p) => p.id)} />
                </div>
              )}
            </div>
          }
        />
      )}
    </>
  );
}
