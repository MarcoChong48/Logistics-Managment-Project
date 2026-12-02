const SESSION_PATH = "/api/shared/session";
const LOGIN_PATH = "/api/shared/login";
const SESSION_CHANGING_PATHS = new Set([LOGIN_PATH, "/api/shared/logout", "/api/shared/change-password"]);

interface SessionTokenResponse {
  sharedViewSessionSecurityToken?: string;
  sharedViewSessionSecurityTokenHeaderName?: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly field?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ApiResponseEvent {
  method: string;
  path: string;
  status: number;
  code?: string;
}

export interface RequestOptions {
  body?: unknown;
  formData?: FormData;
  serializedBody?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
  beforeSend?: () => Promise<void>;
  parse?: (text: string) => unknown;
}

type SecurityHeader = { name: string; value: string };
let securityHeader: SecurityHeader | undefined;
let tokenGeneration = 0;
let tokenRequest: Promise<unknown> | undefined;
const responseListeners = new Set<(event: ApiResponseEvent) => void>();

export function subscribeToApiResponses(listener: (event: ApiResponseEvent) => void) {
  responseListeners.add(listener);
  return () => { responseListeners.delete(listener); };
}

function report(event: ApiResponseEvent) {
  for (const listener of responseListeners) listener(event);
}

function clearToken() {
  securityHeader = undefined;
  tokenRequest = undefined;
  tokenGeneration += 1;
}

async function ensureToken(): Promise<SecurityHeader> {
  if (securityHeader) return securityHeader;
  if (!tokenRequest) {
    const pending = requestJson("GET", SESSION_PATH).finally(() => {
      if (tokenRequest === pending) tokenRequest = undefined;
    });
    tokenRequest = pending;
  }
  await tokenRequest;
  if (!securityHeader) {
    throw new ApiError("The server did not provide a security token. Reload the page and try again.", 0, "NO_SECURITY_TOKEN");
  }
  return securityHeader;
}

async function request(method: string, path: string, options: RequestOptions, canRetryToken = true): Promise<Response> {
  options.signal?.throwIfAborted();
  const headers = new Headers({ Accept: "application/json" });
  const changesData = !["GET", "HEAD", "OPTIONS"].includes(method);
  let token: SecurityHeader | undefined;
  if (changesData) {
    token = await ensureToken();
    headers.set(token.name, token.value);
  }
  if (options.idempotencyKey !== undefined) headers.set("Idempotency-Key", options.idempotencyKey);
  const payload = options.formData ?? options.serializedBody ?? (options.body == null ? undefined : JSON.stringify(options.body));
  if (typeof payload === "string") headers.set("Content-Type", "application/json");
  options.signal?.throwIfAborted();
  await options.beforeSend?.();
  options.signal?.throwIfAborted();

  const generation = tokenGeneration;
  let response: Response;
  try {
    response = await fetch(path, {
      method, headers, body: payload, credentials: "same-origin", cache: "no-store", redirect: "error",
      signal: options.signal,
    });
  } catch {
    options.signal?.throwIfAborted();
    throw new ApiError("Could not reach the server. Check your connection and try again.", 0, "NETWORK_ERROR");
  }

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    options.signal?.throwIfAborted();
    const code = typeof error?.code === "string" ? error.code : "UNEXPECTED_ERROR";
    report({ method, path, status: response.status, code });
    if (changesData && canRetryToken && response.status === 403 && code === "SHARED_SECURITY_TOKEN_INVALID") {
      if (securityHeader === token) clearToken();
      return request(method, path, options, false);
    }
    if (response.status === 401 && path !== LOGIN_PATH && generation === tokenGeneration) clearToken();
    const message = typeof error?.message === "string" ? error.message : "The server could not complete the request.";
    const field = typeof error?.field === "string" ? error.field : undefined;
    throw new ApiError(message, response.status, code, field);
  }

  if (changesData && SESSION_CHANGING_PATHS.has(path)) clearToken();
  report({ method, path, status: response.status });
  return response;
}

export async function requestJson<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  method = method.toUpperCase();
  if (method === "POST" && path === LOGIN_PATH) clearToken();
  const generation = tokenGeneration;
  const response = await request(method, path, options);
  if (response.status === 204) return undefined as T;
  let result: T;
  try {
    result = (options.parse ? options.parse(await response.text()) : await response.json()) as T;
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error instanceof ApiError) throw error;
    throw new ApiError("Could not read the server’s answer.", 0, "CLIENT_RESPONSE_INVALID");
  }
  options.signal?.throwIfAborted();
  if (path === SESSION_PATH && generation === tokenGeneration) {
    const session = result as SessionTokenResponse | null;
    const name = session?.sharedViewSessionSecurityTokenHeaderName;
    const value = session?.sharedViewSessionSecurityToken;
    securityHeader = typeof name === "string" && name && typeof value === "string" && value
      ? { name, value } : undefined;
  }
  return result;
}

/** Send multipart data with the shared CSRF header. The browser adds the multipart boundary. */
export function postForm<T>(path: string, formData: FormData, signal?: AbortSignal): Promise<T> {
  return requestJson<T>("POST", path, { formData, signal });
}
