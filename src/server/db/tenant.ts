import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { appDb, type Database } from "./client";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Contexto de tenant. É derivado EXCLUSIVAMENTE da sessão autenticada —
 * nunca de parâmetros do request (ver src/server/http/route.ts).
 */
export type TenantContext = {
  readonly tenantId: string;
  readonly userId: string | null;
  /**
   * "Ver como" (docs/view-as.md): presente quando o ator é a visão de outra pessoa. A transação
   * vira READ ONLY e marca app.view_as, que a RLS usa para esconder as conversas.
   */
  readonly viewAs?: object | null;
};

const uuid = z.uuid();

/**
 * Executa `fn` numa transação com:
 *   SET LOCAL ROLE luumu_app         → nenhuma escapatória de RLS, mesmo em PGlite (superusuário)
 *   SET LOCAL app.tenant_id = <id>   → policies de RLS filtram por tenant
 *   SET LOCAL app.user_id = <id>     → policies de dados pessoais (só o titular)
 *   SET LOCAL app.view_as = on       → só no "ver como": transação READ ONLY e sem conversas
 *
 * Os valores são locais à transação, portanto seguros com pooling em modo transação
 * (pooler do Neon/PgBouncer).
 */
export async function withTenant<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tenantId = uuid.parse(ctx.tenantId);
  const db = await appDb();
  const viewAs = Boolean(ctx.viewAs);
  return db.transaction(async (tx) => {
    // Visão de outra pessoa: nada é gravado em nome dela (precisa ser o 1º comando da transação).
    if (viewAs) await tx.execute(sql`set transaction read only`);
    // Uma única ida ao banco: role de runtime + tenant + usuário (este último
    // usado por policies de dados pessoais, ex.: notificações e o "agora não" do sentimento do dia).
    await tx.execute(sql`select
      set_config('role', 'luumu_app', true),
      set_config('app.tenant_id', ${tenantId}, true),
      set_config('app.user_id', ${ctx.userId ? uuid.parse(ctx.userId) : ""}, true),
      set_config('app.view_as', ${viewAs ? "on" : ""}, true)`);
    return fn(tx);
  });
}
