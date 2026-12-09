export const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, idempotency-key",
  "access-control-allow-methods": "POST, OPTIONS",
};

export type AuthUser = { id: string; email?: string };

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json; charset=utf-8" },
  });
}

export function fail(error: unknown): Response {
  if (error instanceof HttpError) {
    return json({ error: { code: error.code, message: error.message } }, error.status);
  }
  console.error("Unhandled Edge Function error", error);
  return json({ error: { code: "internal_error", message: "The request could not be completed." } }, 500);
}

export function requireMethod(request: Request, method = "POST"): void {
  if (request.method === "OPTIONS") return;
  if (request.method !== method) throw new HttpError(405, "method_not_allowed", `Use ${method}.`);
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > 32_000) throw new HttpError(413, "payload_too_large", "Request body is too large.");
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be valid JSON.");
  }
  if (!value || Array.isArray(value) || typeof value !== "object") {
    throw new HttpError(400, "invalid_body", "Request body must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

export function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new HttpError(503, "missing_configuration", `Server configuration is missing ${name}.`);
  return value;
}

export function uuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, "invalid_input", `${label} must be a valid UUID.`);
  }
  return value;
}

export function isoDate(value: unknown, label: string): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)) || !/[zZ]|[+-]\d{2}:\d{2}$/.test(value)) {
    throw new HttpError(400, "invalid_input", `${label} must be an ISO timestamp with a timezone.`);
  }
  return new Date(value).toISOString();
}

export function text(value: unknown, label: string, maxLength: number, required = false): string {
  if (value === undefined || value === null) {
    if (required) throw new HttpError(400, "invalid_input", `${label} is required.`);
    return "";
  }
  if (typeof value !== "string" || value.length > maxLength || (required && !value.trim())) {
    throw new HttpError(400, "invalid_input", `${label} must be a string${required ? " and cannot be empty" : ""} up to ${maxLength} characters.`);
  }
  return value.trim();
}

export function safeInteger(value: unknown, label: string, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
    throw new HttpError(400, "invalid_input", `${label} must be an integer between ${min} and ${max}.`);
  }
  return value as number;
}

export function supabaseConfig(): { url: string; key: string } {
  return {
    url: requiredEnv("SUPABASE_URL").replace(/\/+$/, ""),
    key: requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

export async function adminRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const { url, key } = supabaseConfig();
  return await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
}

export async function adminJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await adminRequest(path, init);
  const body = await response.text();
  if (!response.ok) {
    let message = "Database operation failed.";
    try {
      const parsed = JSON.parse(body);
      if (typeof parsed.message === "string") message = parsed.message;
    } catch { /* use the generic message */ }
    const status = response.status === 409 || response.status === 400 ? 409 : 502;
    throw new HttpError(status, status === 409 ? "conflict" : "database_error", message);
  }
  return body ? JSON.parse(body) as T : undefined as T;
}

export async function optionalUser(request: Request): Promise<AuthUser | null> {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw new HttpError(401, "invalid_auth", "Authorization must use a Bearer token.");
  const { url, key } = supabaseConfig();
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, authorization: `Bearer ${match[1]}` },
  });
  if (!response.ok) throw new HttpError(401, "invalid_auth", "The access token is invalid or expired.");
  const user = await response.json();
  if (typeof user.id !== "string") throw new HttpError(401, "invalid_auth", "The access token did not identify a user.");
  return { id: user.id, email: typeof user.email === "string" ? user.email : undefined };
}

export async function requireOwner(request: Request): Promise<AuthUser> {
  const user = await optionalUser(request);
  if (!user) throw new HttpError(401, "authentication_required", "Sign in with an owner account.");
  const profile = await adminJson<Array<{ role: string }>>(
    `/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=role&limit=1`,
  );
  if (profile[0]?.role !== "owner") throw new HttpError(403, "owner_required", "Owner access is required.");
  return user;
}

export async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  return await adminJson<T>(`/rest/v1/rpc/${name}`, {
    method: "POST",
    body: JSON.stringify(args),
  });
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function uuidFromHex(hex: string): string {
  const raw = hex.slice(0, 32).split("");
  raw[12] = "5";
  raw[16] = ((parseInt(raw[16], 16) & 3) | 8).toString(16);
  const value = raw.join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

export function errorFromPostgres(response: Response, body: string): HttpError {
  let message = "Database operation failed.";
  let code = "";
  try {
    const parsed = JSON.parse(body);
    if (typeof parsed.message === "string") message = parsed.message;
    if (typeof parsed.code === "string") code = parsed.code;
  } catch { /* use the generic message */ }
  if (code === "23P01" || code === "23505") return new HttpError(409, "slot_unavailable", "That time is no longer available.");
  if (code === "22023") return new HttpError(400, "invalid_booking", message);
  return new HttpError(response.status >= 400 && response.status < 500 ? 409 : 502, "database_error", message);
}
