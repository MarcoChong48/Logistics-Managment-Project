// Delivery (detail page, MASTER 11.3 and 19.4): one order of the worker's. Its next step first (the band with the
// page's one main button), then where it stands, the delivery details while the delivery is the worker's to handle,
// the latest return, and the history of its attempts and returns.

import { useState } from "react";
import { useParams } from "react-router";
import { BackLink, Button, ButtonLink, FactList, Flag, InlineMessage, Note, PageHeader, Part, Slip, SlipBody, SlipHeader, StatusBadge, TimeText } from "../../shared/components/ui";
import { Journey, type JourneyStop } from "../../shared/components/Journey";
import { Timeline } from "../../shared/components/Timeline";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { formatClock, formatDate, formatTime, plural } from "../../shared/lib/format";
import { hidePrivateValue } from "../../shared/lib/privacy";
import type { Attempt, Task, Workspace } from "../api/types";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { DeliveringTo, PRIVATE_NOTE } from "../components/DeliveringTo";
import { ReportReturnDialog, StartDeliveryDialog } from "../components/Dialogs";
import { LostAnswer } from "../components/LostAnswer";
import { ProofWindow } from "../components/ProofWindow";
import { ATTEMPTS_UNAVAILABLE, FAILURE_WORDS, phaseOf, proofWords, taskWord } from "../lib/words";
import { usePendingChange } from "../lib/usePendingChange";

const reasonWords = (code: string | null) => (code ? (FAILURE_WORDS[code] ?? "Other") : "Other");

function journeyOf(task: Task | null, latest: Attempt | null, ws: Workspace): { stops: JourneyStop[]; now: string } {
  const started = latest?.startedAt ?? null;
  const ended = latest?.endedAt ?? null;
  const stop = (key: string, label: string, state: JourneyStop["state"], time: number | null, note: string | null = null): JourneyStop => ({ key, label, state, time, note });
  if (task) {
    const phase = phaseOf(task, ws.capabilities.attempts);
    if (task.status === "SHIPPED")
      return {
        stops: [stop("collected", "Collected", "current", null), stop("road", "Out for delivery", "upcoming", null), stop("end", "Delivered", "upcoming", null)],
        now: phase === "reassigned" ? "With you, but the delivery belongs to another worker now." : phase === "back" ? "On the way back: the warehouse receives the package next." : "Collected and with you.",
      };
    if (task.status === "OUT_FOR_DELIVERY")
      return {
        stops: [stop("collected", "Collected", "done", null), stop("road", "Out for delivery", "current", started), stop("end", "Delivered", "upcoming", null)],
        now: phase === "reassigned" ? "An Admin moved this delivery to another worker." : `On the way${task.recipientName ? ` to ${task.recipientName}` : ""}${started ? ` since ${formatClock(started)}` : ""}.`,
      };
    return {
      stops: [stop("collected", "Collected", "done", null), stop("road", "Out for delivery", "done", started), stop("end", "Failed", "problem", ended, reasonWords(latest?.reason ?? null))],
      now: task.returnPending ? "On the way back: the warehouse receives the package next." : "The delivery failed.",
    };
  }
  const receipt = ws.returns.find((r) => r.orderReference === latest?.orderReference);
  if (latest?.outcome === "DELIVERED")
    return { stops: [stop("collected", "Collected", "done", null), stop("road", "Out for delivery", "done", started), stop("end", "Delivered", "done", ended)], now: `Delivered ${formatTime(ended)}. Its delivery details are no longer shown.` };
  if (latest?.outcome === "FAILED")
    return {
      stops: [stop("collected", "Collected", "done", null), stop("road", "Out for delivery", "done", started), stop("end", "Failed", "problem", ended, reasonWords(latest.reason))],
      now: receipt?.status === "RECEIVED" ? "The package is back at the warehouse. It is no longer with you." : "The delivery failed.",
    };
  return { stops: [stop("collected", "Collected", "done", null), stop("road", "Out for delivery", "upcoming", null), stop("end", "Delivered", "upcoming", null)], now: receipt?.status === "RECEIVED" ? "Returned before any attempt. The package is back at the warehouse." : "No attempt yet." };
}

