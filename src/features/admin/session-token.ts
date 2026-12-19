/**
 * Signed admin session token (stateless): `base64url(payload).base64url(hmac)`.
 * The cookie only proves who signed in and until when; the admin's role and active status are
 * re-read from the database on every request, so deactivating an admin takes effect at once.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "mg_admin";
export const ADMIN_SESSION_HOURS = 8;

export interface AdminTokenPayload {
  uid: string;
  email: string;
  /** Expiry, seconds since epoch. */
  exp: number;
  v: 1;
}

function key(secret: string): Buffer {
  // Domain-separated from the chat's IP-hashing use of the same secret.
  return createHmac("sha256", secret).update("mahavir-admin-session-v1").digest();
}

const b64 = (data: string | Buffer) => Buffer.from(data).toString("base64url");

export function signAdminToken(payload: AdminTokenPayload, secret: string): string {
  const body = b64(JSON.stringify(payload));
  const sig = createHmac("sha256", key(secret)).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyAdminToken(
  token: string | undefined,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): AdminTokenPayload | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", key(secret)).update(body).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as AdminTokenPayload;
    if (payload.v !== 1 || typeof payload.uid !== "string" || typeof payload.exp !== "number")
      return null;
    if (!/^[0-9a-f-]{36}$/i.test(payload.uid)) return null;
    return payload.exp > nowSec ? payload : null;
  } catch {
    return null;
  }
}
