import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import {
  acquisitionPeriods,
  addDays,
  approvalChain,
  approvalProgress,
  eligibleFrom,
  endDateOf,
  exceedsDeadline,
  overallStatus,
  periodToDebit,
  todayInBrazil,
  validateVacation,
  vacationTier,
  type AcquisitionPeriod,
  type PeriodStatus,
  type VacationEntry,
  type VacationEntryStatus,
} from "@/lib/vacations";
import { recordAudit, type AuditAction } from "@/server/audit/audit";
import type { AuthenticatedActor } from "@/server/auth/session";
import { can, hasPermissionAnywhere, hasTenantWide } from "@/server/authz/policy";
import { accessibleUsersCondition, dbScopeResolver, directReportsSql, teamTreeSql } from "@/server/authz/resolver";
import * as s from "@/server/db/schema";
import { withTenant, type Tx } from "@/server/db/tenant";
import { badRequest, conflict, forbidden, notFound } from "@/server/http/errors";
import type { VacationCancelInput, VacationDecisionInput, VacationHireDateInput, VacationRecordInput, VacationRequestInput } from "./schemas";

/**
 * Controle de férias (docs/vacations.md).
 *  - VER as férias de alguém: a própria pessoa, ou vacation.read no escopo (Gestor: a cadeia
 *    de gestão abaixo dela, em qualquer área). Colegas da mesma área veem só as DATAS das
 *    férias aprovadas uns dos outros (listPeerVacations).
 *  - PEDIR: só a própria pessoa, de qualquer nível e contrato, com 12 meses de casa e saldo
 *    (regras em src/lib/vacations.ts). Sem gestão direta (topo da hierarquia), o G&G decide.
 *  - APROVAR/RECUSAR: em etapas, subindo pela gestão ATUAL até a primeira pessoa de
 *    Gerência ou acima (`approvalChain`, nível lido do nome do cargo): analista → coordenação
 *    → gerência/head. Cada etapa é da pessoa da vez (vacation.approve); o G&G/Administrador
 *    (vacation.manage na empresa toda) cobre a etapa de quem estiver ausente. Head, Diretoria
 *    e C-level têm o pedido aprovado na hora. Nunca as próprias férias.
 *  - LANÇAR (histórico ou férias acertadas): a gestão DIRETA atual ou o G&G/Administrador
 *    (vacation.manage na empresa toda), nunca para si.
 *  - DATA DE ADMISSÃO (base dos períodos): a gestão direta informa quando está em branco;
 *    o G&G corrige a qualquer tempo, desde que não haja férias lançadas. Nunca a própria.
 *  - CANCELAR: a pessoa, enquanto o pedido está em análise; quem decide, antes do início;
 *    o G&G a qualquer tempo (correção).
 * Fora do escopo → 404 (não revela existência).
 */

type Meta = { ip: string | null; userAgent: string | null; requestId: string };
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

/* ------------------------------------------------------------ autorização */

async function canRead(tx: Tx, actor: AuthenticatedActor, userId: string) {
  return userId === actor.userId || can(actor, "vacation.read", { kind: "user", userId }, dbScopeResolver(tx));
}

async function assertCanRead(tx: Tx, actor: AuthenticatedActor, userId: string) {
  if (!(await canRead(tx, actor, userId))) throw notFound();
}

/** Ids de quem tem o ator como gestor(a) direto(a) hoje. */
async function directReports(tx: Tx, actor: AuthenticatedActor): Promise<Set<string>> {
  if (!hasPermissionAnywhere(actor, "vacation.approve")) return new Set();
  const result = rows<{ id: string }>(await tx.execute(sql`select mr.user_id as id from manager_relationships mr where mr.manager_id = ${actor.userId} and mr.valid_to is null`));
  return new Set(result.map((r) => r.id));
}

function decides(actor: AuthenticatedActor, userId: string, reports: Set<string>) {
  if (userId === actor.userId) return false;
  return reports.has(userId) || hasTenantWide(actor, "vacation.manage");
}

const canRecordFor = (actor: AuthenticatedActor, userId: string, reports: Set<string>) => decides(actor, userId, reports);

/** Informar a admissão: gestão direta só quando está em branco; G&G sempre (sem férias lançadas). */
function canSetHireDate(actor: AuthenticatedActor, userId: string, reports: Set<string>, hireDate: string | null) {
  if (userId === actor.userId) return false;
  return hasTenantWide(actor, "vacation.manage") || (reports.has(userId) && !hireDate);
}

/* ----------------------------------------------------------------- leitura */

type PersonRow = {
  id: string;
  name: string;
  image: string | null;
  position: string | null;
  orgUnitId: string | null;
  orgUnit: string | null;
  hireDate: string | null;
  contractType: string | null;
  managerId: string | null;
  managerName: string | null;
};

function peopleSql(where: SQL): SQL {
  return sql`
    select u.id, u.name, u.image, p.name as position, ou.id as "orgUnitId", ou.name as "orgUnit",
           ep.hire_date::text as "hireDate", ep.contract_type as "contractType",
           mr.manager_id as "managerId", m.name as "managerName"
    from users u
    left join employee_profiles ep on ep.user_id = u.id
    left join employment_assignments ea on ea.user_id = u.id and ea.valid_to is null
    left join positions p on p.id = ea.position_id
    left join org_units ou on ou.id = ea.org_unit_id
    left join manager_relationships mr on mr.user_id = u.id and mr.valid_to is null
    left join users m on m.id = mr.manager_id
    where ${where}
    order by u.name`;
}

type EntryRow = VacationEntry & {
  userId: string;
  source: "request" | "record";
  autoApproved: boolean;
  decidedById: string | null;
  note: string | null;
  decisionNote: string | null;
  requestedByName: string | null;
  decidedByName: string | null;
  cancelledByName: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  cancelledAt: Date | null;
};

async function loadEntries(tx: Tx, userCondition: SQL): Promise<EntryRow[]> {
  return rows<EntryRow>(
    await tx.execute(sql`
      select v.id, v.user_id as "userId", v.acquisition_start::text as "acquisitionStart", v.start_date::text as "startDate", v.end_date::text as "endDate",
             v.days::int as days, v.abono_days::int as "abonoDays", v.status, v.source, v.auto_approved as "autoApproved", v.decided_by as "decidedById",
             v.note, v.decision_note as "decisionNote",
             rb.name as "requestedByName", db.name as "decidedByName", cb.name as "cancelledByName",
             v.created_at as "createdAt", v.decided_at as "decidedAt", v.cancelled_at as "cancelledAt"
      from vacation_requests v
      left join users rb on rb.id = v.requested_by
      left join users db on db.id = v.decided_by
      left join users cb on cb.id = v.cancelled_by
      where ${userCondition}
      order by v.start_date desc, v.created_at desc`),
  ).map((r) => ({
    ...r,
    createdAt: new Date(r.createdAt),
    decidedAt: r.decidedAt ? new Date(r.decidedAt) : null,
    cancelledAt: r.cancelledAt ? new Date(r.cancelledAt) : null,
  }));
}

