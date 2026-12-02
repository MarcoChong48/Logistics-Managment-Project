// Pickup list (detail page with the scan box, MASTER 11.3, 12.14 and 19.4): collect each package of a claimed list by
// scanning its label, record a package that cannot be collected, and close the list. On a touch screen "Scan with
// camera" leads and keeps the camera open for every package; "Close list" is the page's main button once nothing is
// left to scan. A list that waits for its claim is claimed here with its QR.

import { useRef, useState } from "react";
import { useParams } from "react-router";
import { Camera } from "lucide-react";
import { BackLink, Button, CellMain, CellSub, Flag, InlineMessage, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TextLink } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { LastScans, ScanBox, type ScanAnswer, type ScanRow } from "../../shared/components/ScanBox";
import { CameraScanWindow } from "../../shared/components/CameraScanWindow";
import { ProgressCount } from "../../shared/components/ProgressCount";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { formatTime } from "../../shared/lib/format";
import { now } from "../../shared/lib/clock";
import { keepCodes } from "../../shared/lib/keepCodes";
import { collectPackage, readWorkspace } from "../api/delivery";
import type { ListPackage, PickupListView } from "../api/types";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { LostAnswer } from "../components/LostAnswer";
import { CannotCollectDialog, CloseListDialog } from "../components/Dialogs";
import { collectedOn, displayDeliveryCode, itemLines, listLook, listName, normaliseCode, PICKUP_UNAVAILABLE, PROBLEM_WORDS, waitingOn } from "../lib/words";
import { usePendingChange } from "../lib/usePendingChange";
import { useTouchScreen } from "../lib/useTouch";
import { ClaimBox } from "../components/ClaimBox";

const scansByList = new Map<string, ScanRow[]>();

const OUTCOME_ORDER: Record<string, number> = { PENDING: 0, CANNOT_COLLECT: 1, COLLECTED: 2, RELEASED: 3 };

