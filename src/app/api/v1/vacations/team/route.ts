import { z } from "zod";
import { defineRoute } from "@/server/http/route";
import { listTeamVacations } from "@/server/modules/vacations/service";

/**
 * Férias da própria pessoa e do time: situação, pedidos em análise e mapa.
 * `escopo`: times (cadeia de gestão, padrão de quem lidera) | empresa (só G&G/Administrador);
 * `area`: uma das áreas do escopo.
 */
export const GET = defineRoute({
  permission: "vacation.read",
  query: z.strictObject({ escopo: z.enum(["times", "empresa"]).optional(), area: z.uuid().optional() }),
  handler: ({ actor, query }) => listTeamVacations(actor, { scope: query.escopo, orgUnitId: query.area }),
});