/* --------------------------------------------------------------- aprovação */

type Ancestor = { id: string; name: string; position: string | null };

/** A cadeia de gestão ATUAL de cada pessoa, da gestão direta para cima (sem ciclos). */
async function ancestorsOf(tx: Tx, userIds: string[]): Promise<Map<string, Ancestor[]>> {
  const result = new Map<string, Ancestor[]>(userIds.map((id) => [id, []]));
  if (!userIds.length) return result;
  const found = rows<Ancestor & { startId: string }>(
    await tx.execute(sql`
      with recursive up(start_id, depth, user_id, path) as (
        select s.id, 0, s.id, array[s.id]
        from unnest(array[${sql.join(userIds.map((id) => sql`${id}::uuid`), sql`, `)}]) as s(id)
        union all
        select up.start_id, up.depth + 1, mr.manager_id, up.path || mr.manager_id
        from up join manager_relationships mr on mr.user_id = up.user_id and mr.valid_to is null
        where up.depth < 10 and not (mr.manager_id = any(up.path))
      )
      select up.start_id as "startId", u.id, u.name, p.name as position
      from up
      join users u on u.id = up.user_id
      left join employment_assignments ea on ea.user_id = u.id and ea.valid_to is null
      left join positions p on p.id = ea.position_id
      where up.depth > 0
      order by up.start_id, up.depth`),
  );
  for (const { startId, ...person } of found) result.get(startId)?.push(person);
  return result;
}

type ApprovalStepRow = { requestId: string; step: number; stepOwnerId: string | null; ownerName: string | null; approvedById: string; approvedByName: string; note: string | null; createdAt: Date };

export type ApprovalStepView = { step: number; ownerName: string | null; approvedByName: string; /** O G&G aprovou a etapa de outra pessoa. */ onBehalf: boolean; note: string | null; createdAt: Date };

type ApprovalInfo = {
  steps: ApprovalStepView[];
  /** Pessoa da vez (pedido em análise); nulo: o G&G decide. */
  next: Ancestor | null;
  /** Quem recebe o pedido depois desta etapa; nulo: esta etapa encerra o pedido. */
  afterNext: Ancestor | null;
  final: boolean;
};

const NO_APPROVAL: ApprovalInfo = { steps: [], next: null, afterNext: null, final: true };

/** Etapas já aprovadas e a próxima, de cada pedido (a cadeia segue a hierarquia atual). */
async function approvalInfo(tx: Tx, entries: Pick<EntryRow, "id" | "userId" | "status" | "source">[]): Promise<Map<string, ApprovalInfo>> {
  const requests = entries.filter((e) => e.source === "request");
  const result = new Map<string, ApprovalInfo>();
  if (!requests.length) return result;
  const steps = rows<ApprovalStepRow>(
    await tx.execute(sql`
      select a.request_id as "requestId", a.step::int as step, a.step_owner_id as "stepOwnerId", o.name as "ownerName",
             a.approved_by as "approvedById", b.name as "approvedByName", a.note, a.created_at as "createdAt"
      from vacation_approvals a
      left join users o on o.id = a.step_owner_id
      join users b on b.id = a.approved_by
      where a.request_id in (${sql.join(requests.map((e) => sql`${e.id}`), sql`, `)})
      order by a.request_id, a.step`),
  );
  const byRequest = new Map<string, ApprovalStepRow[]>();
  for (const row of steps) byRequest.set(row.requestId, [...(byRequest.get(row.requestId) ?? []), row]);
  const pending = requests.filter((e) => e.status === "pending");
  const ancestors = await ancestorsOf(tx, [...new Set(pending.map((e) => e.userId))]);
  for (const entry of requests) {
    const done = byRequest.get(entry.id) ?? [];
    const views = done.map((r) => ({
      step: r.step,
      ownerName: r.ownerName,
      approvedByName: r.approvedByName,
      onBehalf: r.stepOwnerId !== r.approvedById,
      note: r.note,
      createdAt: new Date(r.createdAt),
    }));
    if (entry.status !== "pending") {
      result.set(entry.id, { ...NO_APPROVAL, steps: views });
      continue;
    }
    const progress = approvalProgress(approvalChain(ancestors.get(entry.userId) ?? []), done.map((r) => r.stepOwnerId));
    result.set(entry.id, { steps: views, ...progress });
  }
  return result;
}

/** Decide a etapa da vez: a própria pessoa da etapa ou o G&G cobrindo. Nunca as próprias férias. */
function decidesStep(actor: AuthenticatedActor, entry: Pick<EntryRow, "userId" | "status">, info: ApprovalInfo) {
  if (entry.status !== "pending" || entry.userId === actor.userId) return false;
  return (info.next?.id === actor.userId && hasPermissionAnywhere(actor, "vacation.approve")) || hasTenantWide(actor, "vacation.manage");
}

/** Cancelar: a pessoa (em análise), quem decide ou decidiu (antes do início) ou o G&G (correção). */
function cancels(actor: AuthenticatedActor, entry: Pick<EntryRow, "userId" | "status" | "startDate" | "decidedById">, info: ApprovalInfo, reports: Set<string>, today: string) {
  const isSelf = entry.userId === actor.userId;
  if (entry.status === "pending") return isSelf || decides(actor, entry.userId, reports) || decidesStep(actor, entry, info);
  if (entry.status !== "approved" || isSelf) return false;
  if (hasTenantWide(actor, "vacation.manage")) return true;
  return entry.startDate > today && (decides(actor, entry.userId, reports) || entry.decidedById === actor.userId);
}

/** Todo contrato tem férias controladas (PJ e estágio com as mesmas regras da CLT): basta a admissão. */
const isApplicable = (person: PersonRow) => Boolean(person.hireDate);
const activeEntries = (entries: EntryRow[]) => entries.filter((e) => e.status === "pending" || e.status === "approved");

export type VacationRequestView = Omit<EntryRow, "userId" | "decidedById"> & {
  /** Termina depois do fim do período concessivo (pagamento em dobro). */
  exceedsDeadline: boolean;
  canDecide: boolean;
  canCancel: boolean;
  /** Etapas de aprovação já cumpridas, em ordem. */
  steps: ApprovalStepView[];
  /** Em análise: com quem está o pedido (nulo: com o time de Gente & Gestão). */
  awaiting: { name: string; position: string | null } | null;
  /** Quem recebe o pedido depois da etapa atual (nulo: a etapa atual encerra). */
  nextAfterApproval: string | null;
  /** A etapa atual é do próprio ator (não por cobertura do G&G). */
  myStep: boolean;
};

