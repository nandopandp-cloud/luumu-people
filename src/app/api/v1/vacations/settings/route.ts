import { defineRoute } from "@/server/http/route";
import { vacationSettingsSchema } from "@/server/modules/vacations/schemas";
import { updateVacationSettings } from "@/server/modules/vacations/service";

/** Define desde quando a empresa controla férias na plataforma (períodos anteriores não contam como vencidos). */
export const PATCH = defineRoute({
  permission: "vacation.manage",
  body: vacationSettingsSchema,
  handler: ({ actor, body, meta }) => updateVacationSettings(actor, body, meta),
});
