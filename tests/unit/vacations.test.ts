import { describe, expect, it } from "vitest";
import { acquisitionPeriods, addYears, approvalChain, approvalProgress, eligibleFrom, exceedsDeadline, overallStatus, periodToDebit, requestPool, splitDraft, vacationTier, validateVacation, weekday, type VacationEntry } from "@/lib/vacations";

const entry = (over: Partial<VacationEntry> & Pick<VacationEntry, "acquisitionStart" | "startDate" | "days">): VacationEntry => {
  const end = new Date(Date.parse(`${over.startDate}T00:00:00Z`) + (over.days - 1) * 86_400_000).toISOString().slice(0, 10);
  return { id: crypto.randomUUID(), endDate: end, abonoDays: 0, status: "approved", ...over };
};

describe("férias — datas e períodos", () => {
  it("soma anos preservando o dia (29/02 vira 28/02)", () => {
    expect(addYears("2024-02-29", 1)).toBe("2025-02-28");
    expect(addYears("2022-06-20", 2)).toBe("2024-06-20");
    expect(eligibleFrom("2025-11-11")).toBe("2026-11-11");
  });

  it("monta os períodos aquisitivo e concessivo a partir da admissão", () => {
    const [first, second] = acquisitionPeriods("2024-06-20", "2025-08-01", []);
    expect(first).toMatchObject({ start: "2024-06-20", end: "2025-06-19", acquiredOn: "2025-06-20", concessionEnd: "2026-06-19", remainingDays: 30, status: "available" });
    expect(second).toMatchObject({ start: "2025-06-20", status: "accruing" });
  });

  it("menos de 12 meses de casa: só o período em aquisição, sem nada a debitar", () => {
    const periods = acquisitionPeriods("2026-03-02", "2026-12-22", []);
    expect(periods.map((p) => p.status)).toEqual(["accruing"]);
    expect(periodToDebit(periods)).toBeNull();
  });

  it("classifica vencidas, a vencer, agendadas e concluídas", () => {
    const today = "2026-12-22";
    // Admissão 2023-03-01: P1 e P2 com concessivo encerrado e sem gozo (vencidos); P3 vence em 28/02/2027 e o último
    // início possível (30/01/2027) está a menos de 60 dias (a vencer); P4 em aquisição.
    const periods = acquisitionPeriods("2023-03-01", today, []);
    expect(periods.map((p) => [p.start, p.status])).toEqual([
      ["2023-03-01", "expired"],
      ["2024-03-01", "expired"],
      ["2025-03-01", "expiring"],
      ["2026-03-01", "accruing"],
    ]);
    expect(overallStatus(periods)).toBe("expired");
    expect(periodToDebit(periods)!.start).toBe("2023-03-01");

    const done = acquisitionPeriods("2024-03-01", today, [entry({ acquisitionStart: "2024-03-01", startDate: "2025-04-07", days: 30 })]);
    expect(done[0]).toMatchObject({ status: "completed", takenDays: 30, remainingDays: 0 });

    const scheduled = acquisitionPeriods("2024-03-01", today, [entry({ acquisitionStart: "2024-03-01", startDate: "2027-01-04", days: 30 })]);
    expect(scheduled[0]).toMatchObject({ status: "scheduled", scheduledDays: 30 });

    const expiring = acquisitionPeriods("2025-02-01", today, []);
    expect(expiring[0]).toMatchObject({ concessionEnd: "2027-01-31", latestStart: "2027-01-02", status: "expiring" });
  });

  it("histórico completo: todos os períodos desde a admissão, antigos sem lançamento ficam vencidos", () => {
    const periods = acquisitionPeriods("2015-03-02", "2026-12-22", []);
    expect(periods.map((p) => p.start.slice(0, 4))).toEqual(["2015", "2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"]);
    expect(periods.slice(0, 10).every((p) => p.status === "expired")).toBe(true);
    const withHistory = acquisitionPeriods("2015-03-02", "2026-12-22", [entry({ acquisitionStart: "2015-03-02", startDate: "2016-05-02", days: 30 })]);
    expect(withHistory[0]).toMatchObject({ status: "completed", remainingDays: 0 });
  });

  it("saldo considera o que está em análise e o abono", () => {
    const [period] = acquisitionPeriods("2024-03-01", "2025-06-01", [entry({ acquisitionStart: "2024-03-01", startDate: "2025-07-07", days: 15, abonoDays: 10, status: "pending" })]);
    expect(period).toMatchObject({ remainingDays: 30, pendingDays: 25, availableDays: 5 });
  });
});