function toView(entry: EntryRow, periods: AcquisitionPeriod[], today: string, actor: AuthenticatedActor, reports: Set<string>, info: ApprovalInfo = NO_APPROVAL): VacationRequestView {
  const period = periods.find((p) => p.start === entry.acquisitionStart);
  const rest: Omit<EntryRow, "userId" | "decidedById"> & { userId?: string; decidedById?: string | null } = { ...entry };
  delete rest.userId;
  delete rest.decidedById;
  const pending = entry.status === "pending";
  return {
    ...rest,
    exceedsDeadline: period ? exceedsDeadline(entry, period) : false,
    canDecide: decidesStep(actor, entry, info),
    canCancel: cancels(actor, entry, info, reports, today),
    steps: info.steps,
    awaiting: pending && info.next ? { name: info.next.name, position: info.next.position } : null,
    nextAfterApproval: pending && !info.final ? (info.afterNext?.name ?? null) : null,
    myStep: pending && info.next?.id === actor.userId,
  };
}

export type VacationOverview = Awaited<ReturnType<typeof getVacationOverview>>;

/** Férias de uma pessoa (a própria, ou alguém no escopo de vacation.read). */
export async function getVacationOverview(actor: AuthenticatedActor, userId: string = actor.userId) {
  return withTenant(actor, async (tx) => {
    await assertCanRead(tx, actor, userId);
    const [person] = rows<PersonRow>(await tx.execute(peopleSql(sql`u.id = ${userId}`)));
    if (!person) throw notFound();
    const today = todayInBrazil();
    const entries = await loadEntries(tx, sql`v.user_id = ${userId}`);
    const applicable = isApplicable(person);
    const periods = applicable ? acquisitionPeriods(person.hireDate!, today, entries) : [];
    const reports = await directReports(tx, actor);
    const isSelf = userId === actor.userId;
    const debit = periodToDebit(periods);
    const eligibleOn = person.hireDate ? eligibleFrom(person.hireDate) : null;
    const approvedAhead = entries.filter((e) => e.status === "approved" && e.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const approvals = await approvalInfo(tx, entries);
    const chain = approvalChain((await ancestorsOf(tx, [userId])).get(userId) ?? []);
    return {
      person: { id: person.id, name: person.name, image: person.image, position: person.position, orgUnit: person.orgUnit, hireDate: person.hireDate, contractType: person.contractType },
      manager: person.managerId ? { id: person.managerId, name: person.managerName } : null,
      today,
      applicable,
      eligibleFrom: eligibleOn,
      /** 12 meses de casa completos. */
      eligible: Boolean(eligibleOn && today >= eligibleOn),
      periods,
      status: overallStatus(periods),
      /** Período que o próximo pedido debita (o mais antigo com saldo). */
      debitPeriod: debit,
      availableDays: periods.filter((p) => p.status !== "accruing").reduce((sum, p) => sum + p.availableDays, 0),
      nextVacation: approvedAhead[0] ? { startDate: approvedAhead[0].startDate, endDate: approvedAhead[0].endDate, days: approvedAhead[0].days } : null,
      onVacation: approvedAhead.some((e) => e.startDate <= today),
      /** Partes pendentes e aprovadas: o formulário valida o pedido com as mesmas regras do servidor. */
      entries: activeEntries(entries).map(({ id, acquisitionStart, startDate, endDate, days, abonoDays, status }) => ({ id, acquisitionStart, startDate, endDate, days, abonoDays, status })),
      requests: entries.map((e) => toView(e, periods, today, actor, reports, approvals.get(e.id))),
      isSelf,
      /**
       * Quem aprova um pedido novo da pessoa, em ordem. `auto`: Head, Diretoria e C-level,
       * aprovado na hora. Lista vazia sem `auto`: o time de Gente & Gestão decide.
       */
      approvalPath: { auto: vacationTier(person.position) === "executive", approvers: chain.map(({ name, position }) => ({ name, position })) },
      canRequest: isSelf && applicable && debit !== null,
      canRecord: applicable && canRecordFor(actor, userId, reports),
      /** Sem data de admissão não há períodos: a gestão direta (ou o G&G) informa. */
      missingHireDate: !person.hireDate,
      canSetHireDate: canSetHireDate(actor, userId, reports, person.hireDate) && !entries.some((e) => e.status === "pending" || e.status === "approved"),
    };
  });
}

export type TeamVacationMember = {
  id: string;
  /** A própria pessoa: aparece na visão da gestão junto com o time. */
  isSelf: boolean;
  name: string;
  image: string | null;
  position: string | null;
  orgUnitId: string | null;
  orgUnit: string | null;
  managerName: string | null;
  hireDate: string | null;
  applicable: boolean;
  eligibleFrom: string | null;
  status: PeriodStatus | null;
  /** Dias que ainda dá para pedir (períodos adquiridos). */
  availableDays: number;
  /** Saldo do período mais urgente e o prazo dele. */
  urgentPeriod: Pick<AcquisitionPeriod, "start" | "end" | "concessionEnd" | "latestStart" | "remainingDays" | "daysToDeadline" | "status"> | null;
  /** Período em aquisição (o próximo a vencer de direito). */
  currentPeriod: Pick<AcquisitionPeriod, "start" | "end" | "acquiredOn"> | null;
  pendingRequests: number;
  onVacation: boolean;
  nextVacation: { startDate: string; endDate: string; days: number } | null;
};

export type TeamVacationEntry = Pick<EntryRow, "id" | "userId" | "startDate" | "endDate" | "days" | "abonoDays" | "status" | "note" | "createdAt"> &
  Pick<VacationRequestView, "canDecide" | "canCancel" | "exceedsDeadline" | "steps" | "awaiting" | "nextAfterApproval" | "myStep"> & {
    name: string;
  };

export type TeamVacationScope = "times" | "empresa";
export type TeamVacationFilter = { scope?: TeamVacationScope; orgUnitId?: string };

/**
 * A própria pessoa + o time dela, com a situação das férias, pedidos em análise e o mapa.
 *  - "times": a cadeia de gestão abaixo da pessoa (liderados diretos e indiretos), em
 *    todas as áreas que ela lidera. É a visão padrão de quem lidera alguém.
 *  - "empresa": só com vacation.read na empresa toda (G&G/Administrador); é a visão padrão
 *    de quem tem esse alcance e não lidera ninguém.
 * `areas` lista as áreas (lotação atual) das pessoas no escopo; `orgUnitId` filtra uma delas.
 */
export async function listTeamVacations(actor: AuthenticatedActor, filter: TeamVacationFilter = {}) {
  return withTenant(actor, async (tx) => {
    const tenantWide = hasTenantWide(actor, "vacation.read");
    const [lead] = rows<{ leads: boolean }>(await tx.execute(sql`select exists(select 1 from ${directReportsSql(actor.userId)} d(user_id)) as leads`));
    const leads = Boolean(lead?.leads);
    const scope: TeamVacationScope = tenantWide && (filter.scope === "empresa" || (!filter.scope && !leads)) ? "empresa" : "times";
    // Fora do alcance da empresa toda, o escopo da permissão (TEAM_TREE do Gestor) já é a cadeia.
    const inScope = (column: SQL) =>
      scope === "empresa" ? sql`true` : tenantWide ? sql`${column} in ${teamTreeSql(actor.userId)}` : accessibleUsersCondition(actor, "vacation.read", column);
    const all = rows<PersonRow>(await tx.execute(peopleSql(sql`u.status = 'active' and (u.id = ${actor.userId} or ${inScope(sql`u.id`)})`)));
    const areaCounts = new Map<string, { id: string; name: string; people: number }>();
    for (const p of all) {
      if (!p.orgUnitId) continue;
      const area = areaCounts.get(p.orgUnitId) ?? { id: p.orgUnitId, name: p.orgUnit ?? "", people: 0 };
      area.people += 1;
      areaCounts.set(p.orgUnitId, area);
    }
    const areas = [...areaCounts.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const orgUnitId = filter.orgUnitId && areaCounts.has(filter.orgUnitId) ? filter.orgUnitId : null;
    const people = orgUnitId ? all.filter((p) => p.orgUnitId === orgUnitId) : all;
    const today = todayInBrazil();
    const ids = people.map((p) => p.id);
    const entries = ids.length ? await loadEntries(tx, sql`v.user_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`) : [];
    const reports = await directReports(tx, actor);
    const byUser = new Map<string, EntryRow[]>();
    for (const e of entries) byUser.set(e.userId, [...(byUser.get(e.userId) ?? []), e]);

    const names = new Map(people.map((p) => [p.id, p.name]));
    const periodsOf = new Map<string, AcquisitionPeriod[]>();
    const members: TeamVacationMember[] = people.map((person) => {
      const mine = byUser.get(person.id) ?? [];
      const applicable = isApplicable(person);
      const periods = applicable ? acquisitionPeriods(person.hireDate!, today, mine) : [];
      periodsOf.set(person.id, periods);
      const status = overallStatus(periods);
      const urgent = periods.find((p) => p.status === status && p.status !== "accruing" && p.remainingDays > 0) ?? periods.find((p) => p.status !== "accruing" && p.remainingDays > 0) ?? null;
      const current = periods.find((p) => p.status === "accruing") ?? null;
      const ahead = mine.filter((e) => e.status === "approved" && e.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
      return {
        id: person.id,
        isSelf: person.id === actor.userId,
        name: person.name,
        image: person.image,
        position: person.position,
        orgUnitId: person.orgUnitId,
        orgUnit: person.orgUnit,
        managerName: person.managerName,
        hireDate: person.hireDate,
        applicable,
        eligibleFrom: person.hireDate ? eligibleFrom(person.hireDate) : null,
        status,
        availableDays: periods.filter((p) => p.status !== "accruing").reduce((sum, p) => sum + p.availableDays, 0),
        urgentPeriod: urgent
          ? { start: urgent.start, end: urgent.end, concessionEnd: urgent.concessionEnd, latestStart: urgent.latestStart, remainingDays: urgent.remainingDays, daysToDeadline: urgent.daysToDeadline, status: urgent.status }
          : null,
        currentPeriod: current ? { start: current.start, end: current.end, acquiredOn: current.acquiredOn } : null,
        pendingRequests: mine.filter((e) => e.status === "pending").length,
        onVacation: ahead.some((e) => e.startDate <= today),
        nextVacation: ahead[0] ? { startDate: ahead[0].startDate, endDate: ahead[0].endDate, days: ahead[0].days } : null,
      };
    });

    const visible = entries.filter((e) => names.has(e.userId));
    const approvals = await approvalInfo(tx, visible.filter((e) => e.status === "pending"));
    const toTeamEntry = (e: EntryRow): TeamVacationEntry => {
      const view = toView(e, periodsOf.get(e.userId) ?? [], today, actor, reports, approvals.get(e.id));
      return {
        id: e.id,
        userId: e.userId,
        name: names.get(e.userId)!,
        startDate: e.startDate,
        endDate: e.endDate,
        days: e.days,
        abonoDays: e.abonoDays,
        status: e.status,
        note: e.note,
        createdAt: e.createdAt,
        canDecide: view.canDecide,
        canCancel: view.canCancel,
        exceedsDeadline: view.exceedsDeadline,
        steps: view.steps,
        awaiting: view.awaiting,
        nextAfterApproval: view.nextAfterApproval,
        myStep: view.myStep,
      };
    };
    // Primeiro o que está na vez de quem vê; depois pela data de início.
    const pending = visible
      .filter((e) => e.status === "pending")
      .map(toTeamEntry)
      .sort((a, b) => Number(b.myStep) - Number(a.myStep) || a.startDate.localeCompare(b.startDate));
    // Mapa: partes aprovadas e em análise do ano passado em diante.
    const mapFrom = `${Number(today.slice(0, 4)) - 1}-01-01`;
    const calendar = visible.filter((e) => (e.status === "approved" || e.status === "pending") && e.endDate >= mapFrom).map(toTeamEntry);
    const in30 = addDays(today, 30);

    return {
      today,
      members,
      pending,
      calendar,
      kpis: {
        people: members.filter((m) => m.applicable).length,
        expired: members.filter((m) => m.status === "expired").length,
        expiring: members.filter((m) => m.status === "expiring").length,
        pending: pending.length,
        /** Pedidos cuja etapa atual é de quem vê. */
        awaitingMe: pending.filter((p) => p.myStep).length,
        onVacation: members.filter((m) => m.onVacation).length,
        upcoming: members.filter((m) => !m.onVacation && m.nextVacation && m.nextVacation.startDate <= in30).length,
      },
      tenantWide,
      scope,
      /** G&G/Administrador que também lidera alguém alterna entre "Meus times" e "Empresa toda". */
      canSwitchScope: tenantWide && leads,
      areas,
      orgUnitId,
      canManage: hasTenantWide(actor, "vacation.manage"),
    };
  });
}

export type PeerVacations = Awaited<ReturnType<typeof listPeerVacations>>;

/**
 * Férias dos colegas da MESMA área (lotação atual), inclusive a liderança dela: capacidade
 * de quem pertence à área, não permissão. Só datas de férias APROVADAS, do ano passado em
 * diante — nunca saldo, vencidas, pedidos em análise, abono ou comentários (dados de RH).
 */
export async function listPeerVacations(actor: AuthenticatedActor) {
  return withTenant(actor, async (tx) => {
    const [unit] = rows<{ id: string; name: string }>(
      await tx.execute(sql`select ou.id, ou.name from employment_assignments ea join org_units ou on ou.id = ea.org_unit_id where ea.user_id = ${actor.userId} and ea.valid_to is null`),
    );
    const today = todayInBrazil();
    if (!unit) return { today, orgUnit: null, members: [], entries: [] };
    const members = rows<{ id: string; name: string; image: string | null; position: string | null }>(
      await tx.execute(sql`
        select u.id, u.name, u.image, p.name as position
        from users u
        join employment_assignments ea on ea.user_id = u.id and ea.valid_to is null
        left join positions p on p.id = ea.position_id
        where u.status = 'active' and u.id <> ${actor.userId} and ea.org_unit_id = ${unit.id}
        order by u.name`),
    );
    const ids = members.map((m) => m.id);
    const from = `${Number(today.slice(0, 4)) - 1}-01-01`;
    const entries = ids.length
      ? rows<{ id: string; userId: string; startDate: string; endDate: string; days: number }>(
          await tx.execute(sql`
            select v.id, v.user_id as "userId", v.start_date::text as "startDate", v.end_date::text as "endDate", v.days::int as days
            from vacation_requests v
            where v.status = 'approved' and v.end_date >= ${from} and v.user_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
            order by v.start_date`),
        ).map((e) => ({ ...e, status: "approved" as const }))
      : [];
    return { today, orgUnit: unit.name, members, entries };
  });
}

export type TeamCalendar = Awaited<ReturnType<typeof getTeamCalendar>>;

/**
 * "Calendário do time" da área do colaborador. Quem lidera alguém (e tem vacation.read) vê a
 * própria pessoa + a cadeia de gestão abaixo dela, com quantos estão em período vencido; os
 * demais veem a própria pessoa + os colegas da mesma área, só com datas aprovadas (como em
 * `listPeerVacations`), sem nenhum dado de saldo.
 */
export async function getTeamCalendar(actor: AuthenticatedActor) {
  const leads =
    hasPermissionAnywhere(actor, "vacation.read") &&
    (await withTenant(actor, async (tx) => Boolean(rows<{ leads: boolean }>(await tx.execute(sql`select exists(select 1 from ${directReportsSql(actor.userId)} d(user_id)) as leads`))[0]?.leads)));
  if (leads) {
    const team = await listTeamVacations(actor, { scope: "times" });
    const members = team.members
      .map((m) => ({ id: m.id, name: m.name, image: m.image, position: m.position, isSelf: m.isSelf }))
      .sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.name.localeCompare(b.name, "pt-BR"));
    return {
      today: team.today,
      kind: "team" as const,
      orgUnit: null,
      members,
      entries: team.calendar.filter((e) => e.status === "approved").map(({ id, userId, startDate, endDate, days }) => ({ id, userId, startDate, endDate, days })),
      /** Pessoas do time com férias vencidas (só para quem lidera). */
      expired: team.kpis.expired,
    };
  }
  const peers = await listPeerVacations(actor);
  const self = await withTenant(actor, async (tx) => {
    const [person] = rows<{ id: string; name: string; image: string | null; position: string | null }>(
      await tx.execute(sql`
        select u.id, u.name, u.image, p.name as position from users u
        left join employment_assignments ea on ea.user_id = u.id and ea.valid_to is null
        left join positions p on p.id = ea.position_id
        where u.id = ${actor.userId}`),
    );
    const entries = rows<{ id: string; userId: string; startDate: string; endDate: string; days: number }>(
      await tx.execute(sql`
        select v.id, v.user_id as "userId", v.start_date::text as "startDate", v.end_date::text as "endDate", v.days::int as days
        from vacation_requests v
        where v.user_id = ${actor.userId} and v.status = 'approved' and v.end_date >= ${`${Number(peers.today.slice(0, 4)) - 1}-01-01`}
        order by v.start_date`),
    );
    return { person, entries };
  });
  return {
    today: peers.today,
    kind: "area" as const,
    orgUnit: peers.orgUnit,
    members: [...(self.person ? [{ ...self.person, isSelf: true }] : []), ...peers.members.map((m) => ({ ...m, isSelf: false }))],
    entries: [...self.entries, ...peers.entries.map(({ id, userId, startDate, endDate, days }) => ({ id, userId, startDate, endDate, days }))],
    expired: null,
  };
}

/* -------------------------------------------------------------- alterações */

async function audit(tx: Tx, actor: AuthenticatedActor, action: AuditAction, requestId: string, userId: string, meta: Meta, extra: Record<string, unknown> = {}) {
  await recordAudit(tx, {
    tenantId: actor.tenantId,
    actorUserId: actor.userId,
    action,
    resourceType: "vacation_request",
    resourceId: requestId,
    metadata: { userId, ...extra },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });
}

/** Sobreposição detectada pelo trigger do banco (corrida entre duas gravações). */
function isOverlapError(error: unknown) {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === "23P01") return true;
  }
  return false;
}

