import { defineRoute } from "@/server/http/route";
import { vacationPersonParamsSchema } from "@/server/modules/vacations/schemas";
import { getVacationOverview } from "@/server/modules/vacations/service";

/** Férias de uma pessoa no escopo de vacation.read (fora do escopo: 404). */
export const GET = defineRoute({
  permission: "vacation.read",
  params: vacationPersonParamsSchema,
  handler: ({ actor, params }) => getVacationOverview(actor, params.userId),
});
