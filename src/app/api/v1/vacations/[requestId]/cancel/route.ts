import { defineRoute } from "@/server/http/route";
import { vacationCancelSchema, vacationParamsSchema } from "@/server/modules/vacations/schemas";
import { cancelVacation } from "@/server/modules/vacations/service";

/** Cancela férias: a pessoa (em análise), quem decide (antes do início) ou o G&G. */
export const POST = defineRoute({
  permission: "authenticated",
  params: vacationParamsSchema,
  body: vacationCancelSchema,
  handler: ({ actor, params, body, meta }) => cancelVacation(actor, params.requestId, body, meta),
});