async function insertEntry(tx: Tx, values: typeof s.vacationRequests.$inferInsert) {
  try {
    const [row] = await tx.insert(s.vacationRequests).values(values).returning({ id: s.vacationRequests.id });
    return row!;
  } catch (error) {
    if (isOverlapError(error)) throw conflict("Estas datas se sobrepõem a outras férias da pessoa.");
    throw error;
  }
}

async function loadPerson(tx: Tx, userId: string) {
  const [person] = rows<PersonRow>(await tx.execute(peopleSql(sql`u.id = ${userId}`)));
  if (!person) throw notFound();
  return person;
}

/**
 * Pedido da própria pessoa: nasce em análise e sobe pela gestão (`approvalChain`). Head,
 * Diretoria e C-level não precisam de aprovação: o pedido nasce aprovado (`auto_approved`).
 */
export async function requestVacation(actor: AuthenticatedActor, input: VacationRequestInput, meta: Meta) {
  return withTenant(actor, async (tx) => {
    const person = await loadPerson(tx, actor.userId);
    if (!isApplicable(person)) throw badRequest("Sua data de admissão ainda não foi informada. Sua gestão direta (ou o time de Gente & Gestão) informa, e aí seu saldo aparece.");
    const today = todayInBrazil();
    const entries = await loadEntries(tx, sql`v.user_id = ${actor.userId}`);
    const periods = acquisitionPeriods(person.hireDate!, today, entries);
    const period = periodToDebit(periods);
    if (!period) {
      const from = eligibleFrom(person.hireDate!);
      throw badRequest(today < from ? `Você poderá pedir férias a partir de ${from.split("-").reverse().join("/")}, quando completar 12 meses de empresa.` : "Você não tem saldo de férias disponível.");
    }
    const active = activeEntries(entries);
    const problem = validateVacation(input, { period, periodEntries: active.filter((e) => e.acquisitionStart === period.start), personEntries: active, today, mode: "request" });
    if (problem) throw badRequest(problem);
    const auto = vacationTier(person.position) === "executive";
    const row = await insertEntry(tx, {
      tenantId: actor.tenantId,
      userId: actor.userId,
      acquisitionStart: period.start,
      startDate: input.startDate,
      endDate: endDateOf(input.startDate, input.days),
      days: input.days,
      abonoDays: input.abonoDays,
      status: auto ? "approved" : "pending",
      source: "request",
      autoApproved: auto,
      decidedAt: auto ? new Date() : null,
      note: input.note || null,
      requestedBy: actor.userId,
    });
    await audit(tx, actor, "vacation.requested", row.id, actor.userId, meta, { days: input.days, abonoDays: input.abonoDays, ...(auto ? { autoApproved: true } : {}) });
    if (auto) return { id: row.id, status: "approved" as const, awaiting: null };
    const [first] = approvalChain((await ancestorsOf(tx, [actor.userId])).get(actor.userId) ?? []);
    return { id: row.id, status: "pending" as const, awaiting: first?.name ?? null };
  });
}

