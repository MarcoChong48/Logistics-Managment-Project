// Test tools of the Delivery Worker (tools page, MASTER 11.6), only in test mode. The current Delivery pages have none
// (the Delivery demo tools live on a separate demo branch); each tool does what a Warehouse Worker, a client or an
// Admin would do, so every Delivery page state can be seen here. Built like the Warehouse's Test tools page.

import { useRef, useState, type FormEvent } from "react";
import * as tools from "../api/testTools";
import { db, useDbVersion } from "../../sample/store";
import type { ActionResult } from "../../shared/lib/result";
import { Button, Flag, InlineMessage, PageHeader, Slip } from "../../shared/components/ui";
import { HowToUse } from "../../shared/components/HowToUse";
import { SelectBox, SelectField } from "../../shared/components/form";
import { QRLabel } from "../../shared/components/QRLabel";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";

type Options = Array<{ value: string; label: string }>;
type FieldSpec = { name: string; label: string; options: () => Options; empty: string; help?: string };

interface ToolSpec {
  id: string;
  stage: number;
  title: string;
  sentence: string;
  how: Array<[string, string]>;
  fields: FieldSpec[];
  button: string;
  run: (v: Record<string, string>) => Promise<ActionResult<unknown>>;
}

const STAGES: Record<number, string> = {
  1: "Pickup lists",
  2: "Deliveries",
  3: "Returns and what happens next",
  4: "Records",
};

const TOOLS: ToolSpec[] = [
  {
    id: "makeList",
    stage: 1,
    title: "Make a pickup list for me as the Warehouse",
    sentence: "A Warehouse Worker puts a ready package on a new list, and the list is assigned to you. A paid order is packed first.",
    how: [
      ["Changes", "A new open list with one package, assigned to you. A paid order is picked and packed by wh_picker_02 first."],
      ["See it on", "Pickup (Your pickup lists) and the Overview. The codes card below shows its QR."],
      ["Next", "Scan or type its list code in Claim a pickup list, then collect the package on the list."],
    ],
    fields: [{ name: "source", label: "Package or order", empty: "No package is ready and no paid order waits. Pay an order on the Warehouse test tools first.", options: () => tools.listSources() }],
    button: "Make the list",
    run: (v) => tools.makeListForMe(v.source),
  },
  {
    id: "idle",
    stage: 1,
    title: "Let 30 minutes pass on a claimed list",
    sentence: "No package is scanned on one of your claimed lists for 31 minutes.",
    how: [
      ["Changes", "Only the time of the list’s last scan."],
      ["See it on", "The flag “No scan for 30 min” on Pickup and the list, and a review on the Overview and Notifications."],
    ],
    fields: [{ name: "list", label: "Pickup list", empty: "You have no claimed list. Claim one first.", options: () => tools.myClaimedLists() }],
    button: "Let the time pass",
    run: (v) => tools.letListIdle(v.list),
  },
  {
    id: "lose",
    stage: 2,
    title: "Lose the answer of my next change",
    sentence: "Your next claim, scan, proof, outcome or return is saved, but its answer never reaches the page.",
    how: [
      ["Changes", "Only the next change: it is recorded, then the page waits in vain for the answer."],
      ["See it on", "The page of that change: “The answer did not arrive …” and its retry button. Other changes are blocked until then."],
      ["Next", "Retry. The saved answer comes back, and the change is recorded once."],
    ],
    fields: [],
    button: "Lose the next answer",
    run: () => tools.loseNextAnswer(),
  },
  {
    id: "receive",
    stage: 3,
    title: "Receive a return as the Warehouse",
    sentence: "A Warehouse Worker receives one of the returns you reported, intact or with a damaged unit.",
    how: [
      ["Changes", "The package leaves your custody. Intact units go back to the stock. A damaged unit opens a shortage case, so the package is on hold."],
      ["See it on", "Returns (the record becomes Received, with its follow-up) and the order’s page."],
      ["Next", "Record the client’s choice for a failed delivery."],
    ],
    fields: [
      { name: "return", label: "Return", empty: "No return of yours waits for the warehouse. Report one first.", options: () => tools.myWaitingReturns() },
      { name: "condition", label: "Condition", empty: "", options: () => [{ value: "INTACT", label: "Intact" }, { value: "DAMAGED", label: "One unit damaged" }] },
    ],
    button: "Receive the return",
    run: (v) => tools.receiveReturn(v.return, v.condition as "INTACT"),
  },
  {
    id: "choice",
    stage: 3,
    title: "Record the client’s choice",
    sentence: "The client of a returned failed delivery asks for redelivery or cancellation.",
    how: [
      ["Changes", "A request that waits for an Admin."],
      ["See it on", "Returns: the follow-up becomes “Waiting for Admin”."],
    ],
    fields: [
      { name: "order", label: "Order", empty: "No returned failed delivery of yours waits for the client.", options: () => tools.waitingForClient() },
      { name: "choice", label: "Choice", empty: "", options: () => [{ value: "REDELIVER", label: "Redelivery" }, { value: "CANCEL", label: "Cancellation" }] },
    ],
    button: "Record the choice",
    run: (v) => tools.recordClientChoice(v.order, v.choice as "REDELIVER"),
  },
  {
    id: "approve",
    stage: 3,
    title: "Approve a request as an Admin",
    sentence: "An Admin approves the client’s request: the package can be collected again, or the order is cancelled and refunded.",
    how: [
      ["Changes", "Redelivery: the order becomes Ready for redelivery. Cancellation: the order is cancelled and a full refund is requested."],
      ["See it on", "Returns: the follow-up becomes “Ready for redelivery” or “Cancelled”."],
      ["Next", "Make a pickup list of the redelivery package for yourself."],
    ],
    fields: [{ name: "order", label: "Order", empty: "No request of a client of yours waits for an Admin.", options: () => tools.waitingForAdmin() }],
    button: "Approve the request",
    run: (v) => tools.approveRequest(v.order),
  },
  {
    id: "days",
    stage: 3,
    title: "Let days pass on a return",
    sentence: "Three or seven days pass after the warehouse received one of your returns.",
    how: [
      ["Changes", "Only the time of the receipt."],
      ["See it on", "If the client has not chosen yet: the flag “Reminder due” or “Final review” on Returns, and a review on Notifications."],
    ],
    fields: [
      { name: "return", label: "Return", empty: "No returned failed delivery of yours waits.", options: () => tools.myReceivedReturns() },
      { name: "days", label: "Days", empty: "", options: () => [{ value: "3", label: "3 days" }, { value: "7", label: "7 days" }] },
    ],
    button: "Let the days pass",
    run: (v) => tools.letDaysPass(v.return, Number(v.days) as 3),
  },
  {
    id: "retention",
    stage: 4,
    title: "Run the proof retention check",
    sentence: "The nightly check of the private proof storage runs now, or stops with an error.",
    how: [
      ["Changes", "Only the time and the result of the last check."],
      ["See it on", "Decisions and integrations (Private proof storage)."],
    ],
    fields: [{ name: "result", label: "Result", empty: "", options: () => [{ value: "ok", label: "Finished" }, { value: "error", label: "Stopped with an error" }] }],
    button: "Run the check",
    run: (v) => tools.runRetentionCheck(v.result === "ok"),
  },
  {
    id: "retain",
    stage: 4,
    title: "Retain an attempt after one year",
    sentence: "One of your ended attempts passes the retention period: its details and proof go, and a summary stays.",
    how: [
      ["Changes", "The attempt leaves your attempt history; its outcome and time stay as a retained summary. The client’s tracking does not change."],
      ["See it on", "Attempt history (Retained summaries) and the order’s page."],
    ],
    fields: [{ name: "attempt", label: "Attempt", empty: "You have no ended attempt.", options: () => tools.myEndedAttempts() }],
    button: "Retain the attempt",
    run: (v) => tools.retainAttempt(v.attempt),
  },
];

