import { z } from "zod";
import { defineRoute } from "@/server/http/route";
import { competencyUpdateSchema } from "@/server/modules/development/schemas";
import { archiveCompetency, updateCompetency } from "@/server/modules/development/service";

const params = z.strictObject({ competencyId: z.uuid() });

/** Edita a competência: G&G/Admin, qualquer uma; a liderança, só as que criou (checado no serviço). */
export const PATCH = defineRoute({
  permission: "development.pdi.manage",
  params,
  body: competencyUpdateSchema,
  handler: ({ actor, params, body, meta }) => updateCompetency(actor, params.competencyId, body, meta),
});

/** Remove (arquiva) a competência do catálogo; o histórico de avaliações fica. Mesma regra da edição. */
export const DELETE = defineRoute({
  permission: "development.pdi.manage",
  params,
  handler: ({ actor, params, meta }) => archiveCompetency(actor, params.competencyId, meta),
});
