// Test tools of the Warehouse Worker (tools page, MASTER 11.6), only in test mode. The current Warehouse pages
// have none; each tool does what a client, an Admin or a Delivery Worker would do, so every Warehouse page state
// can be seen here. Built like the Client's Test tools page (a stage list, one card per tool with "How to use").

import { useRef, useState, type FormEvent } from "react";
import * as tools from "../api/testTools";
import { db, useDbVersion } from "../../sample/store";
import type { ActionResult } from "../../shared/lib/result";
import { Button, Flag, InlineMessage, PageHeader, Slip } from "../../shared/components/ui";
import { HowToUse } from "../../shared/components/HowToUse";
import { SelectBox, SelectField, TextField } from "../../shared/components/form";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";

type Options = Array<{ value: string; label: string }>;
type FieldSpec = { name: string; kind: "select"; label: string; options: () => Options; empty: string; help?: string } | { name: string; kind: "text"; label: string; placeholder?: string; help?: string; optional?: boolean };

interface ToolSpec {
  id: string;
  stage: number;
  title: string;
  sentence: string;
  how: Array<[string, string]>;
  fields: FieldSpec[];
  button: string;
  run: (v: Record<string, string>) => Promise<ActionResult>;
}

const STAGES: Record<number, string> = {
  1: "Orders to pick",
  2: "Shortage cases and tasks",
  3: "Pickup and collection",
  4: "Returns",
};

const TOOLS: ToolSpec[] = [
  {
    id: "payOrder",
    stage: 1,
    title: "Pay an order as its client",
    sentence: "The payment of an unpaid order is accepted, so it becomes ready for picking.",
    how: [
      ["Changes", "The order becomes Ready for picking; its client gets the notice “Payment confirmed”."],
      ["See it on", "Available orders (at the end: the oldest come first), the Overview, and the New orders of Notifications."],
      ["Next", "Start picking it and scan its first unit."],
    ],
    fields: [{ name: "order", kind: "select", label: "Order", empty: "No order waits for payment.", options: () => tools.unpaidOrders() }],
    button: "Accept the payment",
    run: (v) => tools.payOrder(v.order),
  },
  {
    id: "loseAnswer",
    stage: 1,
    title: "Lose the answer of the next picking change",
    sentence: "Your next scan, reversal, packing or pickup list is saved, but its answer never reaches the page.",
    how: [
      ["Changes", "Only the next picking change: it is recorded, then the page waits in vain for the answer."],
      ["See it on", "The picking task: “The answer did not arrive …” and “Retry the same scan”. Every other picking control is blocked until then."],
      ["Next", "Retry. The saved answer comes back, and the unit is counted once."],
    ],
    fields: [],
    button: "Lose the next answer",
    run: () => tools.loseNextPickingAnswer(),
  },
  {
    id: "decideShortage",
    stage: 2,
    title: "Decide a shortage case as an Admin",
    sentence: "An Admin waits for restock, or cancels the order and refunds it in full.",
    how: [
      ["Changes", "Wait for restock: the case waits, and packing stays blocked until you resolve it after restock. Cancel and refund: the order is cancelled and its task closed."],
      ["See it on", "The picking task (its shortage part), My orders, and Notifications (the reporter gets a notice)."],
    ],
    fields: [
      { name: "case", kind: "select", label: "Shortage case", empty: "No shortage case is open. Report one on a picking task first.", options: () => tools.openShortageCases() },
      { name: "decision", kind: "select", label: "Decision", empty: "", options: () => [{ value: "WAIT_FOR_RESTOCK", label: "Wait for restock" }, { value: "CANCEL_AND_REFUND", label: "Cancel and refund" }] },
    ],
    button: "Record the decision",
    run: (v) => tools.decideShortage(v.case, v.decision as "WAIT_FOR_RESTOCK"),
  },
  {
    id: "reassign",
    stage: 2,
    title: "Reassign a picking task to me as an Admin",
    sentence: "The task of another worker becomes yours, with its saved progress and history.",
    how: [
      ["Changes", "The old assignment ends and a new one starts for you. You and the old worker get a notification."],
      ["See it on", "My orders and the picking task (“This task was reassigned to you …”, the flag Reassigned)."],
    ],
    fields: [{ name: "order", kind: "select", label: "Picking task", empty: "No other worker has a task in progress.", options: () => tools.othersTasks() }],
    button: "Reassign to me",
    run: (v) => tools.reassignToMe(v.order),
  },
  {
    id: "claim",
    stage: 3,
    title: "Claim a pickup list as a Delivery Worker",
    sentence: "A Delivery Worker scans the list QR and becomes its one collector.",
    how: [
      ["Changes", "The list becomes Claimed. No order and no package changes yet."],
      ["See it on", "Pickup lists (Lists) and the pickup list page."],
      ["Next", "Collect a package of the list, or record that it cannot be collected."],
    ],
    fields: [
      { name: "list", kind: "select", label: "Pickup list", empty: "No pickup list is open. Create one on Pickup lists first.", options: () => tools.openLists() },
      { name: "driver", kind: "select", label: "Delivery Worker", empty: "", options: () => tools.DRIVERS.map((d) => ({ value: d, label: d })) },
    ],
    button: "Claim the list",
    run: (v) => tools.claimList(v.list, v.driver),
  },
  {
    id: "collect",
    stage: 3,
    title: "Collect a package as a Delivery Worker",
    sentence: "The Delivery Worker of a claimed list scans one package, or records that it cannot be collected.",
    how: [
      ["Changes", "Collected: the order becomes Shipped, the package leaves the warehouse, and physical and reserved stock fall together. Cannot collect: a collection problem on Pickup lists."],
      ["See it on", "Pickup lists, the pickup list page, Stock, and the client’s tracking."],
    ],
    fields: [
      { name: "package", kind: "select", label: "Package", empty: "No package waits on a claimed list. Claim a list first.", options: () => tools.pendingPackages() },
      {
        name: "outcome",
        kind: "select",
        label: "Outcome",
        empty: "",
        options: () => [{ value: "COLLECTED", label: "Collected" }, ...tools.CANNOT_COLLECT_REASONS.map((r) => ({ value: `CANNOT_COLLECT:${r.value}`, label: `Cannot collect: ${r.label.toLowerCase()}` }))],
      },
    ],
    button: "Record the collection",
    run: (v) => (v.outcome === "COLLECTED" ? tools.collectPackage(v.package, "COLLECTED", "") : tools.collectPackage(v.package, "CANNOT_COLLECT", v.outcome.split(":")[1])),
  },
  {
    id: "return",
    stage: 4,
    title: "Report a return as a Delivery Worker",
    sentence: "The Delivery Worker who holds a package brings it back to the warehouse.",
    how: [
      ["Changes", "Out for delivery: the attempt fails (client not home) and the client is told. Shipped: a return before any attempt. The return waits for the warehouse."],
      ["See it on", "Returns, then Receive return to check the package."],
    ],
    fields: [{ name: "order", kind: "select", label: "Order", empty: "No package is with a Delivery Worker.", options: () => tools.returnableOrders() }],
    button: "Report the return",
    run: (v) => tools.reportReturn(v.order),
  },
];

