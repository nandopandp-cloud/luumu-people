import { defineRoute } from "@/server/http/route";
import { vacationRequestSchema } from "@/server/modules/vacations/schemas";
import { getVacationOverview, requestVacation } from "@/server/modules/vacations/service";

/** As próprias férias: períodos, saldo, prazos e histórico. */
export const GET = defineRoute({
  permission: "authenticated",
  handler: ({ actor }) => getVacationOverview(actor),
});

/** Pede férias (própria pessoa, com 12 meses de casa); a gestão direta decide. */
export const POST = defineRoute({
  permission: "authenticated",
  body: vacationRequestSchema,
  async handler({ actor, body, meta }) {
    return Response.json(await requestVacation(actor, body, meta), { status: 201 });
  },
});
