import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { resolveActor, type AuthenticatedActor } from "@/server/auth/session";
import type { Permission } from "@/server/authz/permissions";
import { hasPermissionAnywhere } from "@/server/authz/policy";
import { trustedOrigins } from "@/server/env";
import { logger } from "@/server/observability/logger";
import { badRequest, forbidden, HttpError, problem, unauthorized } from "./errors";
import { checkRateLimit, checkRateLimitIn, checkVolatileRateLimit, DEFAULT_RATE_LIMIT, rateLimitCanRunInTransaction, type RateLimitRule } from "./rate-limit";

/**
 * Wrapper único para route handlers da API (/api/v1). Toda rota declara:
 *  - `permission`: permissão exigida (em algum escopo), ou `"authenticated"`
 *    para rotas sobre os próprios dados. Não existe rota sem declaração.
 *    A checagem de ESCOPO sobre o recurso específico é feita no serviço (can()).
 *  - `query`/`body`/`params`: schemas Zod (objetos estritos).
 *
 * Garantias:
 *  - 401 sem sessão; 403 sem permissão;
 *  - mutações exigem mesma origem (Origin/Sec-Fetch-Site) — proteção CSRF;
 *  - qualquer `tenant_id`/`tenantId` enviado pelo cliente é descartado antes
 *    da validação: o tenant vem exclusivamente da sessão;
 *  - corpo limitado a MAX_BODY_BYTES; rate limit por usuário, compartilhado entre instâncias;
 *  - erros inesperados viram 500 genérico, com requestId para correlação.
 */

const MAX_BODY_BYTES = 64 * 1024;
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const TENANT_KEYS = new Set(["tenant_id", "tenantId", "tenant"]);

type Schema = z.ZodType;
type Infer<S> = S extends z.ZodType ? z.infer<S> : undefined;

export type RouteContext<Q, B, P> = {
  actor: AuthenticatedActor;
  query: Q;
  body: B;
  params: P;
  request: Request;
  requestId: string;
  meta: { ip: string | null; userAgent: string | null; requestId: string };
};

type RouteConfig<QS, BS, PS> = {
  permission: Permission | "authenticated";
  query?: QS;
  body?: BS;
  params?: PS;
  rateLimit?: RateLimitRule;
  /**
   * Rota de envio de pesquisa ANÔNIMA (docs/anonymous-surveys.md): rate limit
   * só em memória volátil (nada persistido ligado ao envio) e, em erro
   * inesperado, log sem erro, caminho, payload ou usuário — só o requestId.
   */
  anonymous?: boolean;
  /**
   * "Ver como" (docs/view-as.md) é somente leitura: mutações respondem 403. Só as rotas que
   * começam e encerram a visualização declaram `viewAs: "allow"`.
   */
  viewAs?: "allow";
  /** Corpo multipart/form-data (upload). O handler lê `request.formData()`; o tamanho total é limitado. */
  multipart?: { maxBytes: number };
  handler: (ctx: RouteContext<Infer<QS>, Infer<BS>, Infer<PS>>) => Promise<unknown>;
};

/** Contexto de quem está logado (no "ver como", a pessoa que abriu a visualização, com gravação). */
function realContext(actor: AuthenticatedActor) {
  return { tenantId: actor.tenantId, userId: actor.viewAs?.by.id ?? actor.userId };
}

/** Remove recursivamente qualquer chave de tenant vinda do cliente. */
export function stripTenantKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripTenantKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !TENANT_KEYS.has(key))
        .map(([key, v]) => [key, stripTenantKeys(v)]),
    );
  }
  return value;
}

function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (!origin) return fetchSite === "same-origin";
  try {
    const normalized = new URL(origin).origin;
    return normalized === new URL(request.url).origin || trustedOrigins().includes(normalized);
  } catch {
    return false;
  }
}

async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY_BYTES) throw new HttpError(413, "Conteúdo muito grande");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "Conteúdo muito grande");
  if (!text) return {};
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    throw new HttpError(415, "Formato não suportado", "Envie os dados como JSON.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest("O corpo da requisição não é um JSON válido.");
  }
}

