import { ApiError, postForm, requestJson } from "../../shared/api/http";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { handleLiveAccessError, readLiveSession } from "../../shared/liveSession";
import { FAILURE_WORDS } from "../lib/words";
import { ANSWER_LOST, type Attempt, type Notice, type PickupListView, type Proof, type ProofType, type RetainedSummary, type ReturnRecord, type Review, type StorageHealth, type Workspace } from "./types";

const DELIVERY_API = "/api/delivery";
const REQUEST_TIMEOUT_MS = 30_000;

type WithWireDates<T, K extends keyof T> = Omit<T, K> & {
  [P in K]: null extends T[P] ? string | null : string;
};

type WireProof = WithWireDates<Proof, "createdAt">;
type WireAttempt = WithWireDates<Omit<Attempt, "proofs">, "startedAt" | "endedAt"> & { proofs: WireProof[] };
type WireReview = WithWireDates<Review, "createdAt">;
type WireWorkspace = Omit<Workspace, "pickupLists" | "attempts" | "returns" | "notifications" | "reviews" | "reviewQueue" | "retainedSummaries" | "storageHealth"> & {
  pickupLists: WithWireDates<PickupListView, "createdAt" | "claimedAt">[];
  attempts: WireAttempt[];
  returns: WithWireDates<ReturnRecord, "createdAt" | "receivedAt">[];
  notifications: WithWireDates<Notice, "createdAt">[];
  reviews: WireReview[];
  reviewQueue: WireReview[];
  retainedSummaries: WithWireDates<RetainedSummary, "eventAt">[];
  storageHealth: WithWireDates<StorageHealth, "lastCleanupAt"> | null;
};

type CollectionProblem = { packageId: string; reason: string; note: string };
type Outcome = { outcome: "DELIVERED" | "FAILED"; reason: string | null; note: string | null; proofIds: string[] };

let workspaceVersion = 0;
let workspaceRead: { identity: string; promise: Promise<ActionResult<Workspace>> } | undefined;
const listeners = new Set<() => void>();

export const getDeliveryWorkspaceVersion = () => workspaceVersion;

export function subscribeToDeliveryWorkspace(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function invalidateWorkspace() {
  workspaceRead = undefined;
  workspaceVersion += 1;
  listeners.forEach((listener) => listener());
}

async function withDeadline<T>(send: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new ApiError("The server’s answer timed out.", 0, ANSWER_LOST));
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([send(controller.signal), deadline]);
  } finally {
    clearTimeout(timeout);
  }
}

function asFailure<T>(error: unknown, write = false): ActionResult<T> {
  if (!(error instanceof ApiError)) return fail("Could not complete the request. Try again.");
  const { message, status, field } = error;
  const code = error.code === "DELIVERY_FORBIDDEN" ? "SHARED_ACCESS_DENIED" : error.code;
  handleLiveAccessError({ status, code });
  if (write && (status === 0 || status >= 500 || (status === 200 && code === "SHARED_UNEXPECTED_ERROR"))) {
    return fail("The answer did not arrive.", { code: ANSWER_LOST, status: 0 });
  }
  return fail(message, {
    status,
    code,
    field: field ?? (message === "Add a note for Other." ? "note" : message === "Choose a delivery failure reason." ? "reason" : undefined),
  });
}

const toOptionalTime = (value: string | null) => value === null ? null : Date.parse(value);
const toReview = (review: WireReview): Review => ({ ...review, createdAt: toOptionalTime(review.createdAt) });

function toNotice(notice: WireWorkspace["notifications"][number]): Notice {
  const rawCode = notice.type === "DELIVERY_FAILED" ? /^Delivery failed: ([A-Z_]+)\.$/.exec(notice.message)?.[1] : undefined;
  const reason = rawCode ? FAILURE_WORDS[rawCode] : undefined;
  return { ...notice, createdAt: Date.parse(notice.createdAt), message: reason ? `Delivery failed: ${reason}.` : notice.message };
}

function toWorkspace(wire: WireWorkspace): Workspace {
  return {
    ...wire,
    pickupLists: wire.pickupLists.map((list) => ({ ...list, createdAt: Date.parse(list.createdAt), claimedAt: toOptionalTime(list.claimedAt) })),
    attempts: wire.attempts.map((attempt) => ({
      ...attempt,
      startedAt: Date.parse(attempt.startedAt),
      endedAt: toOptionalTime(attempt.endedAt),
      proofs: attempt.proofs.map((proof) => ({ ...proof, createdAt: Date.parse(proof.createdAt) })),
    })),
    returns: wire.returns.map((receipt) => ({ ...receipt, createdAt: Date.parse(receipt.createdAt), receivedAt: toOptionalTime(receipt.receivedAt) })),
    notifications: wire.notifications.map(toNotice),
    reviews: wire.reviews.map(toReview),
    reviewQueue: wire.reviewQueue.map(toReview),
    retainedSummaries: wire.retainedSummaries.map((summary) => ({ ...summary, eventAt: Date.parse(summary.eventAt) })),
    storageHealth: wire.storageHealth ? { ...wire.storageHealth, lastCleanupAt: toOptionalTime(wire.storageHealth.lastCleanupAt) } : null,
  };
}

