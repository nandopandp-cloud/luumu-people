import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as cancelRoute from "@/app/api/v1/vacations/[requestId]/cancel/route";
import * as decisionRoute from "@/app/api/v1/vacations/[requestId]/decision/route";
import * as personRoute from "@/app/api/v1/vacations/people/[userId]/route";
import * as recordsRoute from "@/app/api/v1/vacations/records/route";
import * as vacationsRoute from "@/app/api/v1/vacations/route";
import * as peersRoute from "@/app/api/v1/vacations/peers/route";
import * as teamRoute from "@/app/api/v1/vacations/team/route";
import { addDays, todayInBrazil, weekday } from "@/lib/vacations";
import { resolveActor } from "@/server/auth/session";
import { listNotifications, markNotifications, setNotificationPreferences } from "@/server/modules/notifications/service";
import { getTeamCalendar, getVacationOverview, listTeamVacations } from "@/server/modules/vacations/service";
import { headersWith, signIn } from "../support/auth";
import { expectDbError, testDatabase, userOf } from "../support/db";
import { call } from "../support/http";

const cookies = new Map<string, string>();
async function cookie(key: string, slug = "aurora") {
  if (!cookies.has(key)) cookies.set(key, (await signIn(slug, key)).cookie);
  return cookies.get(key)!;
}
async function actorOf(key: string, slug = "aurora") {
  return (await resolveActor(headersWith(await cookie(key, slug))))!;
}
const idOf = async (key: string) => (await userOf("aurora", key)).id;

/** Segunda-feira na data ou depois dela. */
const monday = (iso: string) => addDays(iso, (8 - weekday(iso)) % 7);

