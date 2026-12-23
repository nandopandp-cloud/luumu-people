/**
 * Regras de férias — funções PURAS, sem I/O, usadas pelo servidor (autoridade)
 * e pelo formulário (validação ao vivo). Base: CLT arts. 129–145 (com a reforma
 * de 2017). Datas em ISO (aaaa-mm-dd), calculadas em UTC para não sofrer com fuso.
 * Contrato completo em docs/vacations.md.
 *
 *  - Período AQUISITIVO: cada 12 meses de casa, contados da admissão. Ao completar,
 *    a pessoa ganha 30 dias de férias.
 *  - Período CONCESSIVO: os 12 meses seguintes, em que as férias precisam ser
 *    tiradas. Depois disso o saldo está VENCIDO (a empresa paga em dobro).
 *  - Até 3 partes por período: uma com 14 dias ou mais, as outras com 5 ou mais.
 *  - Um pedido debita o período mais antigo com saldo e, se passar dele, CONTINUA no
 *    período seguinte (já adquirido), sem intervalo: ex.: 10 dias que sobraram de um
 *    período vencido + 30 do seguinte num pedido só, de 40 dias. Cada pedaço conta como
 *    uma parte do período dele (`splitDraft`).
 *  - Abono pecuniário: vender até 1/3 (10 dias), numa única parte.
 *  - Início vedado nos 2 dias que antecedem o repouso semanal (sexta e sábado) e
 *    no próprio domingo: o pedido começa de segunda a quinta.
 */

export const VACATION_RULES = {
  entitlementDays: 30,
  maxParts: 3,
  mainPartMinDays: 14,
  partMinDays: 5,
  maxAbonoDays: 10,
  /** "A vencer": o último dia possível para começar o saldo está a até 60 dias. */
  expiringWindowDays: 60,
  /** Antecedência mínima de um pedido: decisão da empresa (dez/2026), 10 dias antes do 1º dia de gozo. */
  minAdvanceDays: 10,
  /** Teto de um pedido que atravessa períodos (saldo de vários períodos juntos). */
  maxRequestDays: 120,
} as const;

export type VacationEntryStatus = "pending" | "approved" | "rejected" | "cancelled";

export type VacationEntry = {
  id: string;
  acquisitionStart: string;
  startDate: string;
  endDate: string;
  days: number;
  abonoDays: number;
  status: VacationEntryStatus;
};

export type PeriodStatus = "accruing" | "available" | "expiring" | "expired" | "scheduled" | "completed";

export type AcquisitionPeriod = {
  /** Início do período aquisitivo (identifica o período). */
  start: string;
  /** Último dia do período aquisitivo. */
  end: string;
  /** Data em que as férias são adquiridas (dia seguinte ao fim). */
  acquiredOn: string;
  /** Último dia do período concessivo: as férias precisam terminar até aqui. */
  concessionEnd: string;
  entitledDays: number;
  /** Aprovados já iniciados (gozados ou em gozo). */
  takenDays: number;
  /** Aprovados que ainda vão começar. */
  scheduledDays: number;
  /** Abono pecuniário aprovado. */
  abonoDays: number;
  /** Em análise (dias + abono). */
  pendingDays: number;
  /** Direito menos o aprovado (gozado, agendado e abono). */
  remainingDays: number;
  /** O que ainda dá para pedir: saldo menos o que está em análise. */
  availableDays: number;
  /** Último dia para começar e ainda tirar todo o saldo dentro do prazo. */
  latestStart: string | null;
  /** Dias até o fim do período concessivo (negativo = vencido). */
  daysToDeadline: number;
  /** Partes pendentes ou aprovadas (um pedido que atravessa períodos conta em cada um). */
  parts: number;
  /** Dias de cada parte pendente ou aprovada neste período (o pedaço que cabe nele). */
  partDays: number[];
  /** Partes com abono neste período (o abono é numa única parte). */
  abonoParts: number;
  /** Partes cujo pedaço neste período termina depois do prazo (pagamento em dobro). */
  lateEntryIds: string[];
  status: PeriodStatus;
};

