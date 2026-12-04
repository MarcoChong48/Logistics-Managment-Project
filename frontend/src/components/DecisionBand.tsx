import { useId, type ReactNode } from "react";

/**
 * What waits for the Admin on one thing (MASTER 19.1): the first block of its page. It says what happened and holds the decision.
 * The apricot of "your turn", never red: nobody who reads it did anything wrong.
 */
export function DecisionBand({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  const titleID = useId();
  return (
    <section aria-labelledby={titleID} className="mb-5 rounded-card border border-[#f3d7b8] bg-apricot-tint px-4 py-4 md:px-5">
      <div className="flex flex-col gap-x-8 gap-y-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 max-w-[75ch]">
          <h2 id={titleID} className="text-card-title font-[650]">
            {title}
          </h2>
          <div className="mt-1 space-y-1 [overflow-wrap:anywhere]">{children}</div>
        </div>
        {action && <div className="flex shrink-0 flex-wrap gap-2 max-md:[&>*]:w-full">{action}</div>}
      </div>
    </section>
  );
}