describe("férias — validação do pedido", () => {
  const today = "2026-01-05";
  const [period] = acquisitionPeriods("2024-06-03", today, []);
  const ctx = { period: period!, periodEntries: [], personEntries: [], today, mode: "request" as const };
  const monday = "2026-03-02";

  it("aceita 30 dias corridos começando numa segunda com antecedência", () => {
    expect(weekday(monday)).toBe(1);
    expect(validateVacation({ startDate: monday, days: 30, abonoDays: 0 }, ctx)).toBeNull();
    expect(validateVacation({ startDate: monday, days: 20, abonoDays: 10 }, ctx)).toBeNull();
  });

  it("exige 10 dias de antecedência e início de segunda a quinta", () => {
    expect(validateVacation({ startDate: "2026-01-12", days: 30, abonoDays: 0 }, ctx)).toMatch(/pelo menos 10 dias de antecedência/);
    expect(validateVacation({ startDate: "2026-01-15", days: 30, abonoDays: 0 }, ctx)).toBeNull();
    expect(validateVacation({ startDate: "2026-03-06", days: 30, abonoDays: 0 }, ctx)).toMatch(/sexta-feira/);
    expect(validateVacation({ startDate: "2026-03-08", days: 30, abonoDays: 0 }, ctx)).toMatch(/domingo/);
  });

  it("fracionamento: no máximo 3 partes, uma com 14+ dias e as demais com 5+", () => {
    expect(validateVacation({ startDate: monday, days: 4, abonoDays: 0 }, ctx)).toMatch(/pelo menos 5 dias/);
    expect(validateVacation({ startDate: monday, days: 10, abonoDays: 0 }, ctx)).toBeNull(); // sobram 20: ainda cabe a parte de 14+
    expect(validateVacation({ startDate: monday, days: 27, abonoDays: 0 }, ctx)).toMatch(/Sobrariam 3 dias/);

    const two = [entry({ acquisitionStart: period!.start, startDate: "2025-08-04", days: 8 }), entry({ acquisitionStart: period!.start, startDate: "2025-09-01", days: 8 })];
    const [withTwo] = acquisitionPeriods("2024-06-03", today, two);
    const ctxTwo = { ...ctx, period: withTwo!, periodEntries: two, personEntries: two };
    expect(validateVacation({ startDate: monday, days: 10, abonoDays: 0 }, ctxTwo)).toMatch(/última parte/);
    expect(validateVacation({ startDate: monday, days: 14, abonoDays: 0 }, ctxTwo)).toBeNull();
  });

  it("não deixa passar do saldo nem sobrepor outras férias", () => {
    expect(validateVacation({ startDate: monday, days: 30, abonoDays: 5 }, ctx)).toMatch(/saldo disponível/);
    const other = [entry({ acquisitionStart: "2025-06-03", startDate: "2026-03-10", days: 5, status: "pending" })];
    expect(validateVacation({ startDate: monday, days: 15, abonoDays: 0 }, { ...ctx, personEntries: other })).toMatch(/sobrepõem/);
  });

  it("pedido antes de completar 12 meses é recusado; lançamento do G&G segue regras mínimas", () => {
    const [accruing] = acquisitionPeriods("2025-06-03", today, []);
    expect(validateVacation({ startDate: monday, days: 30, abonoDays: 0 }, { ...ctx, period: accruing! })).toMatch(/a partir de 03\/06\/2026/);
    // Histórico: sexta-feira, parte de 2 dias e sem antecedência são aceitos.
    expect(validateVacation({ startDate: "2025-10-03", days: 2, abonoDays: 0 }, { ...ctx, mode: "record" })).toBeNull();
  });
});

