import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { recordAudit } from "@/server/audit/audit";
import type { AuthenticatedActor } from "@/server/auth/session";
import * as s from "@/server/db/schema";
import { withTenant, type Tx } from "@/server/db/tenant";
import { forbidden, notFound } from "@/server/http/errors";

/**
 * "Ver como" (docs/view-as.md): quem tem a concessão individual (`view_as_grants`) navega na
 * visão de outra pessoa ativa da empresa — papéis, telas e dados dela —, somente leitura e sem
 * as conversas. Tudo aqui roda como QUEM ESTÁ LOGADO (mesmo durante uma visualização), nunca
 * como a pessoa vista: a concessão é relida do banco a cada ação.
 */

type Meta = { ip: string | null; userAgent: string | null; requestId: string };

export type ViewAsPerson = {
  id: string;
  name: string;
  image: string | null;
  position: string | null;
  orgUnit: string | null;
  /** Papéis além de Colaborador (ex.: Gestor, G&G / People, Administrador). */
  roles: string[];
};

/** Contexto de quem está logado, com gravação (a visualização em si é só leitura). */
function realContext(actor: AuthenticatedActor) {
  return { tenantId: actor.tenantId, userId: actor.viewAs?.by.id ?? actor.userId };
}

async function assertGrant(tx: Tx, userId: string) {
  const [grant] = await tx.select({ userId: s.viewAsGrants.userId }).from(s.viewAsGrants).where(eq(s.viewAsGrants.userId, userId));
  // Sem concessão, a funcionalidade não existe para a pessoa.
  if (!grant) throw notFound();
}

/** Pessoas ativas da empresa que dá para ver (todas, menos quem está logado). */
export async function listViewAsPeople(actor: AuthenticatedActor): Promise<ViewAsPerson[]> {
  const ctx = realContext(actor);
  return withTenant(ctx, async (tx) => {
    await assertGrant(tx, ctx.userId);
    const result = await tx.execute(sql`
      select u.id, u.name, u.image, p.name as position, ou.name as "orgUnit",
             coalesce(array_agg(distinct r.name) filter (where r.name is not null and r.key <> 'employee'), '{}') as roles
      from users u
      left join employment_assignments ea on ea.user_id = u.id and ea.valid_to is null
      left join positions p on p.id = ea.position_id
      left join org_units ou on ou.id = ea.org_unit_id
      left join user_roles ur on ur.user_id = u.id and ur.revoked_at is null
      left join roles r on r.id = ur.role_id
      where u.status = 'active' and u.id <> ${ctx.userId}
      group by u.id, u.name, u.image, p.name, ou.name
      order by u.name`);
    return (result as unknown as { rows: ViewAsPerson[] }).rows.map((r) => ({ ...r, roles: [...r.roles].sort() }));
  });
}

/** Começa (ou troca) a visualização. Devolve a pessoa vista; quem chama grava o cookie. */
export async function startViewAs(actor: AuthenticatedActor, targetId: string, meta: Meta): Promise<{ id: string; name: string }> {
  const ctx = realContext(actor);
  if (targetId === ctx.userId) throw forbidden("Para ver a sua própria visão, saia da visualização.");
  return withTenant(ctx, async (tx) => {
    await assertGrant(tx, ctx.userId);
    const [target] = await tx
      .select({ id: s.users.id, name: s.users.name })
      .from(s.users)
      .where(and(eq(s.users.id, targetId), eq(s.users.status, "active")));
    if (!target) throw notFound("Só dá para ver a plataforma como uma pessoa ativa da empresa.");
    await recordAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: "view_as.started",
      resourceType: "user",
      resourceId: target.id,
      metadata: actor.viewAs ? { previousUserId: actor.userId } : {},
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return target;
  });
}

/** Encerra a visualização (sem visualização ativa, não há o que registrar). */
export async function stopViewAs(actor: AuthenticatedActor, meta: Meta): Promise<void> {
  if (!actor.viewAs) return;
  const ctx = realContext(actor);
  await withTenant(ctx, (tx) =>
    recordAudit(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: "view_as.ended",
      resourceType: "user",
      resourceId: actor.userId,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    }),
  );
}
