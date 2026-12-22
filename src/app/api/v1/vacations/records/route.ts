import { defineRoute } from "@/server/http/route";
import { vacationRecordSchema } from "@/server/modules/vacations/schemas";
import { recordVacation } from "@/server/modules/vacations/service";

/** Lança férias de outra pessoa (histórico ou já acertadas) — gestão direta ou G&G/Administrador. */
export const POST = defineRoute({
  permission: "vacation.approve",
  body: vacationRecordSchema,
  async handler({ actor, body, meta }) {
    return Response.json(await recordVacation(actor, body, meta), { status: 201 });
  },
});