function ToolCard({ spec }: { spec: ToolSpec }) {
  useDbVersion();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const titleID = `tool-${spec.id}`;
  useFocusFirstInvalid(result && !result.ok && result.field ? result : null, formRef);

  const options = Object.fromEntries(spec.fields.filter((f) => f.kind === "select").map((f) => [f.name, (f as Extract<FieldSpec, { kind: "select" }>).options()]));
  // A chosen value that is gone (the order moved on) falls back to the first one.
  const current = (name: string) => {
    const list = options[name];
    if (!list) return values[name] ?? "";
    return list.some((o) => o.value === values[name]) ? values[name] : (list[0]?.value ?? "");
  };
  const missing = spec.fields.find((f) => f.kind === "select" && options[f.name].length === 0) as Extract<FieldSpec, { kind: "select" }> | undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (missing) return;
    setBusy(true);
    setResult(null);
    const filled = Object.fromEntries(spec.fields.map((f) => [f.name, current(f.name)]));
    const answer = await spec.run(filled);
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
              const error = result && !result.ok && result.field === field.name ? result.message : null;
              if (field.kind === "select") {
                const list = options[field.name];
                if (list.length === 0) return <p key={field.name} className="rounded-control bg-sunken px-3 py-2.5 text-small text-ink-muted">{field.empty}</p>;
                return (
                  <SelectField
                    key={field.name}
                    id={`${spec.id}-${field.name}`}
                    label={field.label}
                    value={current(field.name)}
                    onChange={(v) => setValues((s) => ({ ...s, [field.name]: v }))}
                    options={list}
                    help={field.help}
                    error={error}
                  />
                );
              }
              return (
                <TextField
                  key={field.name}
                  id={`${spec.id}-${field.name}`}
                  label={field.label}
                  optional={field.optional}
                  value={values[field.name] ?? ""}
                  onChange={(v) => setValues((s) => ({ ...s, [field.name]: v }))}
                  placeholder={field.placeholder}
                  help={field.help}
                  error={error}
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
          {result && (result.ok || !result.field || !spec.fields.some((f) => f.name === result.field)) && <InlineMessage kind={result.ok ? "success" : "error"}>{result.message}</InlineMessage>}
        </div>
      </form>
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
        count="These tools exist only in test mode. Each one does what a client, an Admin or a Delivery Worker would do, so you can see the result on the Warehouse page it names."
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
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
