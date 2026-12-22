import { z } from "zod";
import { defineRoute } from "@/server/http/route";
import { cancelPdi } from "@/server/modules/development/service";

/** Cancela o PDI ativo (fica no histórico, só leitura) — só a liderança (escopo checado no serviço). */
export const POST = defineRoute({
  permission: "development.pdi.manage",
  params: z.strictObject({ pdiId: z.uuid() }),
  handler: ({ actor, params, meta }) => cancelPdi(actor, params.pdiId, meta),
});
