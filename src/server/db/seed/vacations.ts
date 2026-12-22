import { eq, sql } from "drizzle-orm";
import { acquisitionPeriods, addDays, endDateOf, todayInBrazil, weekday } from "@/lib/vacations";
import type { Database } from "../client";
import * as s from "../schema";
import type { SeedOrganization } from "./data";

/**
 * Férias de EXEMPLO (só a Aurora), relativas à data de hoje para o demo mostrar
 * sempre todas as situações. O controle começa em 1º de janeiro de dois anos atrás.
 *  - períodos anteriores ao atual: gozados (lançamentos do G&G), exceto os da
 *    Helena e do Caio (vencidos);
 *  - período atual (concessivo): varia por pessoa — nada gozado, metade, tudo,
 *    metade + agendado, ou um pedido em análise para a gestão;
 *  - Fernando: metade gozada e saldo livre para pedir; Camila e Gabriel: pedidos
 *    em análise para a Carla; Lucas: em férias agora.
 * As datas futuras variam por pessoa, para o mapa não ter todo mundo junto.
 */
const UNTAKEN_PREVIOUS = new Set(["helena", "caio"]);
const PENDING = new Set(["camila", "gabriel"]);
const ONGOING = "lucas";
const PEOPLE_TEAM = "juliana";
const PEOPLE_TEAM_BACKUP = "paula";

/** Segunda-feira na data ou depois dela. */
function monday(iso: string) {
  const day = weekday(iso);
  return addDays(iso, day === 1 ? 0 : (8 - day) % 7);
}

export async function seedVacations(db: Database, tenantId: string, org: SeedOrganization, users: Map<string, { id: string }>) {
  if (org.slug !== "aurora") return;
  const today = todayInBrazil();
  const since = `${Number(today.slice(0, 4)) - 2}-01-01`;
  await db
    .update(s.organizations)
    .set({ settings: sql`${s.organizations.settings} || jsonb_build_object('vacationsTrackingSince', ${since}::text)` })
    .where(eq(s.organizations.id, tenantId));

  const id = (key: string) => users.get(key)!.id;
  const rows: (typeof s.vacationRequests.$inferInsert)[] = [];
  org.people.forEach((person, index) => {
    const recorder = person.key === PEOPLE_TEAM ? id(PEOPLE_TEAM_BACKUP) : id(PEOPLE_TEAM);
    const manager = person.manager ? id(person.manager) : recorder;
    const acquired = acquisitionPeriods(person.hireDate, today, [], since).filter((p) => p.status !== "accruing");
    const part = (acquisitionStart: string, startDate: string, days: number, extra: Partial<typeof s.vacationRequests.$inferInsert> = {}) =>
      rows.push({
        tenantId,
        userId: id(person.key),
        acquisitionStart,
        startDate,
        endDate: endDateOf(startDate, days),
        days,
        status: "approved",
        source: "record",
        requestedBy: recorder,
        decidedBy: recorder,
        decidedAt: new Date(),
        ...extra,
      });
    const approvedByManager = { source: "request" as const, requestedBy: id(person.key), decidedBy: manager };

    acquired.forEach((period, i) => {
      const first = monday(addDays(period.acquiredOn, 45));
      const second = monday(addDays(period.acquiredOn, 200));
      const isCurrent = i === acquired.length - 1;
      if (!isCurrent) {
        if (UNTAKEN_PREVIOUS.has(person.key)) return;
        part(period.start, first, 15);
        part(period.start, second, 15);
        return;
      }
      const spread = (index % 8) * 7;
      const ahead = monday(addDays(today, 35 + spread));
      const ongoing = monday(addDays(today, -9));
      if (person.key === ONGOING && ongoing >= period.acquiredOn) return void part(period.start, ongoing, 15, approvedByManager);
      if (person.key === "fernando") return void part(period.start, first < today ? first : ahead, 15, approvedByManager);
      if (PENDING.has(person.key)) {
        part(period.start, ahead, 15, { status: "pending", source: "request", requestedBy: id(person.key), decidedBy: null, decidedAt: null, note: "Viagem em família já planejada." });
        return;
      }
      switch (index % 4) {
        case 0: // nada gozado ainda
          return;
        case 1: // metade
          return void part(period.start, first < today ? first : ahead, 15);
        case 2: // tudo
          part(period.start, first, 15);
          return void part(period.start, second, 15);
        default: // metade gozada (ou agendada) e a outra metade agendada
          part(period.start, first < today ? first : ahead, 15, approvedByManager);
          return void part(period.start, monday(addDays(first < today ? ahead : first, 60 + spread)), 15, approvedByManager);
      }
    });
  });
  for (const row of rows) await db.insert(s.vacationRequests).values(row);
}
