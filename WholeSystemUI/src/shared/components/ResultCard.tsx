// The result card (MASTER 19.2): replaces a form after it succeeded when the next step matters more than the
// form. A pale green circle with a tick, the title naming the result, a fact list, and the next step as the
// one main button with secondary links.

import { forwardRef, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { FactList } from "./ui";

export const ResultCard = forwardRef<HTMLElement, { title: string; children?: ReactNode; facts: Array<[string, ReactNode]>; actions: ReactNode }>(function ResultCard({ title, children, facts, actions }, ref) {
  return (
    <section ref={ref} tabIndex={-1} aria-labelledby="result-card-title" className="rounded-card border border-line bg-surface px-4 py-5 md:px-6 md:py-6">
      <div className="flex items-start gap-3.5">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-done-bg text-done-fg">
          <CheckCircle2 aria-hidden="true" className="size-6" />
        </span>
        <div className="min-w-0">
          <h2 id="result-card-title" className="text-section-title font-[650] [overflow-wrap:anywhere]">
            {title}
          </h2>
          {children && <div className="mt-1 text-ink-muted">{children}</div>}
        </div>
      </div>
      <FactList facts={facts} columns={3} className="mt-5 border-t border-line pt-4" />
      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center [&>*]:max-sm:w-full">{actions}</div>
    </section>
  );
});