/* ------------------------------------------------------------------ datas */

const DAY = 86_400_000;
const parse = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const format = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  return format(parse(iso) + days * DAY);
}

/** Soma anos mantendo dia e mês; 29/02 vira 28/02 em ano não bissexto. */
export function addYears(iso: string, years: number): string {
  const y = Number(iso.slice(0, 4)) + years;
  const m = Number(iso.slice(5, 7)) - 1;
  const d = Number(iso.slice(8, 10));
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return format(Date.UTC(y, m, Math.min(d, last)));
}

/** Dias de `from` até `to` (positivo se `to` é depois). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to) - parse(from)) / DAY);
}

/** 0 = domingo … 6 = sábado. */
export function weekday(iso: string): number {
  return new Date(parse(iso)).getUTCDay();
}

export function endDateOf(startDate: string, days: number): string {
  return addDays(startDate, days - 1);
}

export function rangesOverlap(a: { startDate: string; endDate: string }, b: { startDate: string; endDate: string }): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** Hoje no Brasil (America/Sao_Paulo), em ISO. */
export function todayInBrazil(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
}

/* --------------------------------------------------------------- períodos */

/** Data a partir da qual a pessoa pode pedir férias: 12 meses de casa. */
export function eligibleFrom(hireDate: string): string {
  return addYears(hireDate, 1);
}

const isActive = (e: VacationEntry) => e.status === "pending" || e.status === "approved";

/** Pedaço de uma parte de férias que cai num período (início, dias e abono). */
type Slice = { entry: VacationEntry; startDate: string; days: number; abono: number };

/**
 * Distribui as partes pendentes e aprovadas entre os períodos: cada parte enche o período
 * que debita (abono primeiro) e o que passar segue, sem intervalo de datas, para o
 * período seguinte. O último período recebe o que sobrar (nunca se perde dia).
 */
function allocate(starts: string[], entries: VacationEntry[]): Map<string, Slice[]> {
  const capacity = new Map<string, number>(starts.map((start) => [start, VACATION_RULES.entitlementDays]));
  const result = new Map<string, Slice[]>(starts.map((start) => [start, []]));
  const active = entries.filter(isActive).sort((a, b) => a.acquisitionStart.localeCompare(b.acquisitionStart) || a.startDate.localeCompare(b.startDate));
  for (const entry of active) {
    let index = starts.indexOf(entry.acquisitionStart);
    if (index < 0) continue;
    let days = entry.days;
    let abono = entry.abonoDays;
    let cursor = entry.startDate;
    while (days + abono > 0) {
      const start = starts[index]!;
      const last = index === starts.length - 1;
      const room = capacity.get(start)!;
      const takeAbono = last ? abono : Math.min(abono, room);
      const takeDays = last ? days : Math.min(days, room - takeAbono);
      if (takeDays + takeAbono > 0) {
        result.get(start)!.push({ entry, startDate: cursor, days: takeDays, abono: takeAbono });
        capacity.set(start, room - takeDays - takeAbono);
      }
      days -= takeDays;
      abono -= takeAbono;
      cursor = addDays(cursor, takeDays);
      index += 1;
    }
  }
  return result;
}

