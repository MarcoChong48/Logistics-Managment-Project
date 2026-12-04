// Record outcome (form page, MASTER 11.4, 11.9 and 19.4): what happened at the door. Two tabs: "Delivered" with the two
// capture boxes (a signature or a photo is needed) and "Failed" with the reason and a note. Each tab's main button opens
// a confirm window that names the order and lists what changes. After Step C: the capture box is the one choice of
// proof (earlier captures wait under a disclosure), and on a phone the main button stays in a bar at the bottom.

import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ChevronDown } from "lucide-react";
import { BackLink, Button, InlineMessage, MessagePlace, Note, PageHeader, Slip, SlipBody, SlipHeader, TimeText } from "../../shared/components/ui";
import { Tabs } from "../../shared/components/Tabs";
import { CaptureBox } from "../../shared/components/CaptureBox";
import { isOver } from "../../shared/components/ChangedByAdmin";
import { ConfirmDialog, afterClose } from "../../shared/components/ConfirmDialog";
import { SelectField, TextAreaField } from "../../shared/components/form";
import { useToast } from "../../shared/components/Toast";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useListParams } from "../../shared/lib/useListParams";
import { useWideTables } from "../../shared/lib/useMediaQuery";
import { formatAge, formatClock } from "../../shared/lib/format";
import { now } from "../../shared/lib/clock";
import { fail, ok } from "../../shared/lib/result";
import { recordOutcome, uploadProof } from "../api/delivery";
import type { Proof, ProofType, Task } from "../api/types";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { ActionBar } from "../components/ActionBar";
import { DeliveringTo } from "../components/DeliveringTo";
import { Change } from "../components/Dialogs";
import { LostAnswer } from "../components/LostAnswer";
import { OrderChanged } from "../components/OrderChanged";
import { OrderCode } from "../components/OrderCode";
import { ProofWindow } from "../components/ProofWindow";
import { ATTEMPTS_UNAVAILABLE, CLIENT_WORDS, FAILURE_OPTIONS, FAILURE_WORDS, PROOFS_UNAVAILABLE, packageIDOf, proofWords } from "../lib/words";
import { isLost, lostWords, usePendingChange, useWaitingChange } from "../lib/usePendingChange";

const IMAGE_TYPES = ["image/jpeg", "image/png"];