describe("controle de férias", () => {
  const today = todayInBrazil();
  let fernandoRequest: string;

  beforeAll(async () => {
    await testDatabase();
  });

  it("colaborador vê os próprios períodos, saldo, prazos e histórico", async () => {
    const overview = await getVacationOverview(await actorOf("fernando"));
    expect(overview).toMatchObject({ isSelf: true, applicable: true, eligible: true, canRequest: true, canRecord: false });
    expect(overview.manager?.name).toBe("Carla Mendes");
    expect(overview.periods.at(-1)!.status).toBe("accruing");
    // Período atual: metade aprovada pela gestão; a outra metade livre para pedir.
    expect(overview.debitPeriod).toMatchObject({ remainingDays: 15, availableDays: 15 });
    expect(overview.availableDays).toBe(15);
    expect(overview.requests.some((r) => r.status === "approved" && r.source === "request" && r.decidedByName === "Carla Mendes")).toBe(true);
  });

  it("pedido segue as regras da CLT e nasce em análise para a gestão direta, com auditoria", async () => {
    const start = monday(addDays(today, 90));
    const friday = addDays(start, 4);
    const bad = await call(vacationsRoute.POST, { path: "/api/v1/vacations", method: "POST", cookie: await cookie("fernando"), body: { startDate: friday, days: 15 } });
    expect(bad.status).toBe(400);
    expect(bad.json.detail).toMatch(/sexta-feira/);
    const tooMany = await call(vacationsRoute.POST, { path: "/api/v1/vacations", method: "POST", cookie: await cookie("fernando"), body: { startDate: start, days: 20 } });
    expect(tooMany.json.detail).toMatch(/saldo disponível é de 15 dias/);
    // O cliente não escolhe quem decide nem a situação.
    const sneaky = await call(vacationsRoute.POST, { path: "/api/v1/vacations", method: "POST", cookie: await cookie("fernando"), body: { startDate: start, days: 15, status: "approved" } });
    expect(sneaky.status).toBe(400);

    const ok = await call(vacationsRoute.POST, { path: "/api/v1/vacations", method: "POST", cookie: await cookie("fernando"), body: { startDate: start, days: 15, note: "Viagem" } });
    expect(ok.status).toBe(201);
    fernandoRequest = ok.json.id;
    const overview = await getVacationOverview(await actorOf("fernando"));
    expect(overview.requests.find((r) => r.id === fernandoRequest)).toMatchObject({ status: "pending", canCancel: true, canDecide: false });
    expect(overview.canRequest).toBe(false); // saldo todo comprometido

    const { db } = await testDatabase();
    const audit = await db.execute(sql`select action from audit_logs where resource_id = ${fernandoRequest}`);
    expect((audit as unknown as { rows: { action: string }[] }).rows.map((r) => r.action)).toEqual(["vacation.requested"]);
  });

  it("só a gestão direta (ou o G&G) aprova; a gestão indireta acompanha sem decidir", async () => {
    const carla = await listTeamVacations(await actorOf("carla"));
    expect(carla.pending.find((p) => p.id === fernandoRequest)).toMatchObject({ canDecide: true, name: "Fernando Santos" });
    expect(carla.tenantWide).toBe(false);
    expect(carla.members.map((m) => m.name)).not.toContain("Renata Gomes");

    const ricardo = await listTeamVacations(await actorOf("ricardo"));
    expect(ricardo.pending.find((p) => p.id === fernandoRequest)).toMatchObject({ canDecide: false });
    const denied = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("ricardo"), params: { requestId: fernandoRequest }, body: { decision: "approve" } });
    expect(denied.status).toBe(403);

    // Colaborador sem papel de gestão nem chega à rota.
    const self = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("fernando"), params: { requestId: fernandoRequest }, body: { decision: "approve" } });
    expect(self.status).toBe(403);

    const approved = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("carla"), params: { requestId: fernandoRequest }, body: { decision: "approve", note: "Boas férias!" } });
    expect(approved.status).toBe(200);
    expect(approved.json.status).toBe("approved");
    const again = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("carla"), params: { requestId: fernandoRequest }, body: { decision: "reject" } });
    expect(again.status).toBe(409);

    const overview = await getVacationOverview(await actorOf("fernando"));
    expect(overview.requests.find((r) => r.id === fernandoRequest)).toMatchObject({ status: "approved", decisionNote: "Boas férias!", decidedByName: "Carla Mendes", canCancel: false });
  });

  it("recusa, cancelamento pela pessoa e pedidos encerrados não mudam mais", async () => {
    const team = await listTeamVacations(await actorOf("carla"));
    const camila = team.pending.find((p) => p.name === "Camila Oliveira")!;
    const gabriel = team.pending.find((p) => p.name === "Gabriel Rocha")!;
    const rejected = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("carla"), params: { requestId: camila.id }, body: { decision: "reject", note: "Período de lançamento." } });
    expect(rejected.json.status).toBe("rejected");

    const cancelOther = await call(cancelRoute.POST, { path: "/x", method: "POST", cookie: await cookie("camila"), params: { requestId: gabriel.id }, body: {} });
    expect(cancelOther.status).toBe(404);
    const cancelled = await call(cancelRoute.POST, { path: "/x", method: "POST", cookie: await cookie("gabriel"), params: { requestId: gabriel.id }, body: {} });
    expect(cancelled.json.status).toBe("cancelled");
    const twice = await call(cancelRoute.POST, { path: "/x", method: "POST", cookie: await cookie("gabriel"), params: { requestId: gabriel.id }, body: {} });
    expect(twice.status).toBe(409);
  });

  it("visão da gestão: vencidas, a vencer, KPIs e fora do escopo responde 404", async () => {
    const carla = await listTeamVacations(await actorOf("carla"));
    const helena = carla.members.find((m) => m.name === "Helena Duarte")!;
    expect(helena).toMatchObject({ status: "expired", position: "Product Owner" });
    expect(helena.urgentPeriod!.daysToDeadline).toBeLessThan(0);
    expect(carla.kpis.expired).toBeGreaterThanOrEqual(1);
    // Seed: o Lucas está em férias agora.
    expect(carla.members.find((m) => m.name === "Lucas Ferreira")).toMatchObject({ onVacation: true });
    expect(carla.kpis.onVacation).toBeGreaterThanOrEqual(1);

    const outside = await call(personRoute.GET, { path: "/x", cookie: await cookie("carla"), params: { userId: await idOf("renata") } });
    expect(outside.status).toBe(404);
    const inside = await call(personRoute.GET, { path: "/x", cookie: await cookie("carla"), params: { userId: await idOf("helena") } });
    expect(inside.status).toBe(200);
    // A Carla é a gestão direta da Helena: lança o histórico dela.
    expect(inside.json.canRecord).toBe(true);
  });

  it("papéis: colaborador e Editor não veem a gestão de férias", async () => {
    expect((await call(teamRoute.GET, { path: "/x", cookie: await cookie("gabriel") })).status).toBe(403);
    // Editor é papel de conteúdo: sem vacation.* (só as próprias férias e as datas da área).
    expect((await call(teamRoute.GET, { path: "/x", cookie: await cookie("rafael") })).status).toBe(403);
    expect((await call(personRoute.GET, { path: "/x", cookie: await cookie("rafael"), params: { userId: await idOf("helena") } })).status).toBe(403);
    const record = await call(recordsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("rafael"), body: { userId: await idOf("helena"), startDate: "2025-01-06", days: 10 } });
    expect(record.status).toBe(403);
  });

  it("G&G lança histórico (nasce aprovado), mas nunca as próprias férias", async () => {
    const overview = await getVacationOverview(await actorOf("juliana"), await idOf("helena"));
    expect(overview.canRecord).toBe(true);
    const expired = overview.periods.find((p) => p.status === "expired")!;
    const record = await call(recordsRoute.POST, {
      path: "/x",
      method: "POST",
      cookie: await cookie("juliana"),
      body: { userId: await idOf("helena"), acquisitionStart: expired.start, startDate: addDays(expired.acquiredOn, 30), days: 30, note: "Histórico da planilha" },
    });
    expect(record.status).toBe(201);
    const after = await getVacationOverview(await actorOf("juliana"), await idOf("helena"));
    expect(after.periods.find((p) => p.start === expired.start)).toMatchObject({ remainingDays: 0, status: "completed" });

    const own = await call(recordsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("juliana"), body: { userId: await idOf("juliana"), startDate: "2025-01-06", days: 10 } });
    expect(own.status).toBe(403);
  });

  it("sem data de admissão: a gestão direta informa uma vez e lança o histórico; o G&G corrige", async () => {
    const { db } = await testDatabase();
    const gabriel = await idOf("gabriel");
    // Como na importação real: admissão em branco e nenhum lançamento ativo.
    await db.execute(sql`update vacation_requests set status = 'cancelled', cancelled_by = ${await idOf("juliana")}, cancelled_at = now() where user_id = ${gabriel} and status in ('pending', 'approved')`);
    await db.execute(sql`update employee_profiles set hire_date = null where user_id = ${gabriel}`);

    const own = await getVacationOverview(await actorOf("gabriel"));
    expect(own).toMatchObject({ missingHireDate: true, applicable: false, canRequest: false, canSetHireDate: false, periods: [] });
    const team = await listTeamVacations(await actorOf("carla"));
    expect(team.members.find((m) => m.id === gabriel)).toMatchObject({ hireDate: null, applicable: false });

    const setHire = (key: string, hireDate: string, userId = gabriel) =>
      cookie(key).then((c) => call(personRoute.PATCH, { path: "/x", method: "PATCH", cookie: c, params: { userId }, body: { hireDate } }));
    // A própria pessoa não chega à rota; a gestão indireta não informa; nada de data futura nem campos extras.
    expect((await setHire("gabriel", "2022-06-04")).status).toBe(403);
    expect((await setHire("ricardo", "2022-06-04")).status).toBe(403);
    expect((await setHire("carla", addDays(today, 1))).status).toBe(400);
    expect((await call(personRoute.PATCH, { path: "/x", method: "PATCH", cookie: await cookie("carla"), params: { userId: gabriel }, body: { hireDate: "2022-06-04", contractType: "pj" } })).status).toBe(400);
    // Fora do escopo: 404.
    expect((await setHire("carla", "2022-06-04", await idOf("renata"))).status).toBe(404);

    const before = await getVacationOverview(await actorOf("carla"), gabriel);
    expect(before).toMatchObject({ missingHireDate: true, canSetHireDate: true, canRecord: false });
    const saved = await setHire("carla", "2022-06-04");
    expect(saved.status).toBe(200);
    const [audit] = ((await db.execute(sql`select actor_user_id as actor, metadata from audit_logs where action = 'people.updated' and resource_id = ${gabriel} order by created_at desc limit 1`)) as unknown as { rows: { actor: string; metadata: unknown }[] }).rows;
    expect(audit).toEqual({ actor: await idOf("carla"), metadata: { fields: ["hireDate"], via: "vacations" } });
    // Depois de informada, só o G&G corrige.
    expect((await setHire("carla", "2022-06-05")).status).toBe(403);

    const filled = await getVacationOverview(await actorOf("carla"), gabriel);
    expect(filled).toMatchObject({ missingHireDate: false, applicable: true, canRecord: true, canSetHireDate: false });
    const first = filled.periods[0]!;
    expect(first.start).toBe("2022-06-04");

    // A gestão direta lança férias já tiradas; a indireta não.
    const body = { userId: gabriel, acquisitionStart: first.start, startDate: addDays(first.acquiredOn, 30), days: 20, note: "Tiradas antes da plataforma" };
    expect((await call(recordsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("ricardo"), body })).status).toBe(403);
    const record = await call(recordsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("carla"), body });
    expect(record.status).toBe(201);
    const after = await getVacationOverview(await actorOf("gabriel"));
    expect(after.requests.find((r) => r.id === record.json.id)).toMatchObject({ status: "approved", source: "record", decidedByName: "Carla Mendes" });
    expect(after.availableDays).toBe(filled.availableDays - 20);
    expect(after.periods.find((p) => p.start === first.start)).toMatchObject({ remainingDays: 10 });

    // Com férias lançadas, nem o G&G muda a admissão (os lançamentos apontam o período).
    expect((await setHire("juliana", "2022-06-05")).status).toBe(409);
  });

  it("gestão por hierarquia: a própria pessoa + toda a cadeia abaixo dela, em todas as áreas que lidera", async () => {
    // Carla (Head, área Produto) lidera Growth e Plataforma: vê as duas, e a si mesma.
    const carla = await listTeamVacations(await actorOf("carla"));
    const names = carla.members.map((m) => m.name);
    expect(names).toEqual(expect.arrayContaining(["Carla Mendes", "Fernando Santos", "Gabriel Rocha", "Lucas Ferreira", "Helena Duarte"]));
    expect(carla.members.find((m) => m.name === "Carla Mendes")).toMatchObject({ isSelf: true });
    // Nem a própria gestão (Ricardo) nem outra liderança do mesmo nível (Thiago).
    expect(names).not.toContain("Ricardo Almeida");
    expect(names).not.toContain("Thiago Nunes");
    // Ricardo, acima dela, vê a cadeia inteira (Carla e o time da Carla).
    const ricardo = (await listTeamVacations(await actorOf("ricardo"))).members.map((m) => m.name);
    expect(ricardo).toEqual(expect.arrayContaining(["Ricardo Almeida", "Carla Mendes", "Helena Duarte", "Thiago Nunes"]));
    // Histórico completo: sem "início do controle", todos os períodos desde a admissão.
    const helena = await getVacationOverview(await actorOf("carla"), await idOf("helena"));
    expect(helena.periods[0]!.start).toBe("2023-04-10");
  });

  it("Head, Diretoria e C-level não precisam de aprovação: o pedido nasce aprovado", async () => {
    const { db } = await testDatabase();
    const marina = await idOf("marina");
    // CEO, PJ e sem gestão direta.
    await db.execute(sql`update employee_profiles set contract_type = 'pj' where user_id = ${marina}`);
    const overview = await getVacationOverview(await actorOf("marina"));
    expect(overview).toMatchObject({ applicable: true, canRequest: true, manager: null, approvalPath: { auto: true, approvers: [] } });
    const res = await call(vacationsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("marina"), body: { startDate: monday(addDays(today, 45)), days: overview.debitPeriod!.availableDays } });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ status: "approved", awaiting: null });
    const after = await getVacationOverview(await actorOf("marina"));
    expect(after.requests.find((r) => r.id === res.json.id)).toMatchObject({ status: "approved", autoApproved: true, decidedByName: null, steps: [] });
    // Ninguém tem o que decidir: nem o G&G vê o pedido em análise.
    const gg = await listTeamVacations(await actorOf("juliana"), { scope: "empresa" });
    expect(gg.pending.find((p) => p.id === res.json.id)).toBeUndefined();
    const audit = await db.execute(sql`select action, metadata->>'autoApproved' as auto from audit_logs where resource_id = ${res.json.id}`);
    expect((audit as unknown as { rows: { action: string; auto: string }[] }).rows).toEqual([{ action: "vacation.requested", auto: "true" }]);

    for (const key of ["carla", "ricardo"]) expect((await getVacationOverview(await actorOf(key))).approvalPath, key).toMatchObject({ auto: true });
  });

  it("quem aprova: sobe pela gestão até a primeira pessoa de Gerência ou acima", async () => {
    const path = async (key: string) => (await getVacationOverview(await actorOf(key))).approvalPath;
    // Analista → coordenação → diretoria.
    expect(await path("leonardo")).toEqual({ auto: false, approvers: [{ name: "Daniela Prado", position: "Coordenador(a)" }, { name: "André Batista", position: "Diretor(a)" }] });
    // Coordenação → diretoria; gerência → diretoria: uma etapa.
    expect((await path("daniela"))!.approvers.map((a) => a.name)).toEqual(["André Batista"]);
    expect((await path("thiago"))!.approvers.map((a) => a.name)).toEqual(["Ricardo Almeida"]);
    // Analista com Gerente direto, ou com Head direta: uma etapa.
    expect((await path("bruno"))!.approvers.map((a) => a.name)).toEqual(["Thiago Nunes"]);
    expect((await path("fernando"))!.approvers.map((a) => a.name)).toEqual(["Carla Mendes"]);
    // Liderança que não é gerência (analista que lidera) aprova a etapa dela e o pedido sobe.
    expect((await path("felipe"))!.approvers.map((a) => a.name)).toEqual(["Renata Gomes", "Ricardo Almeida"]);
  });

  it("analista: a coordenação aprova primeiro e o pedido sobe para a gestão de cima, cada um na sua vez", async () => {
    const { db } = await testDatabase();
    const otavio = await getVacationOverview(await actorOf("otavio"));
    const res = await call(vacationsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("otavio"), body: { startDate: monday(addDays(today, 60)), days: otavio.debitPeriod!.availableDays } });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ status: "pending", awaiting: "Vanessa Correia" });
    const id = res.json.id as string;

    // A diretoria acompanha, mas ainda não é a vez dela.
    const fabioView = await listTeamVacations(await actorOf("fabio"));
    expect(fabioView.pending.find((p) => p.id === id)).toMatchObject({ canDecide: false, myStep: false, awaiting: { name: "Vanessa Correia" } });
    const early = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("fabio"), params: { requestId: id }, body: { decision: "approve" } });
    expect(early.status).toBe(403);
    expect(early.json.detail).toMatch(/Vanessa Correia/);

    const vanessaView = await listTeamVacations(await actorOf("vanessa"));
    expect(vanessaView.pending.find((p) => p.id === id)).toMatchObject({ canDecide: true, myStep: true, nextAfterApproval: "Fábio Monteiro" });
    expect(vanessaView.kpis.awaitingMe).toBeGreaterThanOrEqual(1);
    const first = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("vanessa"), params: { requestId: id }, body: { decision: "approve", note: "Ok pela coordenação" } });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ status: "pending", awaiting: "Fábio Monteiro" });
    // A etapa dela já passou.
    const twice = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("vanessa"), params: { requestId: id }, body: { decision: "approve" } });
    expect(twice.status).toBe(403);

    const mid = await getVacationOverview(await actorOf("otavio"));
    expect(mid.requests.find((r) => r.id === id)).toMatchObject({
      status: "pending",
      awaiting: { name: "Fábio Monteiro" },
      steps: [{ step: 1, ownerName: "Vanessa Correia", approvedByName: "Vanessa Correia", onBehalf: false, note: "Ok pela coordenação" }],
    });

    const final = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("fabio"), params: { requestId: id }, body: { decision: "approve", note: "Boas férias" } });
    expect(final.json).toMatchObject({ status: "approved", awaiting: null });
    const done = await getVacationOverview(await actorOf("otavio"));
    expect(done.requests.find((r) => r.id === id)).toMatchObject({ status: "approved", decidedByName: "Fábio Monteiro", decisionNote: "Boas férias", awaiting: null });
    expect(done.requests.find((r) => r.id === id)!.steps.map((st) => st.approvedByName)).toEqual(["Vanessa Correia", "Fábio Monteiro"]);
    const audit = await db.execute(sql`select action from audit_logs where resource_id = ${id} order by created_at`);
    expect((audit as unknown as { rows: { action: string }[] }).rows.map((r) => r.action)).toEqual(["vacation.requested", "vacation.step_approved", "vacation.approved"]);
  });

  it("G&G cobre a etapa de quem está ausente sem pular a de cima; recusa encerra em qualquer etapa", async () => {
    const henrique = await getVacationOverview(await actorOf("henrique"));
    const res = await call(vacationsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("henrique"), body: { startDate: monday(addDays(today, 75)), days: henrique.debitPeriod!.availableDays } });
    const id = res.json.id as string;
    // Juliana (G&G) aprova no lugar da Daniela: o pedido ainda vai para o André.
    const covered = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("juliana"), params: { requestId: id }, body: { decision: "approve" } });
    expect(covered.json).toMatchObject({ status: "pending", awaiting: "André Batista" });
    const view = await getVacationOverview(await actorOf("henrique"));
    expect(view.requests.find((r) => r.id === id)!.steps).toMatchObject([{ ownerName: "Daniela Prado", approvedByName: "Juliana Mendes", onBehalf: true }]);
    // A Daniela não decide mais esta etapa.
    expect((await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("daniela"), params: { requestId: id }, body: { decision: "approve" } })).status).toBe(403);
    const rejected = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("andre"), params: { requestId: id }, body: { decision: "reject", note: "Fechamento do trimestre" } });
    expect(rejected.json.status).toBe("rejected");
  });

  it("sino: quem aprova é avisado na sua vez; quem pediu e quem aprovou acompanham etapas e desfecho", async () => {
    const inbox = async (key: string) => (await listNotifications(await actorOf(key), { categories: ["vacations"], limit: 100 })).items;
    const simone = await getVacationOverview(await actorOf("simone"));
    const res = await call(vacationsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("simone"), body: { startDate: monday(addDays(today, 90)), days: simone.debitPeriod!.availableDays } });
    const id = res.json.id as string;

    const vanessa = await inbox("vanessa");
    expect(vanessa.find((n) => n.key === `vacreq:${id}`)).toMatchObject({ title: "Férias aguardando sua aprovação", lead: "Simone Batista", unread: true, href: "/gestao/ferias?aba=solicitacoes", primary: true });
    // Ainda não é a vez da diretoria.
    expect((await inbox("fabio")).some((n) => n.key === `vacreq:${id}`)).toBe(false);

    await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("vanessa"), params: { requestId: id }, body: { decision: "approve" } });
    expect((await inbox("vanessa")).some((n) => n.key === `vacreq:${id}`)).toBe(false);
    const fabio = (await inbox("fabio")).find((n) => n.key === `vacreq:${id}`);
    expect(fabio?.body).toMatch(/Vanessa já aprovou a etapa anterior/);
    const step = (await inbox("simone")).find((n) => n.key.startsWith("vacstep:"));
    expect(step).toMatchObject({ title: "Etapa das suas férias aprovada", lead: "Vanessa Correia" });
    expect(step!.body).toMatch(/Agora o pedido está com Fábio Monteiro/);

    await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("fabio"), params: { requestId: id }, body: { decision: "reject", note: "Fechamento contábil" } });
    expect((await inbox("fabio")).some((n) => n.key === `vacreq:${id}`)).toBe(false);
    const decision = (await inbox("simone")).find((n) => n.key === `vacdec:${id}`);
    expect(decision).toMatchObject({ title: "Pedido de férias recusado", lead: "Fábio Monteiro", unread: true });
    expect(decision!.body).toMatch(/Motivo: “Fechamento contábil”/);
    expect((await inbox("vanessa")).find((n) => n.key === `vacdone:${id}`)).toMatchObject({ title: "Férias recusadas na sua equipe", lead: "Fábio Monteiro" });

    // Lida e silenciada como as demais notificações.
    await markNotifications(await actorOf("simone"), [`vacdec:${id}`], true);
    expect((await inbox("simone")).find((n) => n.key === `vacdec:${id}`)!.unread).toBe(false);
    await setNotificationPreferences(await actorOf("simone"), ["vacations"]);
    expect((await listNotifications(await actorOf("simone"), { limit: 100 })).items.some((n) => n.category === "vacations")).toBe(false);
    await setNotificationPreferences(await actorOf("simone"), []);
  });

  it("um pedido atravessa períodos: o saldo do mais antigo e o do seguinte num pedido só", async () => {
    // Admissão um ano antes: um período vencido sem lançamento (30 dias) + o atual (30).
    const { db } = await testDatabase();
    await db.execute(sql`update employee_profiles set hire_date = hire_date - interval '1 year' where user_id = ${await idOf("gustavo")}`);
    const before = await getVacationOverview(await actorOf("gustavo"));
    expect(before.requestPool.map((p) => p.status)).toEqual(["expired", "expiring"]);
    const [first, second] = before.requestPool as [(typeof before.requestPool)[number], (typeof before.requestPool)[number]];
    const days = first.availableDays + second.availableDays;
    expect(days).toBe(60);
    const res = await call(vacationsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("gustavo"), body: { startDate: monday(addDays(today, 100)), days } });
    expect(res.status).toBe(201);
    const after = await getVacationOverview(await actorOf("gustavo"));
    expect(after.periods.find((p) => p.start === first.start)).toMatchObject({ availableDays: 0, pendingDays: first.availableDays });
    expect(after.periods.find((p) => p.start === second.start)).toMatchObject({ availableDays: 0, pendingDays: second.availableDays });
    // Os dias do período vencido caem depois do prazo dele.
    expect(after.requests.find((r) => r.id === res.json.id)).toMatchObject({ days, status: "pending", acquisitionStart: first.start, exceedsDeadline: true });
    // Mais que o saldo somado: barrado.
    const tooMany = await call(vacationsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("gustavo"), body: { startDate: monday(addDays(today, 200)), days: 5 } });
    expect(tooMany.status).toBe(400);
  });

  it("sem gestão cadastrada (e fora da liderança), o G&G decide", async () => {
    const { db } = await testDatabase();
    const marcos = await idOf("marcos");
    await db.execute(sql`update manager_relationships set valid_to = current_date - 1 where user_id = ${marcos} and valid_to is null`);
    const overview = await getVacationOverview(await actorOf("marcos"));
    expect(overview.approvalPath).toEqual({ auto: false, approvers: [] });
    const res = await call(vacationsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("marcos"), body: { startDate: monday(addDays(today, 50)), days: overview.debitPeriod!.availableDays } });
    expect(res.json).toMatchObject({ status: "pending", awaiting: null });
    const gg = await listTeamVacations(await actorOf("juliana"), { scope: "empresa" });
    expect(gg.pending.find((p) => p.id === res.json.id)).toMatchObject({ canDecide: true, awaiting: null });
    const ok = await call(decisionRoute.POST, { path: "/x", method: "POST", cookie: await cookie("juliana"), params: { requestId: res.json.id }, body: { decision: "approve" } });
    expect(ok.json.status).toBe("approved");
  });

  it("gestão: quem lidera abre em Meus times (todas as áreas que lidera); G&G/Admin alterna para a empresa", async () => {
    // Carla (Head, Produto) lidera Growth e Plataforma: três áreas, contando a dela.
    const carla = await listTeamVacations(await actorOf("carla"));
    expect(carla).toMatchObject({ scope: "times", canSwitchScope: false });
    expect(carla.areas.map((a) => a.name)).toEqual(["Growth", "Plataforma", "Produto"]);
    const growth = carla.areas.find((a) => a.name === "Growth")!;
    const filtered = await call(teamRoute.GET, { path: `/x?area=${growth.id}`, cookie: await cookie("carla") });
    expect(filtered.status).toBe(200);
    expect(filtered.json.members.map((m: { name: string }) => m.name).sort()).toEqual(["Camila Oliveira", "Fernando Santos", "Gabriel Rocha"]);
    // Gestor sem alcance da empresa não força o escopo "empresa".
    const forced = await call(teamRoute.GET, { path: "/x?escopo=empresa", cookie: await cookie("carla") });
    expect(forced.json.scope).toBe("times");
    expect((await call(teamRoute.GET, { path: "/x?area=nao-e-uuid", cookie: await cookie("carla") })).status).toBe(400);

    // Patrícia (G&G) lidera a equipe de Gente & Gestão: abre nos times dela e alterna para a empresa.
    const patricia = await listTeamVacations(await actorOf("patricia"));
    expect(patricia).toMatchObject({ scope: "times", canSwitchScope: true, tenantWide: true });
    expect(patricia.members.map((m) => m.name)).not.toContain("Carla Mendes");
    const company = await listTeamVacations(await actorOf("patricia"), { scope: "empresa" });
    expect(company.members.map((m) => m.name)).toContain("Carla Mendes");
    // Juliana (G&G) não lidera ninguém: abre na empresa toda.
    expect(await listTeamVacations(await actorOf("juliana"))).toMatchObject({ scope: "empresa", canSwitchScope: false });
  });

  it("colegas da mesma área: só as datas das férias aprovadas, sem saldo nem pedidos", async () => {
    const res = await call(peersRoute.GET, { path: "/x", cookie: await cookie("fernando") });
    expect(res.status).toBe(200);
    expect(res.json.orgUnit).toBe("Growth");
    expect(res.json.members.map((m: { name: string }) => m.name)).toEqual(["Camila Oliveira", "Gabriel Rocha"]);
    expect(Object.keys(res.json.members[0]).sort()).toEqual(["id", "image", "name", "position"]);
    const ids = new Set(res.json.members.map((m: { id: string }) => m.id));
    for (const e of res.json.entries) {
      expect(Object.keys(e).sort()).toEqual(["days", "endDate", "id", "startDate", "status", "userId"]);
      expect(e.status).toBe("approved");
      expect(ids.has(e.userId)).toBe(true);
    }
    // Pedidos em análise, recusados ou cancelados dos colegas nunca aparecem.
    const { db } = await testDatabase();
    const hidden = ((await db.execute(sql`select id from vacation_requests where user_id in (${await idOf("camila")}, ${await idOf("gabriel")}) and status <> 'approved'`)) as unknown as { rows: { id: string }[] }).rows;
    expect(hidden.length).toBeGreaterThan(0);
    expect(res.json.entries.some((e: { id: string }) => hidden.some((h) => h.id === e.id))).toBe(false);
    // A liderança lotada na área entra; outra área não.
    const lucas = await call(peersRoute.GET, { path: "/x", cookie: await cookie("lucas") });
    expect(lucas.json.members.map((m: { name: string }) => m.name)).toEqual(["Helena Duarte"]);
  });

  it("isolamento: outra empresa não enxerga as férias da Aurora", async () => {
    const sergio = await actorOf("sergio", "horizonte");
    await expect(getVacationOverview(sergio, await idOf("fernando"))).rejects.toMatchObject({ status: 404 });
    expect((await listTeamVacations(sergio)).members.every((m) => !m.name.includes("Fernando"))).toBe(true);
  });

  it("banco: decisão só em nome próprio, sem sobreposição, sem reabrir e sem apagar", async () => {
    const { db } = await testDatabase();
    const tenantId = (await userOf("aurora", "carla")).tenantId;
    const [carla, fernando, camila] = [await idOf("carla"), await idOf("fernando"), await idOf("camila")];
    const as = <T>(userId: string, fn: (tx: typeof db) => Promise<T>) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('role', 'luumu_app', true), set_config('app.tenant_id', ${tenantId}, true), set_config('app.user_id', ${userId}, true)`);
        return fn(tx as unknown as typeof db);
      });
    const [rejected] = (
      (await db.execute(sql`select id from vacation_requests where user_id = ${camila} and status = 'rejected' limit 1`)) as unknown as { rows: { id: string }[] }
    ).rows;
    await expectDbError(as(carla, (tx) => tx.execute(sql`update vacation_requests set status = 'approved' where id = ${rejected!.id}`)), /não mudam de situação/);
    await expectDbError(as(carla, (tx) => tx.execute(sql`delete from vacation_requests where id = ${rejected!.id}`)), /permission denied/);
    // Pedido em nome de outra pessoa (requested_by) é barrado pela RLS.
    await expectDbError(
      as(carla, (tx) => tx.execute(sql`insert into vacation_requests (tenant_id, user_id, acquisition_start, start_date, end_date, days, requested_by) values (${tenantId}, ${fernando}, '2024-03-12', '2031-01-06', '2031-01-10', 5, ${fernando})`)),
      /row-level security/,
    );
    const [approved] = (
      (await db.execute(sql`select start_date::text as "startDate", acquisition_start::text as "acq" from vacation_requests where user_id = ${fernando} and status = 'approved' order by start_date desc limit 1`)) as unknown as {
        rows: { startDate: string; acq: string }[];
      }
    ).rows;
    await expectDbError(
      as(fernando, (tx) =>
        tx.execute(sql`insert into vacation_requests (tenant_id, user_id, acquisition_start, start_date, end_date, days, requested_by) values (${tenantId}, ${fernando}, ${approved!.acq}, ${approved!.startDate}, ${approved!.startDate}::date + 4, 5, ${fernando})`),
      ),
      /sobrepõem/,
    );
    await expectDbError(
      as(fernando, (tx) =>
        tx.execute(sql`insert into vacation_requests (tenant_id, user_id, acquisition_start, start_date, end_date, days, status, source, requested_by, decided_by, decided_at) values (${tenantId}, ${fernando}, ${approved!.acq}, '2031-02-03', '2031-02-07', 5, 'approved', 'record', ${fernando}, ${fernando}, now())`),
      ),
      /not_self_decision/,
    );
    // Pedido nasce em análise; aprovado na hora só o próprio, e marcado como tal.
    await expectDbError(
      as(fernando, (tx) => tx.execute(sql`insert into vacation_requests (tenant_id, user_id, acquisition_start, start_date, end_date, days, status, requested_by, decided_at) values (${tenantId}, ${fernando}, ${approved!.acq}, '2031-03-03', '2031-03-07', 5, 'approved', ${fernando}, now())`)),
      /nasce em análise|vacation_requests_decided/,
    );
    // Etapas: só em nome próprio, nunca nas próprias férias, em ordem e com a etapa final antes de aprovar.
    const [pendingReq] = (
      (await db.execute(sql`select id, user_id as "userId" from vacation_requests where status = 'pending' and user_id = ${camila} limit 1`)) as unknown as { rows: { id: string; userId: string }[] }
    ).rows;
    const pendingId = pendingReq?.id ?? (
      (await db.execute(sql`insert into vacation_requests (tenant_id, user_id, acquisition_start, start_date, end_date, days, requested_by) select ${tenantId}, ${camila}, acquisition_start, '2032-03-01', '2032-03-05', 5, ${camila} from vacation_requests where user_id = ${camila} limit 1 returning id`)) as unknown as { rows: { id: string }[] }
    ).rows[0]!.id;
    await expectDbError(as(carla, (tx) => tx.execute(sql`insert into vacation_approvals (tenant_id, request_id, step, step_owner_id, approved_by) values (${tenantId}, ${pendingId}, 1, ${carla}, ${fernando})`)), /row-level security|nome próprio/);
    await expectDbError(as(camila, (tx) => tx.execute(sql`insert into vacation_approvals (tenant_id, request_id, step, step_owner_id, approved_by) values (${tenantId}, ${pendingId}, 1, ${carla}, ${camila})`)), /próprias férias/);
    await expectDbError(as(carla, (tx) => tx.execute(sql`insert into vacation_approvals (tenant_id, request_id, step, step_owner_id, approved_by) values (${tenantId}, ${pendingId}, 2, ${carla}, ${carla})`)), /fora de ordem/);
    await expectDbError(as(carla, (tx) => tx.execute(sql`update vacation_requests set status = 'approved', decided_by = ${carla}, decided_at = now() where id = ${pendingId}`)), /sem a etapa registrada/);
    await expectDbError(as(carla, (tx) => tx.execute(sql`delete from vacation_approvals`)), /permission denied/);
  });

  it("calendário do time na área do colaborador: liderança vê a cadeia; os demais, a área (só datas aprovadas)", async () => {
    const carla = await getTeamCalendar(await actorOf("carla"));
    expect(carla.kind).toBe("team");
    expect(carla.members[0]).toMatchObject({ id: await idOf("carla"), isSelf: true });
    expect(carla.members.map((m) => m.name)).toEqual(expect.arrayContaining(["Lucas Ferreira", "Helena Duarte"]));
    expect(carla.expired).toEqual(expect.any(Number));

    const fernando = await getTeamCalendar(await actorOf("fernando"));
    expect(fernando.kind).toBe("area");
    expect(fernando.orgUnit).toBe("Growth");
    expect(fernando.expired).toBeNull();
    expect(fernando.members[0]).toMatchObject({ id: await idOf("fernando"), isSelf: true });
    expect(fernando.members.some((m) => m.name === "Lucas Ferreira")).toBe(false);
    // Só partes aprovadas, de quem está no calendário, e nada de saldo ou comentário.
    const ids = new Set(fernando.members.map((m) => m.id));
    expect(fernando.entries.every((e) => ids.has(e.userId))).toBe(true);
    expect(fernando.entries.every((e) => Object.keys(e).sort().join() === "days,endDate,id,startDate,userId")).toBe(true);
    const { db } = await testDatabase();
    const notApproved = (await db.execute(sql`select id from vacation_requests where status <> 'approved'`)) as unknown as { rows: { id: string }[] };
    expect(fernando.entries.some((e) => notApproved.rows.some((r) => r.id === e.id))).toBe(false);
  });
});
