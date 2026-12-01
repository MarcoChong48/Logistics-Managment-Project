/**
 * Every answer of an action or a read of the stand-in API: a message for the person and whether it worked.
 * The live adapters (see migration/CLIENT_MIGRATION_FOR_CODEX.md) build the same shape from the Spring
 * Boot answers: `code` and `status` carry the backend's error code and HTTP status, `field` the field a
 * refusal belongs to.
 */
export interface ActionResult<T = undefined> {
  ok: boolean;
  message: string;
  data?: T;
  /** Set when the problem belongs to one field of a form. */
  field?: string;
  /** The backend's error code (for example CLIENT_ORDER_STOCK_UNAVAILABLE), when there is one. */
  code?: string;
  /** The HTTP status of a refusal (0 when the server could not be reached or the answer was lost). */
  status?: number;
}

export const ok = <T = undefined,>(message: string, data?: T): ActionResult<T> => ({ ok: true, message, data });

export const fail = <T = undefined,>(message: string, extra: { field?: string; code?: string; status?: number } = {}): ActionResult<T> => ({
  ok: false,
  message,
  ...extra,
});