function parse<S extends Schema | undefined>(schema: S, input: unknown, where: string): Infer<S> {
  if (!schema) return undefined as Infer<S>;
  const result = schema.safeParse(stripTenantKeys(input));
  if (!result.success) {
    throw badRequest(`Alguns dados de ${where} são inválidos.`, {
      errors: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return result.data as Infer<S>;
}

export function defineRoute<QS extends Schema | undefined = undefined, BS extends Schema | undefined = undefined, PS extends Schema | undefined = undefined>(
  config: RouteConfig<QS, BS, PS>,
) {
  return async (request: Request, segment?: { params?: Promise<Record<string, string | string[]>> }): Promise<Response> => {
    const requestId = request.headers.get("x-request-id")?.slice(0, 64) || randomUUID();
    const meta = {
      ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      userAgent: request.headers.get("user-agent"),
      requestId,
    };
    try {
      if (MUTATING.has(request.method) && !isSameOrigin(request)) {
        throw forbidden("Origem da requisição não permitida.");
      }

      const rule = config.rateLimit ?? DEFAULT_RATE_LIMIT;
      // O contador (compartilhado, no Postgres) roda na mesma transação que carrega as permissões:
      // uma transação a menos por requisição, sem mudar a garantia do limite.
      const counted: { limit?: { allowed: boolean; retryAfterSeconds: number } } = {};
      const countInSession = !config.anonymous && rateLimitCanRunInTransaction();
      const actor = await resolveActor(
        request.headers,
        countInSession
          ? async (tx, userId) => {
              counted.limit = await checkRateLimitIn(tx, `api:${userId}:${rule.limit}`, rule);
            }
          : undefined,
      );
      if (!actor) throw unauthorized();
      if (actor.viewAs && MUTATING.has(request.method) && config.viewAs !== "allow") {
        throw forbidden(`Você está vendo a plataforma como ${actor.user.name}: somente leitura. Saia da visualização para fazer alterações.`);
      }
      // Senha provisória: nada da API até criar a própria (a troca é pelo Better Auth, fora daqui).
      if (actor.mustChangePassword) throw forbidden("Crie sua senha para continuar usando a plataforma.");

      if (config.permission !== "authenticated" && !hasPermissionAnywhere(actor, config.permission)) {
        throw forbidden();
      }

      const limit =
        counted.limit ??
        (config.anonymous
          ? await checkVolatileRateLimit(actor, `anon:${actor.userId}`, rule)
          : await checkRateLimit(realContext(actor), `api:${actor.viewAs?.by.id ?? actor.userId}:${rule.limit}`, rule));
      if (!limit.allowed) {
        return problem(429, "Muitas requisições", "Aguarde um instante e tente novamente.", undefined, {
          "retry-after": String(limit.retryAfterSeconds),
        });
      }

      const url = new URL(request.url);
      const query = parse(config.query, Object.fromEntries(url.searchParams), "consulta");
      const params = parse(config.params, (await segment?.params) ?? {}, "endereço");
      if (config.multipart) {
        if (!(request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
          throw new HttpError(415, "Formato não suportado", "Envie o arquivo como multipart/form-data.");
        }
        const length = Number(request.headers.get("content-length") ?? "0");
        // Sem content-length, o tamanho é barrado na validação do arquivo (e a Vercel limita o corpo a 4,5 MB).
        if (length > config.multipart.maxBytes + 64 * 1024) throw new HttpError(413, "Arquivo muito grande");
      }
      const body = parse(config.body, MUTATING.has(request.method) && !config.multipart ? await readJson(request) : {}, "envio");

      const result = await config.handler({ actor, query, body, params, request, requestId, meta } as RouteContext<Infer<QS>, Infer<BS>, Infer<PS>>);
      if (result instanceof Response) return result;
      if (result === undefined) return new Response(null, { status: 204, headers: { "x-request-id": requestId } });
      return Response.json(result, { headers: { "cache-control": "no-store", "x-request-id": requestId } });
    } catch (error) {
      if (error instanceof HttpError) {
        return problem(error.status, error.title, error.detail, { ...error.extra, requestId });
      }
      if (config.anonymous) logger().error({ requestId }, "erro inesperado em rota anônima");
      else logger().error({ err: error, requestId, path: new URL(request.url).pathname }, "erro inesperado na API");
      return problem(500, "Algo deu errado", "Tente novamente em instantes. Se persistir, informe o código ao suporte.", { requestId });
    }
  };
}