function ToolCard({ spec }: { spec: ToolSpec }) {
  useDbVersion();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult<unknown> | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const titleID = `tool-${spec.id}`;
  useFocusFirstInvalid(result && !result.ok && result.field ? (result as ActionResult) : null, formRef);

  const options = Object.fromEntries(spec.fields.map((f) => [f.name, f.options()]));
  const current = (name: string) => {
    const list = options[name];
    return list.some((o) => o.value === values[name]) ? values[name] : (list[0]?.value ?? "");
  };
  const missing = spec.fields.find((f) => options[f.name].length === 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (missing) return;
    setBusy(true);
    setResult(null);
    const answer = await spec.run(Object.fromEntries(spec.fields.map((f) => [f.name, current(f.name)])));
    setBusy(false);
    setResult(answer);
  };

  return (
    <Slip labelledBy={titleID} className="flex flex-col">
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4 px-4 py-4 md:px-5">
        <div>
          <h3 id={titleID} className="text-card-title font-[650]">
            {spec.title}
          </h3>
          <p className="mt-1 text-ink-muted">{spec.sentence}</p>
        </div>
        <HowToUse lines={spec.how} />
        {spec.fields.length > 0 && (
          <div className="grid gap-4">
            {spec.fields.map((field) => {
              const list = options[field.name];
              if (list.length === 0)
                return (
                  <p key={field.name} className="rounded-control bg-sunken px-3 py-2.5 text-small text-ink-muted">
                    {field.empty}
                  </p>
                );
              return (
                <SelectField
                  key={field.name}
                  id={`${spec.id}-${field.name}`}
                  label={field.label}
                  value={current(field.name)}
                  onChange={(v) => setValues((s) => ({ ...s, [field.name]: v }))}
                  options={list}
                  help={field.help}
                  error={result && !result.ok && result.field === field.name ? result.message : null}
                />
              );
            })}
          </div>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
          <Button type="submit" busy={busy} busyText="Working…" blocked={Boolean(missing)} aria-describedby={missing ? `${titleID}-blocked` : undefined}>
            {spec.button}
          </Button>
          {missing && (
            <span id={`${titleID}-blocked`} className="sr-only">
              {missing.empty}
            </span>
          )}
        </div>
        <div aria-live="polite">
          {result && (result.ok || !result.field || !spec.fields.some((f) => f.name === result.field)) && (
            <InlineMessage kind={result.ok ? "success" : "error"}>
              <span className="[overflow-wrap:anywhere]">{result.message}</span>
            </InlineMessage>
          )}
        </div>
      </form>
    </Slip>
  );
}

/** The codes printed on the labels of the worker's open lists, for a tester without the paper labels. */
function CodesCard() {
  useDbVersion();
  const [shown, setShown] = useState(false);
  const lists = tools.myListCodes();
  return (
    <Slip labelledBy="codesTitle" className="flex flex-col">
      <div className="flex flex-col gap-4 px-4 py-4 md:px-5">
        <div>
          <h3 id="codesTitle" className="text-card-title font-[650]">
            Show the codes on my pickup lists
          </h3>
          <p className="mt-1 text-ink-muted">The list QR and the package codes of your open and claimed lists, as their paper labels would show them.</p>
        </div>
        <HowToUse
          lines={[
            ["Changes", "Nothing: it only shows the codes."],
            ["Use it", "Scan a QR with another phone’s camera, or type a code into the scan boxes of Pickup and of a pickup list."],
          ]}
        />
        <div>
          <Button onClick={() => setShown((s) => !s)} aria-expanded={shown}>
            {shown ? "Hide the codes" : "Show the codes"}
          </Button>
        </div>
        {shown &&
          (lists.length === 0 ? (
            <p className="rounded-control bg-sunken px-3 py-2.5 text-small text-ink-muted">You have no open or claimed list.</p>
          ) : (
            <ul className="grid gap-5">
              {lists.map((list) => (
                <li key={list.pickupListID} className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
                  <QRLabel payload={list.listCode} title={`Pickup list ${list.pickupListID}`} caption={list.status === "OPEN" ? "Assigned to you" : "Claimed"} size="small" />
                  <div className="min-w-0">
                    <p className="text-label font-semibold">List code</p>
                    <p translate="no" className="font-mono text-[14px] [overflow-wrap:anywhere]">
                      {list.listCode}
                    </p>
                    <p className="mt-3 text-label font-semibold">Packages</p>
                    <ul className="mt-0.5 space-y-0.5">
                      {list.packages.map((p) => (
                        <li key={p.packageCode} className="flex flex-wrap gap-x-2">
                          <span translate="no" className="font-mono text-[14px]">
                            {p.packageCode}
                          </span>
                          <span className="text-small text-ink-muted">
                            order {p.orderReference}
                            {p.waiting ? ", waits for collection" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </Slip>
  );
}

export function TestToolsPage() {
  const stages = Object.keys(STAGES).map(Number);
  const jump = (stage: number) => {
    const target = document.getElementById(`stage-${stage}`);
    if (!target) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    target.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  };

  if (!db.testModeIsEnabled) return <PageHeader title="Test tools" count="Test mode is switched off, so there are no test tools." />;

  return (
    <>
      <PageHeader
        title={
          <>
            <span>Test tools</span>
            <Flag family="waiting">Test mode</Flag>
          </>
        }
        count="These tools exist only in test mode. Each one does what a Warehouse Worker, a client or an Admin would do, so you can see the result on the Delivery page it names."
      />
      <div className="xl:grid xl:grid-cols-[220px_minmax(0,1fr)] xl:gap-8">
        <div className="mb-5 xl:hidden">
          <label htmlFor="stagePicker" className="text-label font-semibold">
            Go to a stage
          </label>
          <SelectBox
            id="stagePicker"
            name="stage"
            value=""
            onChange={(v) => v && jump(Number(v))}
            options={[{ value: "", label: "Choose a stage" }, ...stages.map((stage) => ({ value: String(stage), label: `Stage ${stage}, ${STAGES[stage]}` }))]}
            className="mt-1 sm:max-w-[360px]"
          />
        </div>
        <nav aria-label="Stages" className="hidden xl:block">
          <ul className="xl:sticky xl:top-[84px] xl:flex xl:flex-col xl:gap-0.5">
            {stages.map((stage) => (
              <li key={stage}>
                <button type="button" onClick={() => jump(stage)} className="flex min-h-10 w-full flex-col rounded-control px-3 py-2 text-left text-label font-semibold hover:bg-hover pointer-coarse:min-h-11">
                  <span className="whitespace-nowrap">Stage {stage}</span>
                  <span className="text-small font-normal text-ink-muted">{STAGES[stage]}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-8">
          {stages.map((stage) => (
            <section key={stage} id={`stage-${stage}`} aria-labelledby={`stage-${stage}-title`} className="scroll-mt-20">
              <h2 id={`stage-${stage}-title`} tabIndex={-1} className="text-section-title font-[650] outline-none">
                Stage {stage}
              </h2>
              <p className="mb-3 text-ink-muted">{STAGES[stage]}</p>
              <div className="grid gap-5 lg:grid-cols-2">
                {TOOLS.filter((t) => t.stage === stage).map((spec) => (
                  <ToolCard key={spec.id} spec={spec} />
                ))}
                {stage === 1 && <CodesCard />}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
