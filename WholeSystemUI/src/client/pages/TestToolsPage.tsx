// Test tools of the Client (tools page, MASTER 11.6), only in test mode. Each tool does to one of your own
// orders what another role or the payment provider would do, so every Client page state can be seen here.
// Built like AdminWebApp/src/pages/TestToolsPage.tsx: a stage list, one card per tool with "How to use".

import { useRef, useState, type FormEvent } from "react";
import * as tools from "../api/testTools";
import { db, useDbVersion } from "../../sample/store";
import type { ActionResult } from "../../shared/lib/result";
import { Button, Flag, InlineMessage, PageHeader, Slip } from "../../shared/components/ui";
import { HowToUse } from "../../shared/components/HowToUse";
import { SelectBox, SelectField, TextField } from "../../shared/components/form";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";
import { packageIsBack } from "../api/testTools";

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
  1: "Place an order",
  2: "Payment",
  3: "Warehouse and delivery",
  4: "After a failed delivery",
  5: "Refunds",
};

const myOrders = (statuses: string[], extra?: Parameters<typeof tools.ordersFor>[1]) => () => tools.ordersFor(statuses, extra);

const TOOLS: ToolSpec[] = [
  {
    id: "loseAnswer",
    stage: 1,
    title: "Lose the answer of the next order",
    sentence: "Your next order is saved, but its answer never reaches the page.",
    how: [
      ["Changes", "Only the next order you place: it is saved, then the page waits in vain for the answer."],
      ["See it on", "Place an order: the retry of the same order, “Start a different order”, and the question before you leave."],
      ["Next", "Retry the same order. It returns the order that was saved, never a second one."],
    ],
    fields: [],
    button: "Lose the next answer",
    run: () => tools.loseNextOrderAnswer(),
  },
  {
    id: "sellOut",
    stage: 1,
    title: "Sell out a product",
    sentence: "In 15 seconds, another order takes every available unit of a product.",
    how: [
      ["Changes", "15 seconds after you press the button, the available stock of the product becomes 0."],
      ["Next", "Open Place an order at once and type a quantity of the product. Place the order after the 15 seconds."],
      ["See it on", "Place an order: the order is refused, and the page asks you to refresh the product list first."],
    ],
    fields: [
      {
        name: "product",
        kind: "select",
        label: "Product",
        empty: "No product has stock left.",
        options: () =>
          db.products
            .filter((p) => p.listingStatus === "ACTIVE" && p.physicalStock - p.reservedStock > 0)
            .slice(0, 60)
            .map((p) => ({ value: String(p.productID), label: `${p.name} (${p.SKU})` })),
      },
    ],
    button: "Sell out in 15 seconds",
    run: (v) => tools.sellOut(v.product),
  },
  {
    id: "passDeadline",
    stage: 2,
    title: "Let the payment deadline pass",
    sentence: "An unpaid order reaches its 24-hour deadline and is cancelled.",
    how: [
      ["Changes", "The order is cancelled; items held by an open payment page are released."],
      ["See it on", "My orders (“Payment deadline passed”) and the order’s page."],
    ],
    fields: [{ name: "order", kind: "select", label: "Order", empty: "None of your orders waits for payment.", options: myOrders(["AWAITING_PAYMENT"]) }],
    button: "Let the deadline pass",
    run: (v) => tools.passDeadline(v.order),
  },
  {
    id: "moveOn",
    stage: 3,
    title: "Move an order to its next step",
    sentence: "Does the next step of a paid order, as the Warehouse Worker or the Delivery Worker would.",
    how: [
      ["Changes", "Ready for picking → Picking → Ready for pickup → Shipped → Out for delivery → Delivered. Shipped and Delivered send you a notification."],
      ["See it on", "The order’s journey, My orders, the Overview and Notifications."],
    ],
    fields: [{ name: "order", kind: "select", label: "Order", empty: "None of your orders is in progress. Pay for an order first.", options: myOrders(tools.MOVABLE) }],
    button: "Move to the next step",
    run: (v) => tools.moveOrderOn(v.order),
  },
  {
    id: "failDelivery",
    stage: 3,
    title: "Record a failed delivery",
    sentence: "An order that is out for delivery could not be delivered.",
    how: [
      ["Changes", "The order becomes Delivery failed with the reason you choose; you get a notification with the standard reason."],
      ["Next", "“Bring the package back”, then choose redelivery or cancellation on the order’s page."],
    ],
    fields: [
      { name: "order", kind: "select", label: "Order", empty: "None of your orders is out for delivery.", options: myOrders(["OUT_FOR_DELIVERY"]) },
      { name: "reason", kind: "select", label: "Reason the Delivery Worker records", empty: "", options: () => tools.FAILURE_REASONS.map((r) => ({ value: r, label: r })) },
    ],
    button: "Record the failed delivery",
    run: (v) => tools.failDelivery(v.order, v.reason),
  },
  {
    id: "returnPackage",
    stage: 4,
    title: "Bring the package back",
    sentence: "The package of a failed delivery is received back at the warehouse.",
    how: [
      ["Changes", "The package is back at the warehouse. Now you can change the delivery details and choose redelivery or cancellation."],
      ["See it on", "The order’s page: “Choose what happens next”."],
    ],
    fields: [{ name: "order", kind: "select", label: "Order", empty: "No package of yours is on its way back.", options: myOrders(["DELIVERY_FAILED"], (o) => !packageIsBack(o)) }],
    button: "Bring the package back",
    run: (v) => tools.returnPackage(v.order),
  },
  {
    id: "approveRequest",
    stage: 4,
    title: "Decide my request as an Admin",
    sentence: "An Admin approves or rejects your redelivery or cancellation request.",
    how: [
      ["Changes", "Approved redelivery: Ready for redelivery, the details are locked. Approved cancellation: Cancelled, a full refund is requested. Rejected: you can choose again."],
      ["Before", "Send a request on the order’s page."],
    ],
    fields: [
      { name: "order", kind: "select", label: "Order", empty: "None of your requests waits for review.", options: myOrders(["DELIVERY_FAILED"], (o) => db.instructions.some((i) => i.orderID === o.orderID && i.instructionStatus === "PENDING")) },
      {
        name: "decision",
        kind: "select",
        label: "Decision",
        empty: "",
        options: () => [
          { value: "APPROVE", label: "Approve" },
          { value: "REJECT", label: "Reject" },
        ],
      },
      { name: "reason", kind: "text", label: "Reason for a rejection", optional: true, placeholder: "e.g. the address is outside the delivery area", help: "Needed to reject, at least 5 characters." },
    ],
    button: "Decide the request",
    run: (v) => tools.decideRequest(v.order, v.decision as "APPROVE" | "REJECT", v.reason ?? ""),
  },
  {
    id: "confirmRefund",
    stage: 5,
    title: "Confirm a refund",
    sentence: "The payment provider confirms a refund that was requested.",
    how: [
      ["Changes", "The refund becomes Refunded with the time it was confirmed."],
      ["See it on", "The order’s page, “Payment and refunds”, and My orders."],
    ],
    fields: [{ name: "refund", kind: "select", label: "Refund", empty: "None of your refunds waits for the payment provider.", options: () => tools.openRefunds() }],
    button: "Confirm the refund",
    run: (v) => tools.confirmRefund(v.refund),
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
        count="These tools exist only in test mode. Each one changes one of your own orders, as another role or the payment provider would, so you can see the result on the page it names."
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
