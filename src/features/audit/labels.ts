import type { AuditAction } from "@/server/audit/audit";

/** Rótulos humanos das ações de auditoria. */
export const AUDIT_LABELS: Record<AuditAction, string> = {
  "auth.login": "Entrou na plataforma",
  "auth.login_failed": "Tentativa de acesso sem sucesso",
  "auth.logout": "Saiu da plataforma",
  "auth.session_revoked": "Sessão encerrada",
  "auth.password_reset_requested": "Pediu redefinição de senha",
  "auth.password_reset": "Redefiniu a senha",
  "auth.password_changed": "Alterou a senha",
  "auth.account_locked": "Conta bloqueada temporariamente",
  "auth.sso_linked": "Vinculou um login corporativo (SSO)",
  "auth.provisional_password_discarded": "Senha provisória descartada (entrou pelo Google)",
  "access.role_granted": "Papel concedido",
  "access.role_revoked": "Papel revogado",
  "people.created": "Colaborador cadastrado",
  "people.invited": "Convite de acesso enviado",
  "people.activated": "Acesso ativado (convite aceito)",
  "people.updated": "Dados de pessoa alterados",
  "people.deactivated": "Pessoa desativada",
  "people.reactivated": "Pessoa reativada",
  "people.transferred": "Transferência de área",
  "people.manager_changed": "Troca de gestor(a)",
  "people.profile_updated": "Perfil atualizado",
  "file.uploaded": "Arquivo enviado",
  "development.updated": "Desenvolvimento atualizado",
  "org.structure_changed": "Estrutura organizacional alterada",
  "tenant.settings_changed": "Configurações alteradas",
  "tenant.feature_flag_changed": "Recurso ligado/desligado",
  "data.exported": "Exportação de dados",
  "comms.announcement_created": "Comunicado criado",
  "comms.announcement_updated": "Comunicado editado",
  "comms.announcement_published": "Comunicado publicado ou agendado",
  "comms.announcement_archived": "Comunicado arquivado",
  "comms.announcement_deleted": "Rascunho de comunicado excluído",
  "comms.banner_created": "Banner da home criado",
  "comms.banner_updated": "Banner da home alterado",
  "comms.banner_deleted": "Banner da home excluído",
  "comms.comment_removed": "Comentário removido por moderação",
  "comms.event_created": "Evento criado",
  "comms.event_updated": "Evento editado",
  "comms.event_deleted": "Evento excluído",
  "comms.quicklink_created": "Link rápido criado",
  "comms.quicklink_updated": "Link rápido editado",
  "comms.quicklink_deleted": "Link rápido excluído",
  "vacation.requested": "Férias solicitadas",
  "vacation.recorded": "Férias lançadas pelo G&G",
  "vacation.approved": "Férias aprovadas",
  "vacation.step_approved": "Etapa de aprovação de férias",
  "vacation.rejected": "Férias recusadas",
  "vacation.cancelled": "Férias canceladas",
  "survey.created": "Pesquisa criada",
  "survey.updated": "Pesquisa editada",
  "survey.deleted": "Rascunho de pesquisa excluído",
  "survey.launched": "Pesquisa lançada",
  "survey.closed": "Pesquisa encerrada",
  "survey.paused": "Pesquisa pausada",
  "survey.resumed": "Pesquisa retomada",
  "view_as.started": "Ver como: visualização iniciada",
  "view_as.ended": "Ver como: visualização encerrada",
  "tenant.seeded": "Empresa criada",
  "tenant.demo_data_removed": "Dados de demonstração removidos",
};

export function auditLabel(action: string): string {
  return AUDIT_LABELS[action as AuditAction] ?? action;
}

export const ROLE_LABELS: Record<string, string> = {
  employee: "Colaborador",
  manager: "Gestor",
  editor: "Editor",
  people: "G&G / People",
  admin: "Administrador",
};

export const SCOPE_LABELS: Record<string, string> = {
  SELF: "Somente os próprios dados",
  TEAM_DIRECT: "Equipe direta",
  TEAM_TREE: "Equipe (direta e indireta)",
  ORG_UNIT_TREE: "Área específica",
  TENANT: "Toda a empresa",
};

/** Detalhe curto de um registro de auditoria (título, papel, campos ou pessoa afetada). */
export function describeAudit({ metadata, targetName }: { metadata: Record<string, unknown>; targetName?: string | null }): string | null {
  const parts: string[] = [];
  if (typeof metadata.title === "string") parts.push(metadata.title);
  else if (typeof metadata.label === "string") parts.push(metadata.label);
  if (typeof metadata.role === "string") parts.push(`Papel: ${ROLE_LABELS[metadata.role] ?? metadata.role}`);
  else if (Array.isArray(metadata.fields)) parts.push(`Campos: ${metadata.fields.join(", ")}`);
  if (targetName) parts.push(targetName);
  return parts.length ? parts.join(" · ") : null;
}
