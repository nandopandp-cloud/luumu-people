import type { Permission } from "@/server/authz/permissions";
import type { ModuleKey } from "@/server/modules/flags/modules";

/** Ícones referenciados por nome: config serializável entre Server e Client Components. */
export type NavIcon =
  | "home"
  | "courses"
  | "paths"
  | "development"
  | "surveys"
  | "announcements"
  | "chat"
  | "friends"
  | "notifications"
  | "library"
  | "profile"
  | "achievements"
  | "dashboard"
  | "users"
  | "content"
  | "assessments"
  | "engagement"
  | "reports"
  | "settings"
  | "audit"
  | "customization"
  | "vacation";

export type NavItem = {
  href: string;
  label: string;
  icon: NavIcon;
  /** Correspondência exata do caminho (para itens "raiz" como /gestao). */
  exact?: boolean;
  /** Módulo opcional (feature flag); item oculto quando o módulo está desligado. */
  module?: ModuleKey;
  /** Contador exibido à direita (ex.: notificações não lidas). */
  badge?: number;
  /** Leitura do contador para leitores de tela: [singular, plural]. Padrão: não lida(s). */
  badgeLabel?: [string, string];
};

/** Navegação do colaborador — briefing §47 e mockups. */
export const EMPLOYEE_NAV: NavItem[] = [
  { href: "/inicio", label: "Início", icon: "home" },
  { href: "/meus-cursos", label: "Meus cursos", icon: "courses", module: "learning" },
  { href: "/trilhas", label: "Trilhas", icon: "paths", module: "learning" },
  { href: "/desenvolvimento", label: "Desenvolvimento", icon: "development" },
  { href: "/ferias", label: "Férias", icon: "vacation" },
  { href: "/pesquisas", label: "Pesquisas", icon: "surveys" },
  { href: "/comunicados", label: "Comunicados", icon: "announcements" },
  { href: "/amigos", label: "Amigos", icon: "friends" },
  { href: "/conversas", label: "Conversas", icon: "chat" },
  { href: "/biblioteca", label: "Biblioteca", icon: "library", module: "library" },
];

export const EMPLOYEE_NAV_SECONDARY: NavItem[] = [{ href: "/minhas-conquistas", label: "Minhas conquistas", icon: "achievements" }];

/**
 * Páginas fora da sidebar que continuam na busca ⌘K: o perfil (menu da conta,
 * no avatar) e a central de notificações (sino no topo).
 */
export const EMPLOYEE_ACCOUNT_PAGES: NavItem[] = [
  { href: "/meu-perfil", label: "Meu perfil", icon: "profile" },
  { href: "/notificacoes", label: "Notificações", icon: "notifications" },
];

/** Barra inferior no mobile (styleguide "Navegação mobile"). O perfil fica no menu da conta (avatar no topo). */
export const EMPLOYEE_MOBILE_NAV: NavItem[] = [
  { href: "/inicio", label: "Início", icon: "home" },
  { href: "/desenvolvimento", label: "Desenvolver", icon: "development" },
  { href: "/comunicados", label: "Comunicados", icon: "announcements" },
  { href: "/conversas", label: "Conversas", icon: "chat" },
  { href: "/pesquisas", label: "Pesquisas", icon: "surveys" },
];

export type ManagementNavItem = NavItem & {
  /** Exibido se o ator tiver QUALQUER uma destas permissões (a página revalida). */
  anyOf: Permission[];
  children?: (NavItem & { anyOf: Permission[] })[];
};

/** Navegação administrativa — briefing §48. Filtrada por permissão no servidor. */
export const MANAGEMENT_NAV: ManagementNavItem[] = [
  { href: "/gestao", label: "Dashboard", icon: "dashboard", exact: true, anyOf: ["management.access"] },
  { href: "/gestao/colaboradores", label: "Colaboradores", icon: "users", anyOf: ["people.directory.read"] },
  {
    href: "/gestao/conteudos",
    label: "Conteúdos",
    icon: "content",
    anyOf: ["content.course.create", "content.path.manage", "content.library.manage", "content.assessment.manage"],
    children: [
      { href: "/gestao/conteudos/cursos", label: "Cursos", icon: "courses", anyOf: ["content.course.create", "content.course.edit"], module: "learning" },
      { href: "/gestao/conteudos/trilhas", label: "Trilhas", icon: "paths", anyOf: ["content.path.manage"], module: "learning" },
      { href: "/gestao/conteudos/biblioteca", label: "Biblioteca", icon: "library", anyOf: ["content.library.manage"], module: "library" },
      { href: "/gestao/conteudos/avaliacoes", label: "Avaliações", icon: "assessments", anyOf: ["content.assessment.manage"], module: "learning" },
    ],
  },
  { href: "/gestao/engajamento", label: "Engajamento", icon: "engagement", anyOf: ["learning.progress.read", "content.analytics.read"], module: "learning" },
  { href: "/gestao/pesquisas", label: "Pesquisas", icon: "surveys", anyOf: ["survey.design", "survey.launch", "survey.results.read_aggregate"] },
  { href: "/gestao/desenvolvimento", label: "Desenvolvimento", icon: "development", anyOf: ["development.read"] },
  { href: "/gestao/ferias", label: "Férias", icon: "vacation", anyOf: ["vacation.read"] },
  { href: "/gestao/relatorios", label: "Relatórios", icon: "reports", anyOf: ["reports.read"] },
  { href: "/gestao/comunicacao", label: "Comunicação", icon: "announcements", anyOf: ["comms.announcement.create"] },
  { href: "/gestao/personalizacao", label: "Personalização", icon: "customization", anyOf: ["tenant.settings.manage"] },
  { href: "/gestao/configuracoes", label: "Configurações", icon: "settings", anyOf: ["tenant.settings.manage", "access.roles.manage", "tenant.feature_flags.manage"] },
  { href: "/gestao/auditoria", label: "Auditoria", icon: "audit", anyOf: ["audit.read"] },
];
