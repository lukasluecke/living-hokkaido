// Curator access for the routes that spend paid provider credits: voice
// memories (ElevenLabs), source ingestion (LLM) and source research (Linkup).
// The curator password (CURATOR_PASSWORD, a Worker secret) is sent once to
// /api/curator/unlock, which sets an HttpOnly cookie. The password never goes
// to the client.
//
// No password configured: the paid curator routes are shut in a production
// build, so a public deploy never spends credits for anonymous callers. In
// `next dev` they stay open, so local work needs no extra setup. The routes
// answer with the offline mock or an "unavailable" notice when shut.
import { readCookie, sameToken } from "@/integrations/museum-assets";

export const CURATOR_COOKIE = "lh_curator";
/** Cookie lifetime: 12 hours, one working day at the museum. */
export const CURATOR_MAX_AGE_S = 12 * 60 * 60;

export type CuratorAccess = "open" | "locked" | "off";

type Env = Record<string, string | undefined>;

/** Cookie value for a password: SHA-256 hex of a fixed prefix + password. */
export async function curatorToken(password: string): Promise<string> {
  const data = new TextEncoder().encode(`curator:v1:${password}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * "open" when the cookie matches CURATOR_PASSWORD, or in development when no
 * password is set. "off" in production without a password. Else "locked".
 */
export async function curatorAccess(
  request: Request,
  env: Env = process.env,
): Promise<CuratorAccess> {
  const password = env.CURATOR_PASSWORD;
  if (!password) return env.NODE_ENV === "production" ? "off" : "open";
  const got = readCookie(request.headers.get("cookie"), CURATOR_COOKIE);
  return got && sameToken(got, await curatorToken(password))
    ? "open"
    : "locked";
}

export const CURATOR_NOTICE: Record<Exclude<CuratorAccess, "open">, string> = {
  locked: "Curator sign-in needed: enter the curator password at the top.",
  off: "Curator tools are shut on this server (no CURATOR_PASSWORD set).",
};

/** Cookie header that sets (token) or clears (empty) the curator session. */
export function curatorCookie(token: string, secure: boolean): string {
  const age = token ? CURATOR_MAX_AGE_S : 0;
  return `${CURATOR_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;
}
