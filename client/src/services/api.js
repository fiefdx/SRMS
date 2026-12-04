/**
 * The single place where the browser talks to the Express API.
 *
 * Why one file: every component should be able to call `api.get('/menu')` without repeating
 * base URLs, auth headers, JSON parsing and error handling. Nothing else in the client reads
 * `localStorage` for the token or calls `fetch` directly (grep for `fetch(` to prove it).
 *
 * Dev vs deployed:
 *   - In development `VITE_API_URL` is empty and requests go to `/api`, which vite.config.js
 *     proxies to http://localhost:4000. No CORS tricks, and the browser sees a same-origin call.
 *   - When deployed, `VITE_API_URL` is set to the API origin (e.g. https://srms-api.onrender.com/api)
 *     and the server's CORS list must include this frontend's origin.
 */

const rawBaseUrl = import.meta.env.VITE_API_URL ?? '';
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '') || '/api';

const TOKEN_KEY = 'srms:token';

/** Fires whenever the server rejects our token, so the store can sign the user out exactly once. */
export const UNAUTHORIZED_EVENT = 'srms:unauthorized';

/*
 * Connectivity, announced rather than polled.
 *
 * A page that fails to load its list can only say "this did not load", and the customer cannot tell
 * whether the restaurant has no data or the backend is simply not running. Those are different problems
 * with different fixes, so the client tracks one fact - can the API be reached at all - and says it once
 * at the top of the screen instead of twenty times in twenty error boxes.
 */
export const CONNECTION_EVENT = 'srms:connection';

let reachable = true;

function announce(next) {
  if (reachable === next) return;
  reachable = next;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CONNECTION_EVENT, { detail: { reachable: next } }));
  }
}

/**
 * Every failure — HTTP, network or bad JSON — becomes this one error type, so a page can always
 * show `error.message` and, for form fields, `error.details`.
 * `status: 0` means "the server was unreachable", which the UI shows as an offline banner.
 */
export class ApiError extends Error {
  constructor({ status = 0, code = 'NETWORK_ERROR', message = 'Cannot reach the server', details = undefined }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /**
   * Field messages for a form: { email: 'Enter your name', ... }
   *
   * `details` is an array of { field, message } on a validation failure, but a 409 carries an object of
   * extras instead (conflictReference, overlap, triedTables…), which is context for a human rather than a
   * message for an input. Iterating that object with for..of throws, so the shape is checked first.
   */
  get fieldErrors() {
    const out = {};
    for (const detail of Array.isArray(this.details) ? this.details : []) {
      if (detail?.field) out[detail.field] = detail.message ?? 'Check this field';
    }
    return out;
  }

  get offline() {
    return this.status === 0;
  }
}

/* ------------------------------------------------------------------ token storage */

export function readToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    // Private mode or disabled storage: the app still works as a guest.
    return null;
  }
}

export function saveToken(token) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore: handled as "not signed in" */
  }
}

/**
 * Decodes the JWT payload without verifying it — verification is the server's job. We only read
 * `exp` here so a stale token is not even sent, and `role` so the admin route can decide to render
 * before the first request comes back.
 */
export function readSession(token = readToken()) {
  if (!token) return null;
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(padBase64Url(payload).replace(/-/g, '+').replace(/_/g, '/'));
    if (typeof json.exp === 'number' && json.exp * 1000 <= Date.now()) return null;
    return { id: Number(json.sub ?? json.id ?? 0) || null, role: json.role ?? null, email: json.email ?? null };
  } catch {
    return null;
  }
}

function padBase64Url(value) {
  return value + '='.repeat((4 - (value.length % 4)) % 4);
}

/* ------------------------------------------------------------------ the request */

async function request(path, { method = 'GET', body, query, auth = true, signal } = {}) {
  const url = new URL(
    `${API_BASE_URL}${path}`,
    // A base is required when API_BASE_URL is the relative '/api'; the document origin is correct.
    typeof window === 'undefined' ? 'http://localhost' : window.location.origin,
  );
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = auth ? readToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    // No HTTP answer at all: the port is closed, the process is down, or the network went away.
    announce(false);
    throw new ApiError({ message: 'Cannot reach the server. Is the API running on port 4000?' });
  }

  // Any HTTP reply - even a 500 - means the server is there, which is the only thing this banner claims.
  announce(true);

  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    // The API always answers failures with { error: { code, message, details } }.
    const envelope = payload?.error ?? {};
    if (response.status === 401 && token) {
      saveToken(null);
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
    }
    throw new ApiError({
      status: response.status,
      code: envelope.code ?? 'REQUEST_FAILED',
      message: envelope.message ?? `Request failed (${response.status})`,
      details: envelope.details,
    });
  }

  if (payload === null && text) {
    throw new ApiError({ status: response.status, code: 'BAD_RESPONSE', message: 'The server sent something unexpected.' });
  }
  return payload;
}

export const api = {
  get: (path, options) => request(path, { ...options, method: 'GET' }),
  post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
  patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
  put: (path, body, options) => request(path, { ...options, method: 'PUT', body }),
  del: (path, options) => request(path, { ...options, method: 'DELETE' }),
};

export default api;