/** Lançamento do G&G para outra pessoa (histórico ou férias acertadas): nasce aprovado. */
export async function recordVacation(actor: AuthenticatedActor, input: VacationRecordInput, meta: Meta) {
  return withTenant(actor, async (tx) => {
    if (input.userId === actor.userId) {
      await loadPerson(tx, actor.userId);
      throw forbidden("Suas férias são lançadas pela sua gestão ou pelo time de Gente & Gestão.");
    }
    if (!canRecordFor(actor, input.userId, await directReports(tx, actor))) {
      await assertCanRead(tx, actor, input.userId);
      throw forbidden("Só a gestão direta ou o time de Gente & Gestão lança férias.");
    }
    const person = await loadPerson(tx, input.userId);
    if (!isApplicable(person)) throw badRequest("O contrato desta pessoa não tem férias controladas na plataforma.");
    const today = todayInBrazil();
    const entries = await loadEntries(tx, sql`v.user_id = ${input.userId}`);
    const periods = acquisitionPeriods(person.hireDate!, today, entries);
    const period = input.acquisitionStart ? periods.find((p) => p.start === input.acquisitionStart) : periodToDebit(periods);
    if (!period) throw badRequest(input.acquisitionStart ? "Período aquisitivo não encontrado para esta pessoa." : "Esta pessoa não tem saldo de férias disponível.");
    const active = activeEntries(entries);
    const problem = validateVacation(input, { period, periodEntries: active.filter((e) => e.acquisitionStart === period.start), personEntries: active, today, mode: "record" });
    if (problem) throw badRequest(problem);
    const row = await insertEntry(tx, {
      tenantId: actor.tenantId,
      userId: input.userId,
      acquisitionStart: period.start,
      startDate: input.startDate,
      endDate: endDateOf(input.startDate, input.days),
      days: input.days,
      abonoDays: input.abonoDays,
      status: "approved",
      source: "record",
      note: input.note || null,
      requestedBy: actor.userId,
      decidedBy: actor.userId,
      decidedAt: new Date(),
    });
    await audit(tx, actor, "vacation.recorded", row.id, input.userId, meta, { days: input.days, abonoDays: input.abonoDays });
    return row;
  });
}

