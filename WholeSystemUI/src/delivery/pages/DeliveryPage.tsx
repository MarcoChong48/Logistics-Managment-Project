// Delivery (detail page, MASTER 11.3 and 19.4): one package of the worker's, from the pickup shelf to the door or back, under the number on
// its label. Its next step first (the band with the page's one main button), then where it stands, the delivery details while the delivery
// is the worker's to handle (on a phone they come before the journey), and the history of its attempts and returns.

import { useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { BackLink, Button, ButtonLink, Flag, InlineMessage, Note, PageHeader, Part, Slip, SlipBody, SlipHeader, StatusBadge, TimeText } from "../../shared/components/ui";
import { Journey, type JourneyStop } from "../../shared/components/Journey";
import { Timeline } from "../../shared/components/Timeline";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { formatClock, formatDate, formatTime, plural } from "../../shared/lib/format";
import { hidePrivateValue } from "../../shared/lib/privacy";
import type { Attempt, CollectPackage, ReturnRecord, Task } from "../api/types";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { DeliveringTo, PRIVATE_NOTE } from "../components/DeliveringTo";
import { HandBackDialog, StartDeliveryDialog } from "../components/Dialogs";
import { LostAnswer } from "../components/LostAnswer";
import { OrderChanged, type Over } from "../components/OrderChanged";
import { OrderCode } from "../components/OrderCode";
import { ProofWindow } from "../components/ProofWindow";
import { ATTEMPTS_UNAVAILABLE, FAILURE_WORDS, RETURN_WORDS, isCancelled, itemLines, packageIDOf, phaseOf, proofWords, returnWord } from "../lib/words";
import { useWaitingChange } from "../lib/usePendingChange";

const reasonWords = (code: string | null) => (code ? (FAILURE_WORDS[code] ?? "Other") : "Other");

/** The steps of this trip. A package that goes back adds its return to them. */
function journeyOf(parcel: CollectPackage | null, task: Task | null, latest: Attempt | null, back: ReturnRecord | null, earlier: ReturnRecord[]): { stops: JourneyStop[]; now: string } {
  const stop = (key: string, label: string, state: JourneyStop["state"], time: number | null = null, note: string | null = null): JourneyStop => ({ key, label, state, time, note });
  const upcoming = [stop("road", "Out for delivery", "upcoming"), stop("end", "Delivered", "upcoming")];
  if (parcel) return { stops: [stop("shelf", "At the warehouse", "current", parcel.readyAt), ...upcoming], now: `Package ${parcel.id} waits for you at the warehouse.` };

  const collected = stop("collected", "Collected", "done", task?.collectedAt ?? null);
  const road = (state: JourneyStop["state"]) => stop("road", "Out for delivery", state, latest?.startedAt ?? null);
  const failed = stop("end", "Failed", "problem", latest?.endedAt ?? null, reasonWords(latest?.reason ?? null));
  if (task) {
    const moved = phaseOf(task) === "moved" ? "The package is still with you." : null;
    const goesBack = [stop("back", "Handed back", "upcoming"), stop("checked", "Checked", "upcoming")];
    if (task.status === "SHIPPED") return { stops: [{ ...collected, state: "current" }, ...(moved ? goesBack : upcoming)], now: moved ?? "Collected and with you." };
    if (task.status === "OUT_FOR_DELIVERY") return { stops: [collected, road("current"), upcoming[1]], now: moved ?? `On the way${task.recipientName ? ` to ${task.recipientName}` : ""}${latest ? ` since ${formatClock(latest.startedAt)}` : ""}.` };
    return { stops: [collected, road("done"), failed, ...goesBack], now: moved ?? "The delivery failed. The package is still with you." };
  }
  if (latest?.outcome === "DELIVERED") return { stops: [collected, road("done"), stop("end", "Delivered", "done", latest.endedAt)], now: `Delivered ${formatTime(latest.endedAt)}. Its delivery details are no longer shown.` };
  if (latest?.outcome === "STOPPED" && !back) return { stops: [collected, road("done"), stop("end", "Stopped", "ended", latest.endedAt)], now: "An Admin changed the order during this attempt." };
  if (!back) return { stops: latest?.outcome === "FAILED" ? [collected, road("done"), failed] : [collected, ...upcoming], now: "The package is no longer with you." };

  // The attempt belongs to this trip when no earlier return came after it.
  const tried = latest?.outcome === "FAILED" && !earlier.some((r) => r.createdAt >= latest.startedAt);
  const waits = back.status === "AWAITING_WAREHOUSE";
  const damaged = back.result === "RETURN_DAMAGED";
  return {
    stops: [
      collected,
      ...(tried ? [road("done"), failed] : []),
      stop("back", isCancelled(back) ? "Order cancelled" : "Handed back", waits ? "current" : "done", back.createdAt),
      stop("checked", back.status === "CLOSED" ? "Closed" : damaged ? "Return damaged" : "Checked", waits ? "upcoming" : back.status === "CLOSED" ? "ended" : damaged ? "problem" : "done", back.receivedAt),
    ],
    now: waits ? `${back.bringBack ? "The order was cancelled. " : ""}The Warehouse has not checked the package yet.` : RETURN_WORDS[returnWord(back)],
  };
}

interface Step {
  title: string;
  text: string;
  buttons?: ReactNode;
}

export function DeliveryPage() {
  const { reference = "" } = useParams();
  const workspace = useDeliveryWorkspace();
  const [open, setOpen] = useState<"start" | "back" | null>(null);
  const [proofID, setProofID] = useState<string | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const blocked = Boolean(useWaitingChange().pending);
  const back = <BackLink to="/delivery/deliveries">Back to my deliveries</BackLink>;
  const title = (
    <>
      Order <span className="[overflow-wrap:anywhere]">{reference}</span>
    </>
  );
  const own = <T extends { orderReference: string }>(rows: T[] | undefined) => (rows ?? []).filter((row) => row.orderReference === reference);
  const data = workspace.data;
  const task = own(data?.tasks)[0] ?? null;
  const parcel = own(data?.toCollect)[0] ?? null;
  const returns = own(data?.returns);
  const attempts = own(data?.attempts).sort((a, b) => a.startedAt - b.startedAt);
  const retained = own(data?.retainedSummaries);
  const latest = attempts.at(-1) ?? null;
  const packageID = data && packageIDOf(data, reference);

  if (workspace.status === "loading") return <PageLoading title={title} back={back} />;
  if (workspace.status === "error" || !data) return <LoadFailed title={title} message={workspace.message} onRetry={workspace.reload} back={back} />;
  const message = over && <OrderChanged over={over} workspace={data} link={!task && !parcel} />;
  if (!packageID)
    return (
      <>
        <Refused title={title} back={back} message={`No delivery of yours has order ${reference}.`} sentence="Only the orders you collect, deliver or hand back open here." action={{ to: "/delivery/deliveries", label: "Back to my deliveries" }} />
        {message && <div className="mt-5">{message}</div>}
      </>
    );

  const receipt = returns[0] ?? null;
  const phase = task && phaseOf(task);
  const current = latest && receipt && latest.startedAt > receipt.createdAt ? null : receipt;
  const journey = journeyOf(parcel, task, latest, current, returns.slice(1));
  const badge = task?.status ?? parcel?.status ?? (latest?.outcome === "DELIVERED" ? "DELIVERED" : current ? returnWord(current) : latest?.outcome === "FAILED" ? "DELIVERY_FAILED" : (latest?.outcome ?? retained[0]?.outcome ?? "CLOSED"));
  const activeProofs = task?.canDeliver ? (attempts.find((a) => a.id === task.activeAttemptId)?.proofs ?? []).filter((p) => p.url) : [];
  const proof = activeProofs.find((p) => p.id === proofID);

  const handBack = (
    <Button level={phase === "start" ? "secondary" : "main"} onClick={() => setOpen("back")} blocked={blocked}>
      Hand back to the warehouse
    </Button>
  );
  const step: Step | null = parcel
    ? { title: "Collect the package", text: `Look for package ${parcel.id} on the pickup shelf.`, buttons: <ButtonLink level="main" to="/delivery/collect">Open collect</ButtonLink> }
    : !task || !data.capabilities.attempts
      ? current?.status === "AWAITING_WAREHOUSE"
        ? { title: `Bring package ${current.packageId} to the warehouse`, text: "You stay responsible until the Warehouse has checked it." }
        : null
      : task.canDeliver
        ? {
            title: "Record what happened at the door",
            text: "Delivered: add a signature or a photo. Failed: choose the reason.",
            buttons: (
              <ButtonLink level="main" to={`/delivery/deliveries/${task.orderReference}/outcome`}>
                Record outcome
              </ButtonLink>
            ),
          }
        : task.canStart
          ? {
              title: "Start the delivery",
              text: "Start it when you set off for this address. Only this order goes out for delivery.",
              buttons: (
                <>
                  <Button level="main" onClick={() => setOpen("start")} blocked={blocked}>
                    Start delivery
                  </Button>
                  {task.canReturn && handBack}
                </>
              ),
            }
          : task.canReturn
            ? { title: "Bring the package back", text: phase === "moved" ? "An Admin moved this delivery to another worker, who collects the package at the warehouse." : "Hand it back here, so that the Warehouse expects it. Then bring it to the warehouse.", buttons: handBack }
            : null;

  // One history: attempts of this worker, retained summaries and returns, by day.
  const entries: Array<{ time: number; text: string; actor: string | null }> = [];
  for (const a of attempts) {
    entries.push({ time: a.startedAt, text: "Started the delivery.", actor: a.workerName });
    if (a.endedAt === null) continue;
    const text =
      a.outcome === "DELIVERED"
        ? `Delivered.${a.proofs.length > 0 ? ` Saved proof: ${a.proofs.map((p) => proofWords(p.type).toLowerCase()).filter((v, i, all) => all.indexOf(v) === i).join(" and ")}.` : ""}`
        : a.outcome === "STOPPED"
          ? "Stopped: an Admin changed the order."
          : `Failed: ${reasonWords(a.reason).toLowerCase()}.${a.note ? ` Note: “${hidePrivateValue(a.note)}”` : ""}`;
    entries.push({ time: a.endedAt, text, actor: a.outcome === "STOPPED" ? null : a.workerName });
  }
  for (const r of retained) entries.push({ time: r.eventAt, text: `${r.outcome === "DELIVERED" ? "Delivered" : r.outcome === "FAILED" ? "Failed" : "Stopped"}. The details of this attempt were removed after the retention period.`, actor: null });
  for (const r of returns) {
    entries.push({ time: r.createdAt, text: isCancelled(r) ? "The order was cancelled." : `Handed back: “${hidePrivateValue(r.reason)}”`, actor: r.recordedByAdmin ? "an Admin" : data.user.username });
    if (r.receivedAt !== null) entries.push({ time: r.receivedAt, text: RETURN_WORDS[returnWord(r)], actor: null });
  }
  entries.sort((a, b) => a.time - b.time);
  const days: Array<{ day: string; entries: typeof entries }> = [];
  for (const e of entries) {
    const day = formatDate(e.time);
    const block = days.find((d) => d.day === day);
    if (block) block.entries.push(e);
    else days.push({ day, entries: [e] });
  }
  const tries = attempts.length + retained.length;

  const hasAddress = task !== null && phase !== "moved";
  const details = (hasAddress || parcel) && (
    <Slip labelledBy="toTitle">
      <SlipHeader title={parcel ? "Contents" : "Delivering to"} titleID="toTitle" count={parcel?.itemCount} />
      <SlipBody>
        {task && <DeliveringTo task={task} />}
        {parcel && (
          <>
            <ul className="space-y-0.5">
              {itemLines(parcel.itemSummary).map((line, index) => (
                <li key={index} className="tabular text-pretty">
                  {line}
                </li>
              ))}
            </ul>
            <Note className="mt-4">The delivery details appear once you have collected the package.</Note>
          </>
        )}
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
  );

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <span className="tabular">Package {packageID}</span>
            <StatusBadge word={badge} />
            {phase === "moved" && <Flag family="closed">Reassigned</Flag>}
            {parcel?.isRedelivery && <Flag family="closed">Redelivery</Flag>}
          </>
        }
        count={
          <>
            Order <OrderCode reference={`${reference},`} /> {tries === 0 ? "no attempt yet" : `${plural(tries, "attempt")} by you`}.
          </>
        }
      />
      {message}

      <div className="space-y-5 lg:space-y-6">
        <LostAnswer />
        {task && !data.capabilities.attempts && <InlineMessage kind="information">{ATTEMPTS_UNAVAILABLE}</InlineMessage>}
        {step && (
          <section aria-labelledby="stepTitle" className="rounded-card border border-line bg-apricot-tint px-4 py-4 md:px-5">
            <h2 id="stepTitle" className="text-card-title font-[650]">
              {step.title}
            </h2>
            <p className="mt-1">{step.text}</p>
            {step.buttons && <div className="mt-4 flex flex-col gap-2 sm:flex-row">{step.buttons}</div>}
          </section>
        )}
        {task && !step && phase === "moved" && <InlineMessage kind="information">An Admin moved this delivery to another worker. Keep the package until the Admin tells you how it changes hands.</InlineMessage>}

        <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-2">
          {hasAddress && details}
          <Slip labelledBy="whereTitle" className="xl:order-first xl:col-span-2">
            <SlipHeader title="Where it stands" titleID="whereTitle" />
            <SlipBody>
              <Journey stops={journey.stops} now={journey.now} />
              {!details && <Note className="mt-4">{PRIVATE_NOTE}</Note>}
            </SlipBody>
          </Slip>
          {!hasAddress && details}
          <Slip labelledBy="historyTitle" className={details ? undefined : "xl:col-span-2"}>
            <SlipHeader title="Attempts and returns" titleID="historyTitle" count={entries.length} />
            <SlipBody>{days.length > 0 ? <Timeline days={days} /> : <p className="text-ink-muted">No attempt yet.</p>}</SlipBody>
          </Slip>
        </div>
      </div>

      {open === "start" && task && <StartDeliveryDialog task={task} onClose={() => setOpen(null)} onOver={(text) => setOver({ reference, message: text })} />}
      {open === "back" && task && <HandBackDialog task={task} onClose={() => setOpen(null)} onOver={(text) => setOver({ reference, message: text })} />}
      {proof && <ProofWindow proof={proof} onClose={() => setProofID(null)} />}
    </>
  );
}