function buildPeriod(hireDate: string, index: number, today: string, slices: Slice[]): AcquisitionPeriod {
  const start = addYears(hireDate, index);
  const acquiredOn = addYears(hireDate, index + 1);
  const concessionEnd = addDays(addYears(hireDate, index + 2), -1);
  const approved = slices.filter((x) => x.entry.status === "approved");
  const takenDays = approved.filter((x) => x.startDate <= today).reduce((sum, x) => sum + x.days, 0);
  const scheduledDays = approved.filter((x) => x.startDate > today).reduce((sum, x) => sum + x.days, 0);
  const abonoDays = approved.reduce((sum, x) => sum + x.abono, 0);
  const pendingDays = slices.filter((x) => x.entry.status === "pending").reduce((sum, x) => sum + x.days + x.abono, 0);
  const entitledDays = VACATION_RULES.entitlementDays;
  const remainingDays = Math.max(0, entitledDays - takenDays - scheduledDays - abonoDays);
  const availableDays = Math.max(0, remainingDays - pendingDays);
  const latestStart = remainingDays > 0 ? addDays(concessionEnd, -(remainingDays - 1)) : null;

  let status: PeriodStatus;
  if (today < acquiredOn) status = "accruing";
  else if (remainingDays === 0) status = approved.some((x) => x.entry.endDate >= today) ? "scheduled" : "completed";
  else if (today > concessionEnd) status = "expired";
  else if (latestStart && daysBetween(today, latestStart) <= VACATION_RULES.expiringWindowDays) status = "expiring";
  else status = "available";

  return {
    start,
    end: addDays(acquiredOn, -1),
    acquiredOn,
    concessionEnd,
    entitledDays,
    takenDays,
    scheduledDays,
    abonoDays,
    pendingDays,
    remainingDays,
    availableDays,
    latestStart,
    daysToDeadline: daysBetween(today, concessionEnd),
    parts: slices.length,
    partDays: slices.map((x) => x.days),
    abonoParts: slices.filter((x) => x.abono > 0).length,
    lateEntryIds: slices.filter((x) => x.days > 0 && endDateOf(x.startDate, x.days) > concessionEnd).map((x) => x.entry.id),
    status,
  };
}

/**
 * Períodos aquisitivos desde a admissão, do mais antigo ao mais recente (o último é
 * o que está em aquisição). Histórico completo: períodos antigos sem lançamento
 * aparecem como vencidos até a gestão lançar as férias já tiradas.
 */
export function acquisitionPeriods(hireDate: string, today: string, entries: VacationEntry[]): AcquisitionPeriod[] {
  const starts: string[] = [];
  for (let index = 0; addYears(hireDate, index) <= today; index++) starts.push(addYears(hireDate, index));
  const slices = allocate(starts, entries);
  return starts.map((start, index) => buildPeriod(hireDate, index, today, slices.get(start) ?? []));
}

/**
 * Períodos que um pedido novo pode debitar, em ordem: o mais antigo com saldo e os
 * seguintes já adquiridos com saldo (o pedido que passa do primeiro continua neles).
 */
export function requestPool(periods: AcquisitionPeriod[]): AcquisitionPeriod[] {
  const first = periodToDebit(periods);
  if (!first) return [];
  return periods.filter((p) => p.start >= first.start && p.status !== "accruing" && p.availableDays > 0);
}

/** Como um rascunho se divide entre os períodos (abono no primeiro), em datas contínuas. */
export function splitDraft(draft: VacationDraft, pool: AcquisitionPeriod[]): { period: AcquisitionPeriod; startDate: string; days: number; abono: number }[] {
  const out: { period: AcquisitionPeriod; startDate: string; days: number; abono: number }[] = [];
  let days = draft.days;
  let cursor = draft.startDate;
  for (const [index, period] of pool.entries()) {
    const abono = index === 0 ? draft.abonoDays : 0;
    const last = index === pool.length - 1;
    const take = last ? days : Math.max(0, Math.min(days, period.availableDays - abono));
    if (take > 0 || abono > 0) out.push({ period, startDate: cursor, days: take, abono });
    days -= take;
    cursor = addDays(cursor, take);
    if (days <= 0) break;
  }
  return out;
}

/** Período que um novo pedido debita: o mais antigo já adquirido com saldo (vencidos primeiro). */
export function periodToDebit(periods: AcquisitionPeriod[]): AcquisitionPeriod | null {
  return periods.find((p) => p.status !== "accruing" && p.availableDays > 0) ?? null;
}

const SEVERITY: PeriodStatus[] = ["expired", "expiring", "available", "scheduled", "completed", "accruing"];

/** Situação geral da pessoa: a mais urgente entre os períodos. */
export function overallStatus(periods: AcquisitionPeriod[]): PeriodStatus | null {
  for (const status of SEVERITY) if (periods.some((p) => p.status === status)) return status;
  return null;
}

/* -------------------------------------------------------------- validação */