async function loadRequest(tx: Tx, actor: AuthenticatedActor, requestId: string) {
  const [entry] = await tx
    .select({
      id: s.vacationRequests.id,
      userId: s.vacationRequests.userId,
      status: s.vacationRequests.status,
      source: s.vacationRequests.source,
      startDate: s.vacationRequests.startDate,
      decidedById: s.vacationRequests.decidedBy,
    })
    .from(s.vacationRequests)
    .where(eq(s.vacationRequests.id, requestId));
  if (!entry) throw notFound();
  await assertCanRead(tx, actor, entry.userId);
  return entry as { id: string; userId: string; status: VacationEntryStatus; source: "request" | "record"; startDate: string; decidedById: string | null };
}

/** Outra pessoa decidiu este pedido ao mesmo tempo (etapa fora de ordem ou já decidido). */
function isConcurrentDecision(error: unknown) {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const { code, message } = e as { code?: unknown; message?: unknown };
    if (code === "23505") return true;
    if (code === "P0001" && typeof message === "string" && /fora de ordem|em análise/.test(message)) return true;
  }
  return false;
}

/**
 * Aprovar ou recusar a etapa da vez de um pedido em análise: a pessoa da etapa (gestão,
 * subindo até a Gerência ou acima) ou o G&G cobrindo. Aprovar uma etapa intermediária
 * passa o pedido para a próxima pessoa; a última aprova o pedido. Recusar encerra em
 * qualquer etapa. Nunca as próprias férias.
 */
export async function decideVacation(actor: AuthenticatedActor, requestId: string, input: VacationDecisionInput, meta: Meta) {
  try {
    return await withTenant(actor, async (tx) => {
      const entry = await loadRequest(tx, actor, requestId);
      if (entry.userId === actor.userId) throw forbidden("Suas férias são aprovadas pela sua gestão.");
      if (entry.status !== "pending") throw conflict("Este pedido já foi decidido.");
      const info = (await approvalInfo(tx, [entry])).get(entry.id) ?? NO_APPROVAL;
      if (!decidesStep(actor, entry, info)) {
        throw forbidden(info.next ? `Esta etapa da aprovação é de ${info.next.name}.` : "Sem gestão cadastrada, quem decide é o time de Gente & Gestão.");
      }
      const step = info.steps.length + 1;
      const now = new Date();
      if (input.decision === "reject") {
        await tx
          .update(s.vacationRequests)
          .set({ status: "rejected", decisionNote: input.note || null, decidedBy: actor.userId, decidedAt: now })
          .where(and(eq(s.vacationRequests.id, requestId), eq(s.vacationRequests.status, "pending")));
        await audit(tx, actor, "vacation.rejected", requestId, entry.userId, meta, { step });
        return { id: requestId, status: "rejected" as const, awaiting: null };
      }
      await tx.insert(s.vacationApprovals).values({
        tenantId: actor.tenantId,
        requestId,
        step,
        stepOwnerId: info.next?.id ?? null,
        approvedBy: actor.userId,
        note: input.note || null,
      });
      if (!info.final && info.afterNext) {
        await audit(tx, actor, "vacation.step_approved", requestId, entry.userId, meta, { step, nextApproverId: info.afterNext.id });
        return { id: requestId, status: "pending" as const, awaiting: info.afterNext.name };
      }
      await tx
        .update(s.vacationRequests)
        .set({ status: "approved", decisionNote: input.note || null, decidedBy: actor.userId, decidedAt: now })
        .where(and(eq(s.vacationRequests.id, requestId), eq(s.vacationRequests.status, "pending")));
      await audit(tx, actor, "vacation.approved", requestId, entry.userId, meta, { step });
      return { id: requestId, status: "approved" as const, awaiting: null };
    });
  } catch (error) {
    if (isConcurrentDecision(error)) throw conflict("Este pedido acabou de ser decidido por outra pessoa. Atualize a página.");
    throw error;
  }
}

