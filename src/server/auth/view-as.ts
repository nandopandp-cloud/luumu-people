import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "@/server/env";

/**
 * Cookie do "ver como" (docs/view-as.md): guarda QUEM está sendo visto, assinado com HMAC
 * sobre a sessão atual. Trocar de sessão (sair, expirar, entrar em outro aparelho) invalida o
 * cookie sozinho; ele nunca dá acesso por si: a cada requisição `resolveActor` confere também a
 * concessão de quem está logado e se a pessoa vista continua ativa na mesma empresa.
 */
const COOKIE = "luumu.view_as";
const SECURE_COOKIE = `__Secure-${COOKIE}`;
const MAX_AGE_SECONDS = 12 * 60 * 60;
const uuid = z.uuid();

const secure = () => env().APP_URL.startsWith("https://");
const cookieName = () => (secure() ? SECURE_COOKIE : COOKIE);

function sign(sessionId: string, targetId: string) {
  return createHmac("sha256", env().BETTER_AUTH_SECRET).update(`view-as:${sessionId}:${targetId}`).digest("base64url");
}

/** Pessoa vista, se o cookie existir e tiver sido assinado para ESTA sessão. */
export function viewAsTarget(headers: Headers, sessionId: string): string | null {
  for (const part of (headers.get("cookie") ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== COOKIE && name !== SECURE_COOKIE) continue;
    const [targetId, mac] = decodeURIComponent(rest.join("=")).split(".");
    if (!targetId || !mac || !uuid.safeParse(targetId).success) return null;
    const expected = Buffer.from(sign(sessionId, targetId));
    const given = Buffer.from(mac);
    return expected.length === given.length && timingSafeEqual(expected, given) ? targetId : null;
  }
  return null;
}

/** Há um cookie de "ver como" (válido ou não)? Barato: só olha o nome. */
export function hasViewAsCookie(headers: Headers): boolean {
  return (headers.get("cookie") ?? "").split(";").some((part) => [COOKIE, SECURE_COOKIE].includes(part.trim().split("=")[0]!));
}

export function viewAsCookie(sessionId: string, targetId: string): string {
  return `${cookieName()}=${targetId}.${sign(sessionId, targetId)}; Path=/; Max-Age=${MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax${secure() ? "; Secure" : ""}`;
}

export function clearViewAsCookie(): string {
  return `${cookieName()}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure() ? "; Secure" : ""}`;
}
