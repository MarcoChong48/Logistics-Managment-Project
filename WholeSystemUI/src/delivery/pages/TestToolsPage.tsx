// Test tools of the Delivery Worker (tools page, MASTER 11.6), only in test mode. Each tool does what a Warehouse Worker or an Admin
// would do, so every Delivery page state can be seen here. Built like the Warehouse's Test tools page.

import { useRef, useState, type FormEvent } from "react";
import * as tools from "../api/testTools";
import { db, useDbVersion } from "../../sample/store";
import type { ActionResult } from "../../shared/lib/result";
import { Button, Flag, InlineMessage, PageHeader, Slip } from "../../shared/components/ui";
import { HowToUse } from "../../shared/components/HowToUse";
import { SelectBox, SelectField } from "../../shared/components/form";
import { PackageLabel } from "../../shared/components/PackageLabel";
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
  1: "Packages to collect",
  2: "Deliveries",
  3: "Returns",
  4: "Records",
};

const TOOLS: ToolSpec[] = [
  {
    id: "pack",
    stage: 1,
    title: "Pack an order for me as the Warehouse",
    sentence: "A Warehouse Worker picks and packs a paid order, and its package is assigned to you.",
    how: [
      ["Changes", "The order becomes Ready for pickup. Its package gets a package ID and waits on the pickup shelf."],
      ["See it on", "Collect, the Overview and Notifications (“Package to collect”)."],
      ["Next", "Type its package ID on Collect, or scan its label below."],
    ],
    fields: [{ name: "order", label: "Order", empty: "No paid order waits. Pay one on the Warehouse test tools first.", options: () => tools.ordersToPack() }],
    button: "Pack the order",
    run: (v) => tools.packForMe(v.order),
  },
  {
    id: "move",
    stage: 1,
    title: "Move a package to another Delivery Worker as an Admin",
    sentence: "A package that waits at the warehouse gets another Delivery Worker.",
    how: [
      ["Changes", "Only who collects the package. Both workers get a notification."],
      ["See it on", "Collect and Notifications (“Package moved”, “Package to collect”)."],
    ],
    fields: [
      { name: "package", label: "Package", empty: "No package waits at the warehouse. Pack an order first.", options: () => tools.packagesToMove() },
      { name: "worker", label: "New Delivery Worker", empty: "No Delivery Worker is active.", options: () => tools.deliveryWorkers() },
    ],
    button: "Move the package",
    run: (v) => tools.movePackage(v.package, v.worker),
  },
  {
    id: "lose",
    stage: 2,
    title: "Lose the answer of my next change",
    sentence: "Your next scan, proof, outcome or return is saved, but its answer never reaches the page.",
    how: [
      ["Changes", "Only the next change: it is saved, but the page gets no answer."],
      ["See it on", "The page of that change: “The answer did not arrive …” and its retry button. Other changes are blocked until then."],
      ["Next", "Retry. The saved answer comes back, and the change is recorded once."],
    ],
    fields: [],
    button: "Lose the next answer",
    run: () => tools.loseNextAnswer(),
  },
  {
    id: "status",
    stage: 2,
    title: "Set an order to any status as an Admin",
    sentence: "The order then works like any other order in that status, so the next worker can carry on.",
    how: [
      ["Changes", "The payment, the stock, the package, the attempt and the return follow the new status. A worker who loses a package gets a notification."],
      ["See it on", "Returns, when you set an order that you have to Cancelled: you bring its package back."],
      ["Try", "“During my next action”: open the order, press its button, and the page says that an Admin changed the order."],
    ],
    fields: [
      { name: "order", label: "Order", empty: "You have no order.", options: () => tools.myOrders() },
      { name: "status", label: "New status", empty: "", options: () => tools.statuses() },
      { name: "when", label: "When", empty: "", options: () => [{ value: "NOW", label: "Now" }, { value: "NEXT_ACTION", label: "During my next action" }] },
    ],
    button: "Set the status",
    run: (v) => tools.setStatus(v.order, v.status, v.when as "NOW"),
  },
  {
    id: "check",
    stage: 3,
    title: "Check a return as the Warehouse",
    sentence: "A Warehouse Worker counts a package that you handed back.",
    how: [
      ["Changes", "The package is no longer with you. All good: the order is ready for redelivery, and somebody collects it again. One unit broken: an Admin refunds and cancels the order."],
      ["See it on", "Returns (Finished returns, with the result) and the order’s page."],
    ],
    fields: [
      { name: "return", label: "Package", empty: "No package of yours waits for its check. Hand one back first.", options: () => tools.myWaitingReturns() },
      { name: "found", label: "Contents", empty: "", options: () => [{ value: "GOOD", label: "All good" }, { value: "BROKEN", label: "One unit broken" }] },
    ],
    button: "Check the return",
    run: (v) => tools.checkMyReturn(v.return, v.found as "GOOD"),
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

/** The labels on the worker's boxes, for a tester without the paper labels. */
function LabelsCard() {
  useDbVersion();
  const [shown, setShown] = useState(false);
  const labels = tools.myLabels();
  return (
    <Slip labelledBy="labelsTitle" className="flex flex-col lg:col-span-2">
      <div className="flex flex-col gap-4 px-4 py-4 md:px-5">
        <div>
          <h3 id="labelsTitle" className="text-card-title font-[650]">
            Show the labels of my packages
          </h3>
          <p className="mt-1 text-ink-muted">The labels on the boxes that wait for you at the warehouse.</p>
        </div>
        <HowToUse
          lines={[
            ["Changes", "Nothing: it only shows the labels."],
            ["Use it", "Scan a QR with the camera of another phone, or type its package ID on Collect."],
          ]}
        />
        <div>
          <Button onClick={() => setShown((s) => !s)} aria-expanded={shown}>
            {shown ? "Hide the labels" : "Show the labels"}
          </Button>
        </div>
        {shown &&
          (labels.length === 0 ? (
            <p className="rounded-control bg-sunken px-3 py-2.5 text-small text-ink-muted">No package waits for you at the warehouse.</p>
          ) : (
            <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {labels.map((label) => (
                <li key={label.packageID}>
                  <PackageLabel {...label} />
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
        count="These tools exist only in test mode. Each one does what a Warehouse Worker or an Admin would do, so you can see the result on the Delivery page it names."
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
                {stage === 1 && <LabelsCard />}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