/** Cancelar: a pessoa (em análise), quem decide ou decidiu (antes do início) ou o G&G (correção). */
export async function cancelVacation(actor: AuthenticatedActor, requestId: string, input: VacationCancelInput, meta: Meta) {
  return withTenant(actor, async (tx) => {
    const entry = await loadRequest(tx, actor, requestId);
    const today = todayInBrazil();
    const isSelf = entry.userId === actor.userId;
    const info = entry.status === "pending" ? ((await approvalInfo(tx, [entry])).get(entry.id) ?? NO_APPROVAL) : NO_APPROVAL;
    const allowed = cancels(actor, entry, info, await directReports(tx, actor), today);
    if (!allowed) {
      if (entry.status === "rejected" || entry.status === "cancelled") throw conflict("Este pedido já foi encerrado.");
      throw forbidden(isSelf ? "Férias aprovadas só podem ser canceladas pela sua gestão ou pelo time de Gente & Gestão." : "Você não pode cancelar estas férias.");
    }
    await tx
      .update(s.vacationRequests)
      .set({ status: "cancelled", cancelledBy: actor.userId, cancelledAt: new Date(), ...(input.note ? { decisionNote: input.note } : {}) })
      .where(eq(s.vacationRequests.id, requestId));
    await audit(tx, actor, "vacation.cancelled", requestId, entry.userId, meta, { from: entry.status });
    return { id: requestId, status: "cancelled" as const };
  });
}

/**
 * Data de admissão, base dos períodos aquisitivos. A gestão direta informa quando está em
 * branco; o G&G corrige a qualquer tempo. Com férias lançadas ou em análise, não muda: os
 * lançamentos apontam o período da data atual.
 */