export function RecordOutcomePage() {
  const { reference = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const wide = useWideTables();
  const workspace = useDeliveryWorkspace();
  const { values, set } = useListParams({ outcome: "delivered" });
  const task = workspace.data?.tasks.find((t) => t.orderReference === reference) ?? null;
  const packageId = workspace.data ? packageIDOf(workspace.data, reference) : undefined;
  const change = usePendingChange(`package:${packageId ?? reference}`);
  const attempt = workspace.data?.attempts.find((a) => a.id === task?.activeAttemptId) ?? null;
  const proofs = useMemo(() => attempt?.proofs ?? [], [attempt]);

  // The proof of each kind used for this delivery: the newest saved one, until the person takes another or removes it.
  const [pick, setPick] = useState<Partial<Record<ProofType, string | null>>>({});
  const [saving, setSaving] = useState<ProofType | null>(null);
  const [boxError, setBoxError] = useState<{ type: ProofType; text: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [previewID, setPreviewID] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"delivered" | "failed" | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [recorded, setRecorded] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const { pending } = useWaitingChange();

  // A typed reason or note is lost when the page closes: the browser asks first (Web Interface Guidelines, Step D).
  const typed = !recorded && (reason !== "" || note.trim() !== "");
  useEffect(() => {
    if (!typed) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [typed]);

  const back = <BackLink to={`/delivery/deliveries/${reference}`} className="max-w-full whitespace-normal! [overflow-wrap:anywhere]">Back to {packageId ? `package ${packageId}` : `order ${reference}`}</BackLink>;
  if (workspace.status === "loading") return <PageLoading title="Record outcome" back={back} />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Record outcome" message={workspace.message} onRetry={workspace.reload} back={back} />;
  if (over)
    return (
      <>
        <PageHeader back={back} title="Record outcome" />
        <OrderChanged over={{ reference, message: over }} workspace={workspace.data} link />
      </>
    );
  if (!workspace.data.capabilities.attempts)
    return <Refused title="Record outcome" back={back} message={ATTEMPTS_UNAVAILABLE} sentence="You can still view your deliveries and their history." action={{ to: "/delivery/deliveries", label: "Back to my deliveries" }} />;
  if (!task || !(task.canDeliver || task.canFail))
    return (
      <>
        <Refused title="Record outcome" back={back} message={`No delivery of order ${reference} is on the way with you.`} sentence="An outcome is recorded only for a delivery you started. Start it on My deliveries first." action={{ to: "/delivery/deliveries", label: "Back to my deliveries" }} />
        <LostAnswer className="mt-5" />
      </>
    );

  const t: Task = task;
  const blocked = pending ? "Retry the last change first." : null;
  const current = (type: ProofType): Proof | null => (type in pick ? (proofs.find((p) => p.id === pick[type]) ?? null) : (proofs.filter((p) => p.type === type).at(-1) ?? null));
  const signature = current("SIGNATURE");
  const photo = current("PHOTO");
  const selected = [signature, photo].filter((p): p is Proof => p !== null).map((p) => p.id);
  const earlier = proofs.filter((p) => !selected.includes(p.id));
  const preview = proofs.find((p) => p.id === previewID && p.url);
  const limitBytes = workspace.data.settings.photoLimitBytes;
  const limitMB = Math.round(limitBytes / 1_048_576);
  const proofBlocked = workspace.data.capabilities.proofs ? blocked : PROOFS_UNAVAILABLE;

  const capture = async (type: ProofType, file: File) => {
    if (proofBlocked) return;
    setBoxError(null);
    setSaved(null);
    if (!IMAGE_TYPES.includes(file.type)) return setBoxError({ type, text: "Choose a JPEG or PNG picture." });
    if (file.size > limitBytes) return setBoxError({ type, text: `Choose a picture no larger than ${limitMB} MB.` });
    setSaving(type);
    await change.run({
      what: `the ${proofWords(type).toLowerCase()} of package ${t.id}`,
      retryLabel: `Retry saving the ${proofWords(type).toLowerCase()}`,
      send: (id) => uploadProof(t.id, type, file, id),
      after: (result) => {
        if (result.ok && result.data) {
          const id = result.data.id;
          setPick((now) => ({ ...now, [type]: id }));
          setSaved(`${proofWords(type)} saved.`);
        } else if (isOver(result.code)) setOver(result.message);
        else if (!result.ok) setBoxError({ type, text: result.message });
      },
    });
    setSaving(null);
  };

  const record = async (outcome: "DELIVERED" | "FAILED") => {
    const input = outcome === "DELIVERED" ? { outcome, reason: null, note: null, proofIds: selected } : { outcome, reason, note: note.trim(), proofIds: [] as string[] };
    const result = await change.run({
      what: `the outcome of package ${t.id}`,
      retryLabel: "Retry the outcome",
      confirmation: outcome,
      send: (id) => recordOutcome(t.id, input, id),
      after: (answer) => {
        if (!answer.ok) return;
        setRecorded(true);
        if (outcome === "DELIVERED") {
          // The Overview shows the delivered band with today's count and the next stop (after Step C).
          navigate(`/delivery/overview?done=${t.orderReference}`);
        } else {
          afterClose(() => toast.show("success", `The failed delivery of package ${t.id} is saved. Hand it back next.`));
          navigate(`/delivery/deliveries/${t.orderReference}`);
        }
      },
    });
    if (isOver(result.code)) {
      setRecorded(true);
      setOver(result.message);
      return ok("");
    }
    return isLost(result) ? fail(lostWords(`the outcome of package ${t.id}`)) : result;
  };

  const since = attempt?.startedAt ?? null;
  const failedTab = values.outcome === "failed";
  const needsNote = reason === "OTHER";
  const failReady = reason !== "" && (!needsNote || note.trim().length > 0);
  const failMissing = reason === "" ? "Choose a reason first." : "Type a note first: it is needed for Other.";
  const proofLine = [signature ? "the signature" : null, photo ? "the photo" : null].filter(Boolean).join(" and ");
  const mainBlocked = failedTab ? !failReady || Boolean(blocked) : selected.length === 0 || Boolean(blocked);
  const mainReason = blocked ?? (failedTab ? (!failReady ? failMissing : null) : selected.length === 0 ? "Add a signature or a photo first." : null);

  // The tab's one main button: at the end of the tab from 768 px, in a bar at the bottom of a phone.
  const mainAction = (
    <div className="flex flex-col gap-2">
      <Button level="main" className="w-full sm:w-auto sm:self-start" blocked={mainBlocked} aria-describedby={mainReason ? "outcomeBlocked" : undefined} onClick={() => setConfirm(failedTab ? "failed" : "delivered")}>
        {failedTab ? "Record failed attempt" : "Confirm delivered"}
      </Button>
      {mainReason && (
        <p id="outcomeBlocked" className="text-small font-semibold text-ink-muted">
          {mainReason}
        </p>
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        back={back}
        title="Record outcome"
        count={
          <>
            Package {t.id}, order <OrderCode reference={t.orderReference} />
            {since ? `, on the way since ${formatClock(since)} (${formatAge(since, now())})` : ""}.
          </>
        }
      />

      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-5 lg:gap-6">
          {wide && <LostAnswer />}
          <Slip labelledBy="outcomeTitle">
            <h2 id="outcomeTitle" className="sr-only">
              Outcome
            </h2>
            <div className="px-2 pt-1 md:px-3">
              <Tabs label="Outcome" active={failedTab ? "failed" : "delivered"} onChange={(id) => set({ outcome: id })} tabs={[{ id: "delivered", label: "Delivered" }, { id: "failed", label: "Failed" }]} />
            </div>

            {!failedTab ? (
              <div id="delivered-panel" role="tabpanel" aria-labelledby="delivered-tab">
                <SlipBody className="flex flex-col gap-5">
                  <div className="grid gap-5 md:grid-cols-2">
                    <CaptureBox
                      kind="signature"
                      label="Recipient signature"
                      image={signature ? { url: signature.url ?? "", time: signature.createdAt } : null}
                      busy={saving === "SIGNATURE"}
                      error={boxError?.type === "SIGNATURE" ? boxError.text : null}
                      blockedReason={proofBlocked}
                      onCapture={(file) => void capture("SIGNATURE", file)}
                      onRemove={() => setPick((now) => ({ ...now, SIGNATURE: null }))}
                    />
                    <CaptureBox
                      kind="photo"
                      label="Delivery photo"
                      help={`JPEG or PNG, up to ${limitMB} MB.`}
                      image={photo ? { url: photo.url ?? "", time: photo.createdAt } : null}
                      busy={saving === "PHOTO"}
                      error={boxError?.type === "PHOTO" ? boxError.text : null}
                      blockedReason={proofBlocked}
                      onCapture={(file) => void capture("PHOTO", file)}
                      onRemove={() => setPick((now) => ({ ...now, PHOTO: null }))}
                    />
                  </div>
                  <MessagePlace message={saved ? { kind: "success", text: saved } : null} />
                  {earlier.length > 0 && (
                    <details className="group rounded-control border border-line">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3.5 text-label font-semibold text-teal-hover hover:bg-hover [&::-webkit-details-marker]:hidden">
                        <span>Earlier captures ({earlier.length})</span>
                        <ChevronDown aria-hidden="true" className="size-4 text-ink-muted transition-transform duration-[140ms] group-open:rotate-180" />
                      </summary>
                      <ul className="divide-y divide-line border-t border-line">
                        {earlier.map((p) => (
                          <li key={p.id} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3.5 py-2">
                            <span>
                              {proofWords(p.type)}, saved <TimeText time={p.createdAt} />
                            </span>
                            <span className="flex gap-2">
                              <Button small level="quiet" onClick={() => setPreviewID(p.id)} aria-label={`Show the ${proofWords(p.type).toLowerCase()} saved at ${formatClock(p.createdAt)}`}>
                                Show
                              </Button>
                              <Button small onClick={() => setPick((now) => ({ ...now, [p.type]: p.id }))} aria-label={`Use this ${proofWords(p.type).toLowerCase()}, saved at ${formatClock(p.createdAt)}`}>
                                Use this {proofWords(p.type).toLowerCase()}
                              </Button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <Note>Proof stays private: only you see it, and only while this delivery is on the way. Can’t sign on the phone? Take a photo of the signed delivery note.</Note>
                  {wide && <div className="border-t border-line pt-4">{mainAction}</div>}
                </SlipBody>
              </div>
            ) : (
              <div id="failed-panel" role="tabpanel" aria-labelledby="failed-tab">
                <SlipBody className="flex flex-col gap-5">
                  <SelectField
                    label="Reason"
                    value={reason}
                    onChange={setReason}
                    options={[{ value: "", label: "Choose a reason" }, ...FAILURE_OPTIONS.map((value) => ({ value, label: FAILURE_WORDS[value] }))]}
                    help={reason ? `The client is told: “${CLIENT_WORDS[reason]}”` : "The client sees a standard sentence for the reason, never your note."}
                  />
                  <TextAreaField label={needsNote ? "Note (required for Other)" : "Note"} optional={!needsNote} value={note} onChange={setNote} maxLength={600} help="Stays with the attempt for the warehouse and the Admin. The client never sees it." />
                  <InlineMessage kind="information">You keep the package after a failed delivery. Hand it back to the warehouse next.</InlineMessage>
                  {wide && <div className="border-t border-line pt-4">{mainAction}</div>}
                </SlipBody>
              </div>
            )}
          </Slip>
        </div>

        <Slip labelledBy="toTitle" className="order-first xl:sticky xl:top-[84px] xl:order-none">
          <SlipHeader title="Delivering to" titleID="toTitle" />
          <SlipBody>
            <DeliveringTo task={t} />
          </SlipBody>
        </Slip>
      </div>

      {!wide && <ActionBar>{mainAction}</ActionBar>}

      {confirm === "delivered" && (
        <ConfirmDialog
          title={`Confirm delivery of package ${t.id}?`}
          confirmLabel="Confirm delivered"
          busyLabel="Recording…"
          onClose={() => setConfirm(null)}
          onConfirm={() => record("DELIVERED")}
          onSuccess={() => setConfirm(null)}
        >
          <p>
            Delivered to {t.recipientName}. Proof: {proofLine}.
          </p>
          <ul className="space-y-2">
            <Change>The order becomes Delivered and the client is told.</Change>
            <Change>Its delivery details and proof leave your pages.</Change>
          </ul>
        </ConfirmDialog>
      )}
      {confirm === "failed" && (
        <ConfirmDialog
          title={`Record the failed delivery of package ${t.id}?`}
          confirmLabel="Record failed attempt"
          busyLabel="Recording…"
          onClose={() => setConfirm(null)}
          onConfirm={() => record("FAILED")}
          onSuccess={() => setConfirm(null)}
        >
          <p>
            Reason: {FAILURE_WORDS[reason]}
            {note.trim() ? ", with your note" : ""}.
          </p>
          <ul className="space-y-2">
            <Change>The client is told: “{CLIENT_WORDS[reason]}”</Change>
            <Change>The order becomes Delivery failed. You keep the package: hand it back next.</Change>
          </ul>
        </ConfirmDialog>
      )}
      {preview && <ProofWindow proof={preview} onClose={() => setPreviewID(null)} />}
    </>
  );
}