export function DeliveryPage() {
  const { reference = "" } = useParams();
  const workspace = useDeliveryWorkspace();
  const [open, setOpen] = useState<"start" | "return" | null>(null);
  const [proofID, setProofID] = useState<string | null>(null);
  const back = <BackLink to="/delivery/deliveries">Back to my deliveries</BackLink>;
  const title = (
    <>
      Order <span className="[overflow-wrap:anywhere]">{reference}</span>
    </>
  );
  const task = workspace.data?.tasks.find((t) => t.orderReference === reference) ?? null;
  const packageId = task?.id ?? workspace.data?.attempts.find((a) => a.orderReference === reference)?.packageId;
  const change = usePendingChange(`package:${packageId ?? reference}`);

  if (workspace.status === "loading") return <PageLoading title={title} back={back} />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title={title} message={workspace.message} onRetry={workspace.reload} back={back} />;
  const ws = workspace.data;
  const attempts = ws.attempts.filter((a) => a.orderReference === reference).sort((a, b) => a.startedAt - b.startedAt);
  const returns = ws.returns.filter((r) => r.orderReference === reference);
  const retained = ws.retainedSummaries.filter((r) => r.orderReference === reference);
  if (!task && attempts.length === 0 && returns.length === 0 && retained.length === 0)
    return <Refused title={title} back={back} message={`No delivery of yours has order ${reference}.`} sentence="Only the orders you collected, delivered or returned open here." action={{ to: "/delivery/deliveries", label: "Back to my deliveries" }} />;

  const latest = attempts.at(-1) ?? null;
  const receipt = returns[0] ?? null;
  const journey = journeyOf(task, latest, ws);
  const phase = task ? phaseOf(task, ws.capabilities.attempts) : null;
  const badge = task ? taskWord(task) : latest?.outcome === "DELIVERED" ? "DELIVERED" : receipt ? receipt.status : latest?.outcome === "FAILED" ? "DELIVERY_FAILED" : "UNKNOWN";
  const packageCode = task?.qrCode ?? null;
  const activeProofs = task?.canDeliver ? (attempts.find((a) => a.id === task.activeAttemptId)?.proofs ?? []).filter((p) => p.url) : [];
  const proof = activeProofs.find((p) => p.id === proofID);

  // One history: attempts of this worker, retained summaries and returns, by day.
  const entries: Array<{ time: number; text: string; actor: string | null }> = [];
  for (const a of attempts) {
    entries.push({ time: a.startedAt, text: "Started the delivery.", actor: a.workerName });
    if (a.endedAt !== null && a.outcome === "DELIVERED") entries.push({ time: a.endedAt, text: `Delivered.${a.proofs.length > 0 ? ` Saved proof: ${a.proofs.map((p) => proofWords(p.type).toLowerCase()).filter((v, i, all) => all.indexOf(v) === i).join(" and ")}.` : ""}`, actor: a.workerName });
    if (a.endedAt !== null && a.outcome === "FAILED") entries.push({ time: a.endedAt, text: `Failed: ${reasonWords(a.reason).toLowerCase()}.${a.note ? ` Note: “${hidePrivateValue(a.note)}”` : ""}`, actor: a.workerName });
  }
  for (const r of retained) entries.push({ time: r.eventAt, text: `${r.outcome === "DELIVERED" ? "Delivered" : "Failed"}. The details of this attempt were removed after the retention period.`, actor: null });
  for (const r of returns) {
    entries.push({ time: r.createdAt, text: `Return reported: “${hidePrivateValue(r.reason)}”`, actor: ws.user.username });
    if (r.receivedAt !== null) entries.push({ time: r.receivedAt, text: `The warehouse received the package${r.condition ? ` (${r.condition === "DAMAGED" ? "damaged" : "intact"})` : ""}.`, actor: null });
  }
  entries.sort((a, b) => a.time - b.time);
  const days: Array<{ day: string; entries: typeof entries }> = [];
  for (const e of entries) {
    const day = formatDate(e.time);
    const block = days.find((d) => d.day === day);
    if (block) block.entries.push(e);
    else days.push({ day, entries: [e] });
  }

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <span>{title}</span>
            <StatusBadge word={badge} />
            {phase === "reassigned" && <Flag family="closed">Reassigned</Flag>}
          </>
        }
        count={`${packageCode ? `Package ${packageCode}, ` : ""}${attempts.length + retained.length === 0 ? "no attempt yet" : `${plural(attempts.length + retained.length, "attempt")} by you`}.`}
      />

      <div className="space-y-5 lg:space-y-6">
        {change.pending && <LostAnswer pending={change.pending} onRetry={change.retry} />}

        {task && !ws.capabilities.attempts && <InlineMessage kind="information">{ATTEMPTS_UNAVAILABLE}</InlineMessage>}
        {task && ws.capabilities.attempts && phase !== "reassigned" && phase !== "back" && (
          <section aria-labelledby="stepTitle" className="rounded-card border border-line bg-apricot-tint px-4 py-4 md:px-5">
            <h2 id="stepTitle" className="text-card-title font-[650]">
              {phase === "road" ? "Record what happened at the door" : phase === "start" ? "Start the delivery" : "Bring the package back"}
            </h2>
            <p className="mt-1">
              {phase === "road"
                ? "Delivered with a signature or a photo, or failed with its reason."
                : phase === "start"
                  ? "Start it when you set off for this address. Only this order goes out for delivery."
                  : "Report the return, then hand the package to a Warehouse Worker."}
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              {task.canDeliver && (
                <ButtonLink level="main" to={`/delivery/deliveries/${task.orderReference}/outcome`}>
                  Record outcome
                </ButtonLink>
              )}
              {task.canStart && (
                <Button level="main" onClick={() => setOpen("start")} blocked={Boolean(change.pending)}>
                  Start delivery
                </Button>
              )}
              {task.canReturn && (
                <Button level={task.canStart ? "secondary" : "main"} onClick={() => setOpen("return")} blocked={Boolean(change.pending)}>
                  Report return
                </Button>
              )}
            </div>
          </section>
        )}
        {task && phase === "reassigned" && <InlineMessage kind="information">An Admin moved this delivery to another worker. Its delivery details and steps are with them now. Keep the package safe until the Admin tells you how it changes hands.</InlineMessage>}
        {task && phase === "back" && <InlineMessage kind="information">The return is reported. Hand the package to a Warehouse Worker; it stays with you until they receive it.</InlineMessage>}

        <Slip labelledBy="whereTitle">
          <SlipHeader title="Where it stands" titleID="whereTitle" />
          <SlipBody>
            <Journey stops={journey.stops} now={journey.now} />
          </SlipBody>
        </Slip>

        <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-2">
          <Slip labelledBy="toTitle">
            <SlipHeader title="Delivering to" titleID="toTitle" />
            <SlipBody>
              {task ? <DeliveringTo task={task} /> : <Note>{PRIVATE_NOTE}</Note>}
              {activeProofs.length > 0 && (
                <div className="mt-5">
                  <Part title="Saved proof" count={activeProofs.length}>
                    <ul className="divide-y divide-line">
                      {activeProofs.map((p) => (
                        <li key={p.id} className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2">
                          <span>
                            {proofWords(p.type)}, saved <TimeText time={p.createdAt} />
                          </span>
                          <Button small onClick={() => setProofID(p.id)} aria-label={`Show the ${proofWords(p.type).toLowerCase()} saved at ${formatClock(p.createdAt)}`}>
                            Show
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </Part>
                </div>
              )}
            </SlipBody>
          </Slip>

          {receipt && (
            <Slip labelledBy="returnTitle">
              <SlipHeader title="Latest return" titleID="returnTitle" />
              <SlipBody>
                <FactList
                  columns={2}
                  facts={[
                    ["Return", `Return ${receipt.id}`],
                    ["State", <StatusBadge key="s" word={receipt.status} />],
                    ["Follow-up", receipt.followUpStatus ? <StatusBadge key="f" word={receipt.followUpStatus} /> : <span key="f" className="text-ink-muted">-</span>],
                    ["Condition", receipt.condition ? (receipt.condition === "DAMAGED" ? "Damaged" : "Intact") : <span key="c" className="text-ink-muted">-</span>],
                    ["Reported", <TimeText key="r" time={receipt.createdAt} />],
                    ["Received", <TimeText key="v" time={receipt.receivedAt} />],
                    ["Reason", `“${hidePrivateValue(receipt.reason)}”`],
                  ]}
                />
              </SlipBody>
            </Slip>
          )}
        </div>

        <Slip labelledBy="historyTitle">
          <SlipHeader title="Attempts and returns" titleID="historyTitle" count={entries.length} />
          <SlipBody>{days.length > 0 ? <Timeline days={days} /> : <p className="text-ink-muted">No attempt yet.</p>}</SlipBody>
        </Slip>
      </div>

      {open === "start" && task && <StartDeliveryDialog task={task} onClose={() => setOpen(null)} />}
      {open === "return" && task && <ReportReturnDialog task={task} onClose={() => setOpen(null)} />}
      {proof && <ProofWindow proof={proof} onClose={() => setProofID(null)} />}
    </>
  );
}