function checkAnswer<T>(answer: T): T {
  if (answer && typeof answer === "object" && "code" in answer && answer.code === "SHARED_UNEXPECTED_ERROR") {
    throw new ApiError("Could not read the server’s answer.", 200, answer.code);
  }
  return answer;
}

async function read(): Promise<ActionResult<Workspace>> {
  try {
    const answer = await withDeadline((signal) => requestJson<WireWorkspace>("GET", `${DELIVERY_API}/workspace`, { signal }));
    return ok("", toWorkspace(checkAnswer(answer)));
  } catch (error) {
    return asFailure(error);
  }
}

/** Share an in-flight read between the page, its frame and a successful scan reading updated counts. */
function readWorkspace(): Promise<ActionResult<Workspace>> {
  const session = readLiveSession();
  const identity = session?.userID ?? session?.username ?? "";
  if (workspaceRead?.identity === identity) return workspaceRead.promise;
  const promise = read().finally(() => {
    if (workspaceRead?.promise === promise) workspaceRead = undefined;
  });
  workspaceRead = { identity, promise };
  return promise;
}

async function change<T = undefined>(
  send: (signal: AbortSignal) => Promise<{ message: string } & (T extends undefined ? unknown : T)>,
  data?: (answer: { message: string } & (T extends undefined ? unknown : T)) => T,
): Promise<ActionResult<T>> {
  try {
    const answer = checkAnswer(await withDeadline(send));
    if (typeof answer?.message !== "string") throw new ApiError("Could not read the server’s answer.", 0, ANSWER_LOST);
    const result = ok(answer.message, data?.(answer));
    invalidateWorkspace();
    return result;
  } catch (error) {
    const result = asFailure<T>(error, true);
    if (result.code !== ANSWER_LOST) invalidateWorkspace();
    return result;
  }
}

const listPath = (id: string) => `${DELIVERY_API}/pickup-lists/${encodeURIComponent(id)}`;
const packagePath = (id: string) => `${DELIVERY_API}/packages/${encodeURIComponent(id)}`;
const post = <T = { message: string },>(path: string, body: object) =>
  (signal: AbortSignal) => requestJson<T>("POST", path, { body, signal });

export const liveDelivery = {
  readWorkspace,
  claimList: (qrCode: string, requestId: string) =>
    change(post(`${DELIVERY_API}/pickup-lists/claim`, { qrCode, requestId })),
  collectPackage: (id: string, packageQrCode: string, requestId: string) =>
    change(post(`${listPath(id)}/collect`, { packageQrCode, requestId })),
  cannotCollect: (id: string, input: CollectionProblem, requestId: string) =>
    change(post(`${listPath(id)}/cannot-collect`, { ...input, requestId })),
  closeList: (id: string, requestId: string) =>
    change<{ replacementListId: string | null }>(
      post(`${listPath(id)}/close`, { requestId }),
      ({ replacementListId }) => ({ replacementListId }),
    ),
  startDelivery: (id: string, requestId: string) =>
    change<{ attemptId: string }>(
      post(`${packagePath(id)}/start`, { requestId }),
      ({ attemptId }) => ({ attemptId }),
    ),
  uploadProof: (packageId: string, type: ProofType, file: Blob, requestId: string) => {
    const form = new FormData();
    form.append("type", type);
    form.append("file", file);
    form.append("requestId", requestId);
    return change<{ id: string; type: ProofType; url: string }>(
      (signal) => postForm(`${packagePath(packageId)}/proofs`, form, signal),
      ({ id, type, url }) => ({ id, type, url }),
    );
  },
  recordOutcome: (id: string, input: Outcome, requestId: string) =>
    change(post(`${packagePath(id)}/outcome`, input.outcome === "DELIVERED"
      ? { outcome: input.outcome, proofIds: input.proofIds, requestId }
      : { ...input, requestId })),
  reportReturn: (id: string, reason: string, requestId: string) =>
    change<{ returnId: string }>(
      post(`${packagePath(id)}/return`, { reason, requestId }),
      ({ returnId }) => ({ returnId }),
    ),
};