export type VacationDraft = { startDate: string; days: number; abonoDays: number };

export type ValidationContext = {
  /** Período que o rascunho debita primeiro. */
  period: AcquisitionPeriod;
  /**
   * Pedido: períodos seguintes já adquiridos com saldo, para onde o pedido continua se
   * passar do primeiro (`requestPool` sem o primeiro). Lançamento: não usa.
   */
  following?: AcquisitionPeriod[];
  /** Todas as partes pendentes ou aprovadas da pessoa (para sobreposição). */
  personEntries: VacationEntry[];
  today: string;
  /**
   * `request`: pedido da própria pessoa — vale tudo (CLT e antecedência).
   * `record`: lançamento do G&G (histórico ou férias acertadas fora da plataforma)
   * — só datas, saldo e sobreposição, num período só.
   */
  mode: "request" | "record";
};

const WEEKDAY_NAMES = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Períodos que o rascunho pode debitar: o primeiro e, no pedido, os seguintes. */
const poolOf = (ctx: ValidationContext) => (ctx.mode === "request" ? [ctx.period, ...(ctx.following ?? [])] : [ctx.period]);

/** Primeiro problema do rascunho, em linguagem humana; `null` se estiver tudo certo. */
export function validateVacation(draft: VacationDraft, ctx: ValidationContext): string | null {
  const { period, today } = ctx;
  const R = VACATION_RULES;
  const strict = ctx.mode === "request";
  const pool = poolOf(ctx);
  const capacity = pool.reduce((sum, p) => sum + p.availableDays, 0);
  const maxDays = strict ? Math.min(R.maxRequestDays, Math.max(1, capacity)) : R.entitlementDays;
  if (!Number.isInteger(draft.days) || draft.days < 1 || draft.days > maxDays) {
    return draft.days > maxDays && capacity > 0 ? `O saldo disponível é de ${capacity} dias (incluindo o abono).` : `Escolha de 1 a ${maxDays} dias.`;
  }
  if (!Number.isInteger(draft.abonoDays) || draft.abonoDays < 0 || draft.abonoDays > R.maxAbonoDays) return `O abono vai de 0 a ${R.maxAbonoDays} dias.`;
  const endDate = endDateOf(draft.startDate, draft.days);

  if (strict && today < period.acquiredOn) return `Você poderá pedir férias a partir de ${br(period.acquiredOn)}, quando completar o período aquisitivo.`;
  if (draft.startDate < period.start) return "As férias não podem começar antes do período aquisitivo.";
  const total = draft.days + draft.abonoDays;
  if (total > capacity) {
    return capacity === 0 ? "Não há saldo disponível neste período." : `O saldo disponível é de ${capacity} dias (incluindo o abono).`;
  }
  if (draft.abonoDays > period.availableDays) return `O abono precisa caber no período de ${br(period.start)} a ${br(period.end)} (${period.availableDays} dias).`;
  const clash = ctx.personEntries.find((e) => rangesOverlap(e, { startDate: draft.startDate, endDate }));
  if (clash) return `Estas datas se sobrepõem a férias de ${br(clash.startDate)} a ${br(clash.endDate)}.`;

  if (!strict) return null;

  const minStart = addDays(today, R.minAdvanceDays);
  if (draft.startDate < minStart) return `Peça com pelo menos ${R.minAdvanceDays} dias de antecedência: o início mais cedo é ${br(minStart)}.`;
  const day = weekday(draft.startDate);
  if (day === 0 || day === 5 || day === 6) return `As férias não podem começar em ${WEEKDAY_NAMES[day]}: escolha de segunda a quinta-feira.`;

  // Regras de partes, em cada período que o pedido toca.
  const slices = splitDraft(draft, pool);
  const many = slices.length > 1;
  for (const slice of slices) {
    const p = slice.period;
    const where = many ? ` no período de ${br(p.start)} a ${br(p.end)}` : "";
    const parts = [...p.partDays, slice.days];
    if (parts.length > R.maxParts) return `As férias de um período podem ser divididas em no máximo ${R.maxParts} partes${where}.`;
    if (slice.days < R.partMinDays) return many ? `Ficariam só ${slice.days} dias${where}: cada parte precisa ter pelo menos ${R.partMinDays}. Ajuste a quantidade.` : `Cada parte precisa ter pelo menos ${R.partMinDays} dias.`;
    if (slice.abono > 0 && p.abonoParts > 0) return "O abono pecuniário já foi pedido neste período.";
    const left = p.availableDays - slice.days - slice.abono;
    const hasMain = parts.some((d) => d >= R.mainPartMinDays);
    if (left > 0 && parts.length === R.maxParts) return `Esta é a última parte possível${where}: use os ${p.availableDays - slice.abono} dias restantes.`;
    if (left > 0 && left < R.partMinDays) return `Sobrariam ${left} dias${where}, menos que o mínimo de ${R.partMinDays} por parte. Ajuste a quantidade.`;
    if (!hasMain && left < R.mainPartMinDays) return `Uma das partes precisa ter pelo menos ${R.mainPartMinDays} dias${where}.`;
  }
  return null;
}