export function PickupListPage() {
  const { id = "" } = useParams();
  const workspace = useDeliveryWorkspace();
  const change = usePendingChange(`list:${id}`);
  const [answer, setAnswer] = useState<ScanAnswer | null>(null);
  const [scans, setScans] = useState<ScanRow[]>(() => scansByList.get(id) ?? []);
  const [camera, setCamera] = useState(false);
  const [problem, setProblem] = useState<ListPackage | null>(null);
  const [closing, setClosing] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const touch = useTouchScreen();
  const back = <BackLink to="/delivery/pickup">Back to pickup</BackLink>;

  if (workspace.status === "loading") return <PageLoading title={listName(id)} back={back} />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title={listName(id)} message={workspace.message} onRetry={workspace.reload} back={back} />;
  const list = workspace.data.pickupLists.find((l) => l.id === id);
  if (!list)
    return <Refused title={listName(id)} back={back} message="This pickup list is not one of yours." sentence="Only the lists assigned to you or claimed by you open here." action={{ to: "/delivery/pickup", label: "Back to pickup" }} />;

  const total = list.packages.length;
  const collected = collectedOn(list);
  const waiting = waitingOn(list);
  const problems = list.packages.filter((p) => p.collectionOutcome === "CANNOT_COLLECT").length;
  const claimed = list.status === "CLAIMED";
  const pickupEnabled = workspace.data.capabilities.pickup;
  const blocked = !pickupEnabled ? PICKUP_UNAVAILABLE : change.pending ? "Retry the last change first." : null;

  const addScan = (code: string, result: ScanRow["result"]) => {
    const next = [{ key: `${now()}-${Math.random()}`, time: now(), code: displayDeliveryCode(code).toUpperCase(), result }, ...scans].slice(0, 5);
    scansByList.set(id, next);
    setScans(next);
  };

  const check = async (raw: string) => {
    if (blocked) return;
    const normalized = normaliseCode(raw);
    const code = list.packages.find((pkg) => pkg.qrCode.toLowerCase() === normalized.toLowerCase())?.qrCode ?? normalized;
    const shown = displayDeliveryCode(code);
    await change.run({
      what: `package ${shown}`,
      retryLabel: "Retry the same scan",
      send: (requestId) => collectPackage(list.id, code, requestId),
      after: async (result) => {
        addScan(code, result.ok ? "ACCEPTED" : "REJECTED");
        if (result.ok) {
          const fresh = (await readWorkspace()).data?.pickupLists.find((l) => l.id === list.id) as PickupListView | undefined;
          const pkg = fresh?.packages.find((p) => p.qrCode === code);
          const done = fresh ? collectedOn(fresh) : collected + 1;
          const left = fresh ? waitingOn(fresh) : waiting - 1;
          setAnswer({
            kind: "success",
            text: keepCodes(`Collected ${code}${pkg ? ` for order ${pkg.orderReference}` : ""}. ${done} of ${total} collected.${left > 0 ? ` ${left} still to collect.` : ""}`),
          });
        } else if (result.status === 404) setAnswer({ kind: "error", text: keepCodes(`${shown} is not on ${listName(list.id).toLowerCase()}. Put it back and scan the next package.`) });
        else if (result.message === "This package has already been handled on this list.") setAnswer({ kind: "error", text: keepCodes(`${shown} was already handled on this list. Scan the next package.`) });
        else if (result.message === "This package is not ready for pickup.") setAnswer({ kind: "error", text: keepCodes(`${shown} is not ready for pickup. Leave it with the warehouse and tell a Warehouse Worker.`) });
        else if (result.status === 403) setAnswer({ kind: "error", text: "This pickup list is not yours. Ask the warehouse which list is yours." });
        else setAnswer({ kind: "error", text: result.message });
      },
    });
  };

  const rows = list.packages.slice().sort((a, b) => OUTCOME_ORDER[a.collectionOutcome] - OUTCOME_ORDER[b.collectionOutcome] || a.qrCode.localeCompare(b.qrCode));
  const columns: Column<ListPackage>[] = [
    {
      key: "package",
      title: "Package",
      mobile: "title",
      className: "min-w-[170px]",
      cell: (p) => (
        <>
          <CellMain>
            <span className="whitespace-nowrap">{p.qrCode}</span>
            {p.status === "READY_FOR_REDELIVERY" && <Flag family="closed">Redelivery</Flag>}
          </CellMain>
          <CellSub>
            Order <span className="whitespace-nowrap">{p.orderReference}</span>
          </CellSub>
          {p.cannotCollectReason && (
            <CellSub className="font-normal text-ink">
              {PROBLEM_WORDS[p.cannotCollectReason]}.{p.holdReason ? " On hold until the warehouse settles it." : ""}
            </CellSub>
          )}
        </>
      ),
    },
    { key: "state", title: "State", mobile: "aside", cell: (p) => <StatusBadge word={p.collectionOutcome} /> },
    {
      key: "contents",
      title: "Contents",
      mobile: "wide",
      cell: (p) => (
        <ul className="space-y-0.5 font-normal">
          {itemLines(p.itemSummary).map((line, index) => (
            <li key={index} className="tabular text-pretty">
              {line}
            </li>
          ))}
        </ul>
      ),
    },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      mobileHidden: (p) => !(claimed && p.collectionOutcome === "PENDING"),
      cell: (p) =>
        claimed && p.collectionOutcome === "PENDING" ? (
          <Button small onClick={() => setProblem(p)} blocked={Boolean(blocked)} aria-label={`Report problem with package ${p.qrCode}`}>
            Report problem
          </Button>
        ) : (
          <span className="text-ink-muted">-</span>
        ),
    },
  ];

  // The Actions column only while a package can still be reported.
  const shownColumns = claimed && waiting > 0 ? columns : columns.filter((c) => c.key !== "actions");

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <span>{listName(list.id)}</span>
            <StatusBadge look={listLook(list.status)} />
            {list.stale && <Flag family="waiting">No scan for 30 min</Flag>}
          </>
        }
        count={list.status === "OPEN" ? `Assigned to you, made ${formatTime(list.createdAt)}.` : `Made ${formatTime(list.createdAt)}, claimed ${formatTime(list.claimedAt)}.`}
      />

      {!claimed && change.pending && <LostAnswer pending={change.pending} onRetry={change.retry} />}

      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Slip labelledBy="collectTitle">
          <SlipHeader title={claimed ? "Collect packages" : list.status === "OPEN" ? "Claim this list first" : "This list is closed"} titleID="collectTitle" />
          <SlipBody className="flex flex-col gap-5">
            {list.status !== "OPEN" && (
              <ProgressCount
                id="listProgress"
                done={collected}
                total={total}
                words="packages collected"
                left={waiting > 0 ? `${waiting} still to collect` : problems > 0 ? `${problems === 1 ? "1 package" : `${problems} packages`} could not be collected` : claimed ? "Nothing left to scan" : "The list is closed"}
                complete="Every package is collected"
              />
            )}
            {list.status === "OPEN" && (
              <>
                <p>Scan this list’s QR at the warehouse to claim it. Then scan each package as it goes into your vehicle.</p>
                <ClaimBox showLink={false} unavailable={!pickupEnabled} />
              </>
            )}
            {list.stale && claimed && <InlineMessage kind="information">No package was scanned on this list for 30 minutes, so a Warehouse Worker or an Admin reviews it. Close the list when you have taken what you can.</InlineMessage>}
            {claimed && (
              <>
                {touch && waiting > 0 && (
                  <Button level="main" className="w-full" icon={<Camera aria-hidden="true" className="size-4" />} onClick={() => setCamera(true)} blocked={Boolean(blocked)}>
                    Scan with camera
                  </Button>
                )}
                <ScanBox
                  id="packageCode"
                  label="Package code"
                  help={touch && waiting > 0 ? "Or type the code printed under the QR on the package label." : "Scan the label on each package as it goes into your vehicle."}
                  example="e.g. PKG-10255"
                  inputRef={fieldRef}
                  focusOnOpen={waiting > 0 && !touch}
                  onCheck={check}
                  answer={change.pending ? null : answer}
                  blockedReason={blocked ?? (waiting === 0 ? "Close the list to finish the pickup." : undefined)}
                  answerAction={change.pending ? <LostAnswer pending={change.pending} onRetry={change.retry} className="w-full" /> : undefined}
                />
                {!touch && waiting > 0 && (
                  <Button className="self-start" icon={<Camera aria-hidden="true" className="size-4" />} onClick={() => setCamera(true)} blocked={Boolean(blocked)}>
                    Scan with camera
                  </Button>
                )}
                <div className="flex flex-col gap-2 border-t border-line pt-4">
                  <Button level={waiting === 0 ? "main" : "secondary"} className="w-full sm:w-auto sm:self-start" onClick={() => setClosing(true)} blocked={Boolean(blocked)} aria-describedby={blocked ? "closeBlocked" : waiting > 0 ? "closeHelp" : undefined}>
                    Close list
                  </Button>
                  {blocked ? (
                    <p id="closeBlocked" className="text-small font-semibold text-ink-muted">
                      {blocked}
                    </p>
                  ) : (
                    waiting > 0 && (
                      <p id="closeHelp" className="text-small text-ink-muted">
                        Close the list when you have taken what you can: packages left behind go on a new list.
                      </p>
                    )
                  )}
                </div>
              </>
            )}
            {list.status === "CLOSED" && (
              <InlineMessage kind="information">
                This list is closed. The packages you collected are on <TextLink to="/delivery/deliveries">My deliveries</TextLink>.
              </InlineMessage>
            )}
          </SlipBody>
        </Slip>

        <div className="grid content-start gap-5 lg:gap-6">
          <Slip labelledBy="packagesTitle">
            <SlipHeader title="Packages" titleID="packagesTitle" count={total} />
            <DataTable columns={shownColumns} rows={rows} rowKey={(p) => p.id} label={`Packages of ${listName(list.id).toLowerCase()}`} cardsUntil="xl" />
          </Slip>
          {scans.length > 0 && (
            <Slip labelledBy="scansTitle">
              <SlipHeader title="Last scans" titleID="scansTitle" level={2} />
              <LastScans rows={scans} framed={false} />
            </Slip>
          )}
        </div>
      </div>

      {camera && pickupEnabled && (
        <CameraScanWindow
          title="Scan the package labels"
          continuous
          returnFocus={() => fieldRef.current}
          onClose={() => setCamera(false)}
          onCode={(code) => check(code)}
          status={
            <div className="flex flex-col gap-3">
              {answer && <InlineMessage kind={answer.kind}>{answer.text}</InlineMessage>}
              <p className="text-body font-semibold tabular">
                {collected} of {total} collected{waiting > 0 ? `, ${waiting} still to collect` : ". Nothing left to scan."}
              </p>
            </div>
          }
        />
      )}
      {problem && pickupEnabled && <CannotCollectDialog list={list} pkg={problem} onClose={() => setProblem(null)} />}
      {closing && pickupEnabled && <CloseListDialog list={list} onClose={() => setClosing(false)} />}
    </>
  );
}
