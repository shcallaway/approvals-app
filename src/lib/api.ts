/**
 * Browser side of the BFF: same-origin calls only. The session cookie is
 * httpOnly; the CSRF token from /api/session rides on every POST.
 */
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly outcome?: string,
  ) {
    super(message);
  }
}

const sessionInfoSchema = z.object({
  user: z.object({ email: z.string().nullable(), name: z.string().nullable() }),
  csrf: z.string(),
  signInLabel: z.string().optional(),
});
type SessionInfo = z.infer<typeof sessionInfoSchema>;

const signedOutSchema = z.object({ signInLabel: z.string().optional() });

let csrf: string | null = null;
let onUnauthenticated: (() => void) | null = null;

export function setUnauthenticatedHandler(fn: () => void) {
  onUnauthenticated = fn;
}

export interface SessionState {
  session: SessionInfo | null;
  signInLabel?: string | undefined;
}

async function fetchSession(): Promise<SessionState> {
  const res = await fetch("/api/session", { credentials: "same-origin" });
  if (res.status === 401) {
    csrf = null;
    const body = signedOutSchema.safeParse(await res.json().catch(() => ({})));
    return {
      session: null,
      signInLabel: body.success ? body.data.signInLabel : undefined,
    };
  }
  if (!res.ok)
    throw new ApiError(res.status, "session", "Session check failed");
  const body = sessionInfoSchema.parse(await res.json());
  csrf = body.csrf;
  return { session: body, signInLabel: body.signInLabel };
}

export function useSession() {
  return useQuery({
    queryKey: ["session"],
    queryFn: fetchSession,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

const errorBodySchema = z.object({
  error: z.string().optional(),
  message: z.string().optional(),
  outcome: z.string().optional(),
});

async function request(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown },
): Promise<unknown> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { accept: "application/json" };
  if (method === "POST") {
    headers["content-type"] = "application/json";
    if (csrf !== null) headers["x-csrf-token"] = csrf;
  }
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers,
    credentials: "same-origin",
    ...(method === "POST" ? { body: JSON.stringify(init.body ?? {}) } : {}),
  });
  if (res.status === 401) {
    onUnauthenticated?.();
    throw new ApiError(401, "unauthenticated", "Signed out");
  }
  const raw: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const failure = errorBodySchema.safeParse(raw);
    const body = failure.success ? failure.data : {};
    throw new ApiError(
      res.status,
      body.error ?? "error",
      body.message ?? body.error ?? res.statusText,
      body.outcome,
    );
  }
  return raw;
}

/** Call the API and validate the response against `schema`; a mismatch fails closed. */
export async function api<S extends z.ZodType>(
  path: string,
  schema: S,
  init: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<z.output<S>> {
  const parsed = schema.safeParse(await request(path, init));
  if (!parsed.success)
    throw new ApiError(502, "invalid_response", "Unexpected server response");
  return parsed.data;
}

/** POST (or GET) where the response body is not used. */
export async function send(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<void> {
  await request(path, init);
}

export async function signOut(): Promise<void> {
  await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "same-origin",
    headers: csrf === null ? {} : { "x-csrf-token": csrf },
  });
  csrf = null;
  window.location.assign("/");
}

export function signInUrl(returnTo: string): string {
  return `/api/auth/login?return=${encodeURIComponent(returnTo)}`;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "already_decided")
      return `Already ${err.outcome ?? "decided"}.`;
    return err.message;
  }
  if (err instanceof Error) {
    if (err.name === "NotAllowedError") return "Passkey prompt was cancelled.";
    return err.message;
  }
  return "Something went wrong.";
}
