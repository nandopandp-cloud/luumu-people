import { defineRoute } from "@/server/http/route";
import { vacationRecordSchema } from "@/server/modules/vacations/schemas";
import { recordVacation } from "@/server/modules/vacations/service";

/** Lança férias de outra pessoa (histórico ou já acertadas) — G&G/Administrador na empresa toda. */
export const POST = defineRoute({
  permission: "vacation.manage",
  body: vacationRecordSchema,
  async handler({ actor, body, meta }) {
    return Response.json(await recordVacation(actor, body, meta), { status: 201 });
  },
});