describe("aprovação de férias", () => {
  it("lê o nível da liderança pelo nome do cargo", () => {
    for (const p of ["Head de Produto", "Head", "Diretor(a)", "Diretora Comercial", "Chief Product Officer - CPO", "CEO", "Presidente"]) expect(vacationTier(p), p).toBe("executive");
    for (const p of ["Gerente", "Gerente de Engenharia"]) expect(vacationTier(p), p).toBe("management");
    for (const p of ["Coordenadora de Design", "Coordenador(a)", "Tech Lead", "Supervisora de Suporte", "Líder Financeiro", "Analista de Dados", "Product Manager", "Diretoria Ops", null]) {
      expect(vacationTier(p), String(p)).toBe("team");
    }
  });

  it("sobe pela gestão até a primeira pessoa de Gerência ou acima", () => {
    const coord = { id: "c", position: "Coordenadora Comercial" };
    const lead = { id: "t", position: "Tech Lead" };
    const manager = { id: "g", position: "Gerente de Engenharia" };
    const head = { id: "h", position: "Head de Produto" };
    const ceo = { id: "x", position: "CEO" };
    expect(approvalChain([coord, ceo]).map((p) => p.id)).toEqual(["c", "x"]);
    expect(approvalChain([manager, ceo]).map((p) => p.id)).toEqual(["g"]);
    expect(approvalChain([head, ceo]).map((p) => p.id)).toEqual(["h"]);
    expect(approvalChain([lead, lead, manager, ceo]).map((p) => p.id)).toEqual(["t", "t", "g"]);
    // Sem Gerência na cadeia: até o topo.
    expect(approvalChain([lead, coord]).map((p) => p.id)).toEqual(["t", "c"]);
    expect(approvalChain([])).toEqual([]);
  });

  it("andamento: próxima etapa, quem vem depois e se a aprovação encerra o pedido", () => {
    const chain = [{ id: "c" }, { id: "x" }];
    expect(approvalProgress(chain, [])).toEqual({ next: { id: "c" }, afterNext: { id: "x" }, final: false });
    expect(approvalProgress(chain, ["c"])).toEqual({ next: { id: "x" }, afterNext: null, final: true });
    // G&G cobrindo sem gestão cadastrada: etapa sem dono, encerra.
    expect(approvalProgress([], [])).toEqual({ next: null, afterNext: null, final: true });
    // A hierarquia mudou: a nova coordenação aprova de novo.
    expect(approvalProgress([{ id: "c2" }, { id: "x" }], ["c"]).next).toEqual({ id: "c2" });
  });
});

describe("pedido que atravessa períodos", () => {
  // Admissão 02/06/2022, hoje 23/12/2026: 2022 e 2023 gozados, 2024 com 10 dias (vencido), 2025 com 30.
  const today = "2026-12-23";
  const history: VacationEntry[] = [
    entry({ id: "a", acquisitionStart: "2022-06-02", startDate: "2023-07-03", days: 30, status: "approved" }),
    entry({ id: "b", acquisitionStart: "2023-06-02", startDate: "2024-07-01", days: 30, status: "approved" }),
    entry({ id: "c", acquisitionStart: "2024-06-02", startDate: "2025-07-07", days: 20, status: "approved" }),
  ];
  const periods = acquisitionPeriods("2022-06-02", today, history);
  const pool = requestPool(periods);
  const ctx = { period: pool[0]!, following: pool.slice(1), personEntries: history, today, mode: "request" as const };

  it("o saldo do pedido soma o período mais antigo e os seguintes já adquiridos", () => {
    expect(pool.map((p) => [p.start, p.status, p.availableDays])).toEqual([
      ["2024-06-02", "expired", 10],
      ["2025-06-02", "available", 30],
    ]);
  });

  it("aceita os 40 dias num pedido só e divide 10 + 30 entre os períodos", () => {
    const draft = { startDate: "2027-02-01", days: 40, abonoDays: 0 };
    expect(validateVacation(draft, ctx)).toBeNull();
    expect(splitDraft(draft, pool).map((x) => [x.period.start, x.startDate, x.days])).toEqual([
      ["2024-06-02", "2027-02-01", 10],
      ["2025-06-02", "2027-02-11", 30],
    ]);
    // Os 10 dias do período vencido caem depois do prazo dele (pagos em dobro).
    expect(exceedsDeadline(draft, pool[0]!, pool.slice(1))).toBe(true);
  });

  it("depois do pedido, cada período conta o pedaço dele", () => {
    const after = acquisitionPeriods("2022-06-02", today, [...history, entry({ id: "x", acquisitionStart: "2024-06-02", startDate: "2027-02-01", days: 40, status: "pending" })]);
    const [p2024, p2025] = [after.find((p) => p.start === "2024-06-02")!, after.find((p) => p.start === "2025-06-02")!];
    expect([p2024.pendingDays, p2024.availableDays, p2024.partDays]).toEqual([10, 0, [20, 10]]);
    expect([p2025.pendingDays, p2025.availableDays, p2025.partDays]).toEqual([30, 0, [30]]);
    expect(p2024.lateEntryIds).toEqual(["x"]);
    expect(p2025.lateEntryIds).toEqual([]);
  });

  it("barra mais que o saldo e um pedaço menor que 5 dias no período seguinte", () => {
    expect(validateVacation({ startDate: "2027-02-01", days: 45, abonoDays: 0 }, ctx)).toMatch(/saldo disponível é de 40 dias/);
    expect(validateVacation({ startDate: "2027-02-01", days: 13, abonoDays: 0 }, ctx)).toMatch(/Ficariam só 3 dias no período de 02\/06\/2025/);
    // Só os 10 do período mais antigo: continua valendo.
    expect(validateVacation({ startDate: "2027-02-01", days: 10, abonoDays: 0 }, ctx)).toBeNull();
  });
});
