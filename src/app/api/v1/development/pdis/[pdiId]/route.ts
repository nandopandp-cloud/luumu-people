import { z } from "zod";
import { defineRoute } from "@/server/http/route";
import { pdiUpdateSchema } from "@/server/modules/development/schemas";
import { updatePdi } from "@/server/modules/development/service";

/** Edita nome e período do PDI ativo — só a liderança (escopo checado no serviço). */
export const PATCH = defineRoute({
  permission: "development.pdi.manage",
  params: z.strictObject({ pdiId: z.uuid() }),
  body: pdiUpdateSchema,
  handler: ({ actor, params, body, meta }) => updatePdi(actor, params.pdiId, body, meta),
});