/** Avisos (não bloqueiam): algum pedaço do pedido termina depois do prazo do período dele. */
export function exceedsDeadline(draft: VacationDraft, period: AcquisitionPeriod, following: AcquisitionPeriod[] = []): boolean {
  return splitDraft(draft, [period, ...following]).some((x) => x.days > 0 && endDateOf(x.startDate, x.days) > x.period.concessionEnd);
}

/* ------------------------------------------------------------- aprovação */

/**
 * Nível da liderança para a aprovação de férias, lido do NOME do cargo (a empresa não
 * mantém um campo de nível confiável: "Liderança" cobre de coordenação a C-level).
 *  - `executive` (Head, Diretor(a), C-level, presidência): férias aprovadas na hora;
 *    como gestão, a aprovação dela encerra o pedido.
 *  - `management` (Gerente): pede aprovação à própria gestão; como gestão, encerra o pedido.
 *  - `team` (todo o resto, inclusive coordenação, supervisão e tech lead): pede aprovação;
 *    como gestão, aprova a etapa dela e o pedido sobe para a gestão de cima.
 */
export type VacationTier = "executive" | "management" | "team";

const EXECUTIVE = /\b(head|diretor|diretora|director|chief|ceo|cfo|cpo|cto|coo|cmo|cio|cro|presidente|vice-presidente|vp)\b/;
const MANAGEMENT = /\b(gerente)\b/;

export function vacationTier(position: string | null | undefined): VacationTier {
  const name = (position ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (EXECUTIVE.test(name)) return "executive";
  if (MANAGEMENT.test(name)) return "management";
  return "team";
}

/**
 * Quem aprova, em ordem, as férias de alguém: sobe pela gestão direta (`ancestors`, da
 * gestão direta para cima) até a primeira pessoa de Gerência ou acima, inclusive. Sem
 * ninguém desse nível na cadeia, vai até o topo. Lista vazia: sem gestão cadastrada, o
 * time de Gente & Gestão decide.
 */
export function approvalChain<T extends { position: string | null }>(ancestors: T[]): T[] {
  const chain: T[] = [];
  for (const person of ancestors) {
    chain.push(person);
    if (vacationTier(person.position) !== "team") break;
  }
  return chain;
}

/**
 * Andamento de um pedido em análise: a próxima etapa é a primeira pessoa da cadeia
 * (calculada pela hierarquia ATUAL) que ainda não aprovou. `final`: aprovar essa etapa
 * encerra o pedido. Sem próxima pessoa (sem gestão, ou a cadeia mudou e todas já
 * aprovaram), o G&G decide e a decisão encerra o pedido.
 */
export function approvalProgress<T extends { id: string }>(chain: T[], approvedOwnerIds: (string | null)[]) {
  const done = new Set(approvedOwnerIds.filter((id): id is string => id !== null));
  const remaining = chain.filter((person) => !done.has(person.id));
  const next = remaining[0] ?? null;
  return { next, afterNext: remaining[1] ?? null, final: remaining.length <= 1 };
}
