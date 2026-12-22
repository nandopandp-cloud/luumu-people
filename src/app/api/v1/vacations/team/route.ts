import { defineRoute } from "@/server/http/route";
import { listTeamVacations } from "@/server/modules/vacations/service";

/** Férias das pessoas no escopo de vacation.read: situação, pedidos em análise e mapa. */
export const GET = defineRoute({
  permission: "vacation.read",
  handler: ({ actor }) => listTeamVacations(actor),
});