export async function setHireDate(actor: AuthenticatedActor, userId: string, input: VacationHireDateInput, meta: Meta) {
  if (input.hireDate > todayInBrazil()) throw badRequest("A data de admissão não pode ser uma data futura.");
  return withTenant(actor, async (tx) => {
    await assertCanRead(tx, actor, userId);
    if (userId === actor.userId) throw forbidden("Sua data de admissão é informada pela sua gestão ou pelo time de Gente & Gestão.");
    const person = await loadPerson(tx, userId);
    if (!canSetHireDate(actor, userId, await directReports(tx, actor), person.hireDate)) {
      throw forbidden(person.hireDate ? "A data de admissão já foi informada. Para corrigir, fale com o time de Gente & Gestão." : "Só a gestão direta ou o time de Gente & Gestão informa a data de admissão.");
    }
    if (person.hireDate === input.hireDate) return { hireDate: input.hireDate };
    const entries = activeEntries(await loadEntries(tx, sql`v.user_id = ${userId}`));
    if (entries.length) throw conflict("Esta pessoa já tem férias lançadas ou em análise pela data de admissão atual. Cancele esses lançamentos antes de mudar a data.");
    const [profile] = await tx.select({ userId: s.employeeProfiles.userId }).from(s.employeeProfiles).where(eq(s.employeeProfiles.userId, userId));
    if (profile) await tx.update(s.employeeProfiles).set({ hireDate: input.hireDate, updatedAt: new Date() }).where(eq(s.employeeProfiles.userId, userId));
    else await tx.insert(s.employeeProfiles).values({ userId, tenantId: actor.tenantId, hireDate: input.hireDate });
    await recordAudit(tx, {
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      action: "people.updated",
      resourceType: "user",
      resourceId: userId,
      metadata: { fields: ["hireDate"], via: "vacations" },
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { hireDate: input.hireDate };
  });
}

/* ----------------------------------------------------------- notificações */

export type VacationNoticeKind = "awaiting" | "step" | "approved" | "rejected" | "cancelled" | "outcome";

/** Um aviso de férias para o sino (montado em texto pela central de notificações). */
export type VacationNotice = {
  /** `vacreq|vacstep|vacdec|vaccancel|vacdone:<id>`. */
  key: string;
  kind: VacationNoticeKind;
  at: Date;
  /** Quem fez a ação (ou quem pediu, quando o pedido chega na vez de quem aprova). */
  actor: { name: string; image: string | null };
  /** Dono das férias (avisos para quem aprova). */
  owner: { id: string; name: string };
  startDate: string;
  endDate: string;
  days: number;
  /** Etapa aprovada: com quem o pedido está agora. Na vez de quem aprova: quem já aprovou antes. */
  other: string | null;
  /** Desfecho (`outcome`) e recusa: situação final e o comentário. */
  outcome: "approved" | "rejected" | "cancelled" | null;
  note: string | null;
  /** Sem gestão cadastrada: o G&G decide. */
  peopleTeam: boolean;
};

type NoticeRow = {
  id: string;
  userId: string;
  ownerName: string;
  ownerImage: string | null;
  startDate: string;
  endDate: string;
  days: number;
  status: VacationEntryStatus;
  source: "request" | "record";
  createdAt: Date;
  decidedAt: Date | null;
  decidedById: string | null;
  decidedByName: string | null;
  decidedByImage: string | null;
  decisionNote: string | null;
  cancelledAt: Date | null;
  cancelledById: string | null;
  cancelledByName: string | null;
  cancelledByImage: string | null;
};

const displayName = (alias: string) => sql.raw(`coalesce(nullif(${alias}p.preferred_name, ''), ${alias}.name)`);

function noticeRowsSql(where: SQL): SQL {
  return sql`
    select v.id, v.user_id as "userId", ${displayName("o")} as "ownerName", o.image as "ownerImage",
           v.start_date::text as "startDate", v.end_date::text as "endDate", v.days::int as days, v.status, v.source, v.created_at as "createdAt",
           v.decided_at as "decidedAt", v.decided_by as "decidedById", ${displayName("d")} as "decidedByName", d.image as "decidedByImage", v.decision_note as "decisionNote",
           v.cancelled_at as "cancelledAt", v.cancelled_by as "cancelledById", ${displayName("c")} as "cancelledByName", c.image as "cancelledByImage"
    from vacation_requests v
    join users o on o.id = v.user_id left join employee_profiles op on op.user_id = o.id
    left join users d on d.id = v.decided_by left join employee_profiles dp on dp.user_id = d.id
    left join users c on c.id = v.cancelled_by left join employee_profiles cp on cp.user_id = c.id
    where ${where}
    order by v.created_at desc
    limit 100`;
}

const asDate = (d: Date | string | null) => (d ? new Date(d) : null);

/**
 * Avisos de férias da pessoa, calculados do estado atual (somem sozinhos quando a etapa é
 * decidida ou o pedido é cancelado):
 *  - para quem APROVA: pedidos em que a etapa da vez é dela (ou, no G&G, pedidos de quem não
 *    tem gestão cadastrada);
 *  - para quem PEDIU: cada etapa aprovada, a aprovação final, a recusa e o cancelamento feito
 *    por outra pessoa;
 *  - para quem APROVOU uma etapa: o desfecho (aprovado, recusado ou cancelado por outra pessoa).
 * Pedido aprovado na hora (Head, Diretoria, C-level) não gera aviso.
 */
export async function vacationNotices(tx: Tx, actor: AuthenticatedActor, since: Date): Promise<VacationNotice[]> {
  const notices: VacationNotice[] = [];
  const range = (r: Pick<NoticeRow, "startDate" | "endDate" | "days">) => ({ startDate: r.startDate, endDate: r.endDate, days: r.days });
  const norm = (r: NoticeRow): NoticeRow => ({ ...r, createdAt: new Date(r.createdAt), decidedAt: asDate(r.decidedAt), cancelledAt: asDate(r.cancelledAt) });

  // 1. Na vez de quem aprova.
  const approver = hasPermissionAnywhere(actor, "vacation.approve");
  const coversNoManager = hasTenantWide(actor, "vacation.manage");
  if (approver || coversNoManager) {
    const scope = [
      ...(approver ? [sql`v.user_id in ${teamTreeSql(actor.userId)}`] : []),
      ...(coversNoManager ? [sql`not exists (select 1 from manager_relationships mr where mr.user_id = v.user_id and mr.valid_to is null)`] : []),
    ];
    const pending = rows<NoticeRow>(await tx.execute(noticeRowsSql(sql`v.status = 'pending' and v.source = 'request' and v.user_id <> ${actor.userId} and (${sql.join(scope, sql` or `)})`))).map(norm);
    const info = await approvalInfo(tx, pending);
    for (const r of pending) {
      const i = info.get(r.id);
      if (!i) continue;
      const mine = i.next ? i.next.id === actor.userId : coversNoManager;
      if (!mine) continue;
      const last = i.steps.at(-1);
      notices.push({
        key: `vacreq:${r.id}`,
        kind: "awaiting",
        at: last ? last.createdAt : r.createdAt,
        actor: { name: r.ownerName, image: r.ownerImage },
        owner: { id: r.userId, name: r.ownerName },
        ...range(r),
        other: last ? last.approvedByName : null,
        outcome: null,
        note: null,
        peopleTeam: !i.next,
      });
    }
  }

  // 2. Para quem pediu: etapas, decisão e cancelamento por outra pessoa.
  const own = rows<NoticeRow>(
    await tx.execute(
      noticeRowsSql(
        sql`v.user_id = ${actor.userId} and v.source = 'request' and not v.auto_approved and (
          v.status = 'pending' or v.decided_at >= ${since} or v.cancelled_at >= ${since}
          or exists (select 1 from vacation_approvals a where a.request_id = v.id and a.created_at >= ${since}))`,
      ),
    ),
  ).map(norm);
  const ownInfo = await approvalInfo(tx, own);
  const stepMeta = new Map<string, { id: string; image: string | null }>();
  if (own.length) {
    const meta = rows<{ id: string; requestId: string; step: number; image: string | null }>(
      await tx.execute(sql`
        select a.id, a.request_id as "requestId", a.step::int as step, b.image
        from vacation_approvals a join users b on b.id = a.approved_by
        where a.request_id in (${sql.join(own.map((r) => sql`${r.id}`), sql`, `)})`),
    );
    for (const m of meta) stepMeta.set(`${m.requestId}:${m.step}`, { id: m.id, image: m.image });
  }
  for (const r of own) {
    const i = ownInfo.get(r.id) ?? NO_APPROVAL;
    const steps = i.steps.filter((st) => st.createdAt >= since);
    // A última etapa de um pedido aprovado é a própria aprovação (aviso de decisão).
    const intermediate = r.status === "approved" ? steps.filter((st) => st.step !== i.steps.length) : steps;
    for (const [index, st] of intermediate.entries()) {
      const after = i.steps.find((x) => x.step === st.step + 1);
      const meta = stepMeta.get(`${r.id}:${st.step}`);
      if (!meta) continue;
      notices.push({
        key: `vacstep:${meta.id}`,
        kind: "step",
        at: st.createdAt,
        actor: { name: st.approvedByName, image: meta.image },
        owner: { id: r.userId, name: r.ownerName },
        ...range(r),
        // Com quem ficou: a próxima etapa, se já aconteceu; senão, a pessoa da vez.
        other: after ? (after.ownerName ?? after.approvedByName) : r.status === "pending" && index === intermediate.length - 1 ? (i.next?.name ?? null) : null,
        outcome: null,
        note: null,
        peopleTeam: r.status === "pending" && !after && !i.next,
      });
    }
    if ((r.status === "approved" || r.status === "rejected") && r.decidedById && r.decidedById !== actor.userId && r.decidedAt && r.decidedAt >= since) {
      notices.push({
        key: `vacdec:${r.id}`,
        kind: r.status,
        at: r.decidedAt,
        actor: { name: r.decidedByName ?? "", image: r.decidedByImage },
        owner: { id: r.userId, name: r.ownerName },
        ...range(r),
        other: null,
        outcome: r.status,
        note: r.decisionNote,
        peopleTeam: false,
      });
    }
    if (r.status === "cancelled" && r.cancelledById && r.cancelledById !== actor.userId && r.cancelledAt && r.cancelledAt >= since) {
      notices.push({
        key: `vaccancel:${r.id}`,
        kind: "cancelled",
        at: r.cancelledAt,
        actor: { name: r.cancelledByName ?? "", image: r.cancelledByImage },
        owner: { id: r.userId, name: r.ownerName },
        ...range(r),
        other: null,
        outcome: "cancelled",
        note: null,
        peopleTeam: false,
      });
    }
  }

  // 3. Para quem aprovou uma etapa: o desfecho, quando decidido por outra pessoa.
  const approved = rows<NoticeRow>(
    await tx.execute(
      noticeRowsSql(
        sql`v.user_id <> ${actor.userId} and exists (select 1 from vacation_approvals a where a.request_id = v.id and a.approved_by = ${actor.userId}) and (
          (v.status in ('approved', 'rejected') and v.decided_at >= ${since} and v.decided_by <> ${actor.userId})
          or (v.status = 'cancelled' and v.cancelled_at >= ${since} and v.cancelled_by <> ${actor.userId}))`,
      ),
    ),
  ).map(norm);
  for (const r of approved) {
    const cancelled = r.status === "cancelled";
    notices.push({
      key: `vacdone:${r.id}`,
      kind: "outcome",
      at: (cancelled ? r.cancelledAt : r.decidedAt)!,
      actor: cancelled ? { name: r.cancelledByName ?? "", image: r.cancelledByImage } : { name: r.decidedByName ?? "", image: r.decidedByImage },
      owner: { id: r.userId, name: r.ownerName },
      ...range(r),
      other: null,
      outcome: r.status === "pending" ? null : (r.status as "approved" | "rejected" | "cancelled"),
      note: null,
      peopleTeam: false,
    });
  }
  return notices;
}
