import { defineRoute } from "@/server/http/route";
import { vacationDecisionSchema, vacationParamsSchema } from "@/server/modules/vacations/schemas";
import { decideVacation } from "@/server/modules/vacations/service";

/** Aprova ou recusa um pedido em análise — gestão direta da pessoa (ou G&G). */
export const POST = defineRoute({
  permission: "vacation.approve",
  params: vacationParamsSchema,
  body: vacationDecisionSchema,
  handler: ({ actor, params, body, meta }) => decideVacation(actor, params.requestId, body, meta),
});
