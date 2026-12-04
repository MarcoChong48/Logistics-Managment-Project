// The deliveries an Admin reviews because they failed more than once (MASTER 19.4). The worker only needs to know.

import { Flag, TextLink, TimeText } from "../../shared/components/ui";
import type { Review, Workspace } from "../api/types";
import { packageIDOf } from "../lib/words";

export function ReviewRows({ reviews, workspace }: { reviews: Review[]; workspace: Workspace }) {
  return (
    <ul className="divide-y divide-line">
      {reviews.map((r) => {
        const id = packageIDOf(workspace, r.reference);
        return (
          <li key={r.id} className="px-4 py-3.5 md:px-5">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">The delivery of package {id} failed more than once</span>
                <Flag family="waiting">Review</Flag>
              </p>
              <TimeText time={r.createdAt} className="text-small text-ink-muted" />
            </div>
            <p className="mt-0.5 text-ink-muted">An Admin looks into it. Your own steps stay the same.</p>
            <TextLink to={`/delivery/deliveries/${r.reference}`} className="mt-2 inline-block">
              Open package {id}
            </TextLink>
          </li>
        );
      })}
    </ul>
  );
}
