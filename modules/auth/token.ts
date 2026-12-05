import { createHmac, timingSafeEqual } from "crypto";
import type { UserRole } from "@prisma/client";

export type SessionClaims = {
  sid: string;
  uid: string;
  name: string;
  username: string;
  role: UserRole;
  exp: number;
  chk: number;
};

const ROLES = new Set<UserRole>(["OPERATOR", "MANAGER", "OWNER"]);

function secret() {
  const value = process.env.AUTH_SECRET?.trim();
  if (!value || value.length < 16) return null;
  return value;
}

export function signSession(claims: SessionClaims) {
  const key = secret();
  if (!key) return null;
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${signature}`;
}

export function readSessionClaims(token: string): SessionClaims | null {
  const key = secret();
  if (!key) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = createHmac("sha256", key).update(body).digest("base64url");
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;

  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionClaims;
    if (!claims.sid || !claims.uid || !claims.username || !ROLES.has(claims.role)) return null;
    if (!Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now()) return null;
    if (!Number.isFinite(claims.chk)) return null;
    return claims;
  } catch {
    return null;
  }
}
