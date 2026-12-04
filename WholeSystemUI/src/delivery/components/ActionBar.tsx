// The bar at the thumb (MASTER 19.4, "Outcome bar"): below 768 px the main button of a page stands here, whatever the page scrolls to.
// While an answer is not known, its retry is the one thing left to do, so it takes the place of the button.

import type { ReactNode } from "react";
import { useWaitingChange } from "../lib/usePendingChange";
import { LostAnswer } from "./LostAnswer";

export function ActionBar({ children }: { children: ReactNode }) {
  const { pending } = useWaitingChange();
  return (
    <>
      {/* Room at the end of the page, so the bar never covers its last line. */}
      <div aria-hidden="true" className={pending ? "h-40" : "h-8"} />
      <div data-tall={pending ? "" : undefined} className="lms-action-bar fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 shadow-raised">
        {pending ? <LostAnswer inBar /> : children}
      </div>
    </>
  );
}
