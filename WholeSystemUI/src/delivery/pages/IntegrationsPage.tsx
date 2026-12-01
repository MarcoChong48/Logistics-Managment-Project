// Decisions and integrations (reference page, MASTER 19.4): what the Delivery workspace is connected to, the Delivery
// team's Plan B decisions (U-01 to U-16) with how far each is built, the private proof storage and the Delivery
// settings. The current pages show the same four blocks.

import { FactList, InlineMessage, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge, TimeText } from "../../shared/components/ui";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { useLoad } from "../../shared/lib/useLoad";
import { readWorkspace } from "../api/delivery";
import type { Decision } from "../api/types";
import { LoadFailed, PageLoading } from "../components/PageStates";

export function IntegrationsPage() {
  const workspace = useLoad(readWorkspace, [], { live: false });
  if (workspace.status === "loading") return <PageLoading title="Decisions and integrations" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Decisions and integrations" message={workspace.message} onRetry={workspace.reload} />;
  const ws = workspace.data;
  const s = ws.settings;
  const health = ws.storageHealth;
  const built = ws.decisions.filter((d) => d.status === "LOCAL_IMPLEMENTATION").length;

  const columns: Column<Decision>[] = [
    { key: "id", title: "Decision", mobile: "title", cell: (d) => <span className="whitespace-nowrap">{d.id}, plan {d.plan}</span> },
    { key: "status", title: "Status", mobile: "aside", cell: (d) => <StatusBadge word={d.status} /> },
    {
      key: "choice",
      title: "Choice",
      mobile: "wide",
      className: "min-w-[320px]",
      cell: (d) => (
        <div>
          <p className="font-semibold">{d.choice}</p>
          <p className="text-small text-ink-muted">{d.reason}</p>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Decisions and integrations" count={`${built} of ${ws.decisions.length} decisions built here; ${ws.integrations.filter((i) => i.status === "CONNECTED").length} of ${ws.integrations.length} integrations connected.`} />
      <div className="space-y-5 lg:space-y-6">
        <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-2">
          <Slip labelledBy="integrationsTitle">
            <SlipHeader title="Team integrations" titleID="integrationsTitle" count={ws.integrations.length} />
            <ul className="divide-y divide-line">
              {ws.integrations.map((i) => (
                <li key={i.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3.5 md:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{i.name}</p>
                    <p className="text-small text-ink-muted">{i.detail}</p>
                  </div>
                  <StatusBadge word={i.status} />
                </li>
              ))}
            </ul>
          </Slip>
          <div className="grid content-start gap-5 lg:gap-6">
            <Slip labelledBy="storageTitle">
              <SlipHeader title="Private proof storage" titleID="storageTitle" />
              <SlipBody className="flex flex-col gap-3">
                {health ? (
                  <>
                    <FactList
                      columns={2}
                      facts={[
                        ["Where proof is kept", health.privateLocalStorage ? "Private storage on the server" : "Not set"],
                        ["Cloud storage", health.cloudConnector === "Place holder" ? "Not built yet" : health.cloudConnector],
                        ["Last retention check", health.lastCleanupAt ? <TimeText key="t" time={health.lastCleanupAt} /> : "Waiting for the first check"],
                      ]}
                    />
                    {health.lastError && <InlineMessage kind="error">{health.lastError}</InlineMessage>}
                  </>
                ) : (
                  <p className="text-ink-muted">Proof storage is not switched on.</p>
                )}
              </SlipBody>
            </Slip>
            <Slip labelledBy="settingsTitle">
              <SlipHeader title="Delivery settings" titleID="settingsTitle" />
              <SlipBody>
                <FactList
                  columns={2}
                  facts={[
                    ["Largest proof picture", `${Math.round(s.photoLimitBytes / 1_048_576)} MB`],
                    ["Review of a list without a scan", `After ${s.staleClaimMinutes} min`],
                    ["Review of repeated failures", `From ${s.reviewFailureCount} failed attempts`],
                    ["Client reminder and final review", `${s.reminderDays} and ${s.finalReviewDays} days after a return`],
                  ]}
                />
              </SlipBody>
            </Slip>
          </div>
        </div>
        <Slip labelledBy="decisionsTitle">
          <SlipHeader title="Plan B decisions" titleID="decisionsTitle" count={ws.decisions.length} />
          <DataTable columns={columns} rows={ws.decisions} rowKey={(d) => d.id} label="Plan B decisions" />
        </Slip>
      </div>
    </>
  );
}
