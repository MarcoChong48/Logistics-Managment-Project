// The problem list (MASTER 19.2): after a refused save of a form page, every problem as a link that moves
// focus to its field. It sits in an always-present live region, so a screen reader reads it when it appears.

import { AlertTriangle } from "lucide-react";

export interface Problem {
  /** The id of the field to focus. */
  fieldID: string;
  text: string;
}

export function ProblemList({ id, title, problems }: { id?: string; title: string; problems: Problem[] }) {
  return (
    <div id={id} aria-live="polite">
      {problems.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-control bg-danger-tint px-3.5 py-2.5 text-problem-fg">
          <AlertTriangle aria-hidden="true" className="mt-px size-[18px] shrink-0" />
          <div className="min-w-0">
            <p className="font-semibold">{title}</p>
            <ul className="mt-1 space-y-1">
              {problems.map((problem) => (
                <li key={problem.fieldID + problem.text}>
                  <a
                    href={`#${problem.fieldID}`}
                    onClick={(event) => {
                      event.preventDefault();
                      const field = document.getElementById(problem.fieldID);
                      field?.focus();
                      field?.scrollIntoView({ block: "center" });
                    }}
                    className="font-medium underline decoration-problem-fg/40 underline-offset-[3px] hover:decoration-problem-fg pointer-coarse:inline-block pointer-coarse:py-1"
                  >
                    {problem.text}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
