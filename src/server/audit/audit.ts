import "server-only";
import * as s from "@/server/db/schema";
import type { Tx } from "@/server/db/tenant";

/**
 * Ações auditáveis. Lista fechada: facilita relatórios e evita registrar
 * eventos que não deveriam existir (ex.: envio de resposta anônima).
 */
export const AUDIT_ACTIONS = [
  "auth.login",
  "auth.login_failed",
  "auth.logout",
  "auth.session_revoked",
  "auth.password_reset_requested",
  "auth.password_reset",
  "auth.password_changed",
  "auth.account_locked",
  "auth.sso_linked",
  "auth.provisional_password_discarded",
  "access.role_granted",
  "access.role_revoked",
  "people.created",
  "people.invited",
  "people.activated",
  "people.updated",
  "people.deactivated",
  "people.reactivated",
  "people.transferred",
  "people.manager_changed",
  "people.profile_updated",
  "file.uploaded",
  "development.updated",
  "org.structure_changed",
  "tenant.settings_changed",
  "tenant.feature_flag_changed",
  "data.exported",
  "comms.announcement_created",
  "comms.announcement_updated",
  "comms.announcement_published",
  "comms.announcement_archived",
  "comms.announcement_deleted",
  "comms.banner_created",
  "comms.banner_updated",
  "comms.banner_deleted",
  "comms.comment_removed",
  "comms.event_created",
  "comms.event_updated",
  "comms.event_deleted",
  "comms.quicklink_created",
  "comms.quicklink_updated",
  "comms.quicklink_deleted",
  "vacation.requested",
  "vacation.recorded",
  "vacation.approved",
  "vacation.step_approved",
  "vacation.rejected",
  "vacation.cancelled",
  "survey.created",
  "survey.updated",
  "survey.deleted",
  "survey.launched",
  "survey.closed",
  "survey.paused",
  "survey.resumed",
  "view_as.started",
  "view_as.ended",
  "tenant.seeded",
  "tenant.demo_data_removed",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditEntry = {
  tenantId: string;
  actorUserId: string | null;
  action: AuditAction;
  resourceType: string;
  resourceId?: string | null;
  /** Nunca incluir senhas, tokens ou conteúdo de respostas de pesquisa. */
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

const FORBIDDEN_METADATA_KEYS = /password|token|secret|answer|response|cookie|authorization/i;

/** Remove chaves sensíveis por defesa em profundidade. */
export function sanitizeMetadata(metadata: Record<string, unknown> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(metadata).filter(([key]) => !FORBIDDEN_METADATA_KEYS.test(key)));
}

/** Registra na trilha de auditoria dentro da transação do tenant (atomicidade com a ação). */
export async function recordAudit(tx: Tx, entry: AuditEntry): Promise<void> {
  await tx.insert(s.auditLogs).values({
    tenantId: entry.tenantId,
    actorUserId: entry.actorUserId,
    actorType: entry.actorUserId ? "user" : "system",
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId ?? null,
    metadata: sanitizeMetadata(entry.metadata),
    ipAddress: entry.ipAddress ?? null,
    userAgent: entry.userAgent?.slice(0, 512) ?? null,
    requestId: entry.requestId ?? null,
  });
}
