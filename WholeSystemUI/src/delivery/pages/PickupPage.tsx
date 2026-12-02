// Pickup (work page, MASTER 11.1 and 19.4): claim the list assigned to you by scanning its QR at the warehouse, and
// see every list of yours with its collection progress. Claiming changes no order and no stock; each package changes
// hands when it is scanned on its list.

import { useSearchParams } from "react-router";
import { RefreshCw } from "lucide-react";
import { Button, ButtonLink, Flag, Note, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, AllClear, Part } from "../../shared/components/ui";
import { ClaimBox } from "../components/ClaimBox";
import { ProgressCount } from "../../shared/components/ProgressCount";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { startOfToday } from "../../shared/lib/clock";
import { formatTime, plural } from "../../shared/lib/format";
import type { PickupListView } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { collectedOn, countsOf, listLook, listName, waitingOn } from "../lib/words";

function ListRow({ list }: { list: PickupListView }) {
  const total = list.packages.length;
  const waiting = waitingOn(list);
  return (
    <li className="px-4 py-4 md:px-5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-part-title font-[650]">{listName(list.id)}</h3>
          <p className="mt-0.5 text-small tabular text-ink-muted">
            {list.status === "OPEN" ? `Assigned to you, made ${formatTime(list.createdAt)}. ${plural(total, "package")}.` : list.status === "CLAIMED" ? `Claimed ${formatTime(list.claimedAt)}. ${plural(total, "package")}.` : `Closed. ${plural(total, "package")}.`}
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-2">
          {list.stale && <Flag family="waiting">No scan for 30 min</Flag>}
          <StatusBadge look={listLook(list.status)} />
        </span>
      </div>
      {list.status === "OPEN" ? (
        <p className="mt-3">Scan its QR at the warehouse to claim it.</p>
      ) : (
        <ProgressCount
          id={`listProgress-${list.id}`}
          className="mt-3 max-w-[420px]"
          compact
          done={collectedOn(list)}
          total={total}
          words="packages collected"
          left={waiting > 0 ? `${waiting} still to collect` : list.status === "CLOSED" ? "The list is closed" : "Nothing left to scan. Close the list."}
          complete="Every package is collected"
        />
      )}
      <div className="mt-3.5">
        <ButtonLink small to={`/delivery/pickup/${list.id}`} aria-label={`${list.status === "CLAIMED" && waiting > 0 ? "Collect packages" : "Open list"}: ${listName(list.id).toLowerCase()}`}>
          {list.status === "CLAIMED" && waiting > 0 ? "Collect packages" : "Open list"}
        </ButtonLink>
      </div>
    </li>
  );
}

export function PickupPage() {
  const workspace = useDeliveryWorkspace();
  const [params] = useSearchParams();
  const askedToClaim = params.get("claim") === "1";

  if (workspace.status === "loading") return <PageLoading title="Pickup" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Pickup" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const c = countsOf(ws, startOfToday());
  const active = ws.pickupLists.filter((l) => l.status !== "CLOSED");
  const closed = ws.pickupLists.filter((l) => l.status === "CLOSED");
  const ordered = [...active.filter((l) => l.status === "OPEN"), ...active.filter((l) => l.status === "CLAIMED")];

  return (
    <>
      <PageHeader
        title="Pickup"
        count={c.pickup === 0 ? "Nothing to claim or collect. All clear." : [c.listsToClaim > 0 ? `${plural(c.listsToClaim, "list")} to claim` : null, c.packagesToCollect > 0 ? `${plural(c.packagesToCollect, "package")} to collect` : null].filter(Boolean).join(", ") + "."}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={workspace.reload}>
            Refresh
          </Button>
        }
      />
      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Slip labelledBy="claimTitle">
          <SlipHeader title="Claim a pickup list" titleID="claimTitle" />
          <SlipBody className="flex flex-col gap-4">
            <ClaimBox openCamera={askedToClaim} unavailable={!ws.capabilities.pickup} />
            <Note>Claiming changes no order and no stock. Each package changes hands when you scan it on its list.</Note>
          </SlipBody>
        </Slip>

        <Slip labelledBy="listsTitle">
          <SlipHeader title="Your pickup lists" titleID="listsTitle" count={ordered.length} />
          {ordered.length === 0 ? (
            <AllClear title="All clear">No list is assigned to you. When the warehouse makes one for you, it appears here.</AllClear>
          ) : (
            <ul className="divide-y divide-line">
              {ordered.map((list) => (
                <ListRow key={list.id} list={list} />
              ))}
            </ul>
          )}
          {closed.length > 0 && (
            <div className="border-t border-line px-4 py-4 md:px-5">
              <Part title="Closed lists" count={closed.length}>
                <ul className="divide-y divide-line">
                  {closed.map((list) => (
                    <ListRow key={list.id} list={list} />
                  ))}
                </ul>
              </Part>
            </div>
          )}
        </Slip>
      </div>
    </>
  );
}
