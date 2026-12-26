// every request goes through here
// dev: react is on :5173, the api on :3000. after `npm run build` both are on one address -> ''
let API_URL = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? `http://${window.location.hostname}:3000` : '');
API_URL = API_URL.replace(/\/$/, '');
// window.location.hostname and not "localhost": the login cookie is SameSite=Lax,
// for the browser localhost and 127.0.0.1 are two different sites and the cookie would not be sent

export const apiUrl = (path) => API_URL + path;

// error with the http status and the field errors from the server ({ fields: { title: '...' } })
export class ApiError extends Error {
  constructor(message, status, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

// App puts a function here: runs on 401 (session expired)
let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

// body = object (sent as json) or a File / Blob (sent as it is, then `type` is needed)
export async function request(path, { method = 'GET', body, type = 'application/json', as = 'json', keepalive, headers, cache, signal } = {}) {
  let res;
  try {
    res = await fetch(apiUrl(path), {
      method,
      keepalive,
      cache,
      signal,
      credentials: 'include', // send / receive the login cookie
      headers: body ? { 'Content-Type': type, ...headers } : headers,
      body: body && type === 'application/json' ? JSON.stringify(body) : body,
    });
  } catch {
    // fetch throws only when there is no answer at all: server is off, wrong port, CORS blocked
    throw new ApiError("Can't reach the server. Is it running?", 0);
  }

  if (res.ok && as === 'response') return res; // big files are read part by part
  if (res.status === 204) return null;

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // 401 on login = wrong password, on /me = just a guest. anywhere else the session died
    if (res.status === 401 && !path.startsWith('/api/auth/')) onUnauthorized();
    throw new ApiError(data?.error || `HTTP ${res.status}`, res.status, data?.fields);
  }
  return data;
}
