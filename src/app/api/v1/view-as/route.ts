import { z } from "zod";
import { clearViewAsCookie, viewAsCookie } from "@/server/auth/view-as";
import { SENSITIVE_RATE_LIMIT } from "@/server/http/rate-limit";
import { defineRoute } from "@/server/http/route";
import { listViewAsPeople, startViewAs, stopViewAs } from "@/server/modules/view-as/service";

/** "Ver como" (docs/view-as.md): só quem tem a concessão individual; os demais recebem 404. */
export const GET = defineRoute({
  permission: "authenticated",
  async handler({ actor }) {
    return { people: await listViewAsPeople(actor), viewing: actor.viewAs ? { id: actor.userId, name: actor.user.name } : null };
  },
});

/** Começa ou troca a visualização: grava o cookie assinado para a sessão atual. */
export const POST = defineRoute({
  permission: "authenticated",
  viewAs: "allow",
  rateLimit: SENSITIVE_RATE_LIMIT,
  body: z.strictObject({ userId: z.uuid() }),
  async handler({ actor, body, meta }) {
    const target = await startViewAs(actor, body.userId, meta);
    return Response.json({ viewing: target }, { headers: { "set-cookie": viewAsCookie(actor.sessionId, target.id), "cache-control": "no-store" } });
  },
});

/** Volta à própria visão. */
export const DELETE = defineRoute({
  permission: "authenticated",
  viewAs: "allow",
  async handler({ actor, meta }) {
    await stopViewAs(actor, meta);
    return new Response(null, { status: 204, headers: { "set-cookie": clearViewAsCookie() } });
  },
});
