import { defineRoute } from "@/server/http/route";
import { vacationHireDateSchema, vacationPersonParamsSchema } from "@/server/modules/vacations/schemas";
import { getVacationOverview, setHireDate } from "@/server/modules/vacations/service";

/** Férias de uma pessoa no escopo de vacation.read (fora do escopo: 404). */
export const GET = defineRoute({
  permission: "vacation.read",
  params: vacationPersonParamsSchema,
  handler: ({ actor, params }) => getVacationOverview(actor, params.userId),
});

/** Informa a data de admissão — gestão direta (quando em branco) ou G&G/Administrador. */
export const PATCH = defineRoute({
  permission: "vacation.approve",
  params: vacationPersonParamsSchema,
  body: vacationHireDateSchema,
  handler: ({ actor, params, body, meta }) => setHireDate(actor, params.userId, body, meta),
});
