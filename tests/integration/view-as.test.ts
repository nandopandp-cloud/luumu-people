import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as conversationsRoute from "@/app/api/v1/conversations/route";
import * as messagesRoute from "@/app/api/v1/conversations/[id]/messages/route";
import * as presenceRoute from "@/app/api/v1/me/presence/route";
import * as viewAsRoute from "@/app/api/v1/view-as/route";
import { resolveActor } from "@/server/auth/session";
import { hasPermissionAnywhere } from "@/server/authz/policy";
import * as s from "@/server/db/schema";
import { withTenant } from "@/server/db/tenant";
import { friendsBadgeCount, listConversations } from "@/server/modules/friends/conversations";
import { headersWith, signIn } from "../support/auth";
import { asRole, expectDbError, testDatabase, userOf } from "../support/db";
import { call } from "../support/http";

const ORIGIN = "http://localhost:3000";
const cookies = new Map<string, string>();
async function cookie(key: string) {
  if (!cookies.has(key)) cookies.set(key, (await signIn("aurora", key)).cookie);
  return cookies.get(key)!;
}
const idOf = async (key: string) => (await userOf("aurora", key)).id;

/** Começa a visualização pela API e devolve o cookie da sessão + o do "ver como". */
async function startViewing(as: string, target: string, session?: string) {
  const base = session ?? (await cookie(as));
  const response = await viewAsRoute.POST(
    new Request(`${ORIGIN}/api/v1/view-as`, {
      method: "POST",
      headers: { cookie: base, origin: ORIGIN, "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: JSON.stringify({ userId: await idOf(target) }),
    }),
  );
  expect(response.status).toBe(200);
  const viewCookie = response.headers.get("set-cookie")!.split(";")[0]!;
  expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/);
  return `${base}; ${viewCookie}`;
}

describe("ver como", () => {
  beforeAll(async () => {
    await testDatabase(); // a Paula (Administradora) tem a concessão no seed; em produção, só pela CLI.
    // Uma conversa da Juliana, para conferir que ela nunca aparece na visualização.
    const opened = await call(conversationsRoute.POST, { path: "/x", method: "POST", cookie: await cookie("juliana"), body: { kind: "direct", userId: await idOf("fernando") } });
    await call(messagesRoute.POST, { path: "/x", method: "POST", cookie: await cookie("juliana"), params: { id: opened.json.id }, body: { body: "conversa privada" } });
  });

  it("sem a concessão, a funcionalidade não existe (404), nem para o G&G", async () => {
    for (const key of ["fernando", "patricia"]) {
      expect((await call(viewAsRoute.GET, { path: "/x", cookie: await cookie(key) })).status).toBe(404);
      expect((await call(viewAsRoute.POST, { path: "/x", method: "POST", cookie: await cookie(key), body: { userId: await idOf("juliana") } })).status).toBe(404);
    }
    const actor = (await resolveActor(headersWith(await cookie("paula"))))!;
    expect(actor.canViewAs).toBe(true);
    expect((await resolveActor(headersWith(await cookie("fernando"))))!.canViewAs).toBe(false);
  });

  it("lista as pessoas ativas com os papéis, sem a própria pessoa", async () => {
    const res = await call(viewAsRoute.GET, { path: "/x", cookie: await cookie("paula") });
    expect(res.status).toBe(200);
    const names = res.json.people.map((p: { name: string }) => p.name);
    expect(names).not.toContain("Paula Ribeiro");
    expect(res.json.people.find((p: { name: string }) => p.name === "Juliana Mendes")).toMatchObject({ roles: ["G&G / People"], position: expect.any(String) });
    expect(res.json.people.find((p: { name: string; roles: string[] }) => p.name === "Fernando Santos")).toMatchObject({ roles: [] });
  });

  it("abre a visão da pessoa: papéis e dados dela, em nome de quem abriu", async () => {
    const viewing = await startViewing("paula", "juliana");
    const actor = (await resolveActor(headersWith(viewing)))!;
    expect(actor.userId).toBe(await idOf("juliana"));
    expect(actor.user.name).toBe("Juliana Mendes");
    expect(actor.viewAs?.by).toEqual({ id: await idOf("paula"), name: "Paula Ribeiro" });
    // Papel G&G, e não o Administrador de quem abriu.
    expect(hasPermissionAnywhere(actor, "vacation.manage")).toBe(true);
    expect(hasPermissionAnywhere(actor, "access.roles.assign")).toBe(false);

    const { db } = await testDatabase();
    const [log] = await db
      .select()
      .from(s.auditLogs)
      .where(and(eq(s.auditLogs.action, "view_as.started"), eq(s.auditLogs.resourceId, await idOf("juliana"))));
    expect(log).toMatchObject({ actorUserId: await idOf("paula"), resourceType: "user" });
  });

  it("somente leitura: a API recusa mutações e o banco recusa gravações", async () => {
    const viewing = await startViewing("paula", "juliana");
    const presence = await call(presenceRoute.POST, { path: "/x", method: "POST", cookie: viewing });
    expect(presence.status).toBe(403);
    expect(presence.json.detail).toMatch(/somente leitura/);

    const actor = (await resolveActor(headersWith(viewing)))!;
    await expectDbError(
      withTenant(actor, (tx) => tx.insert(s.userPresence).values({ tenantId: actor.tenantId, userId: actor.userId })),
      /read-only transaction/,
    );
  });

  it("conversas ficam de fora: serviço, API, contador e RLS", async () => {
    const viewing = await startViewing("paula", "juliana");
    const actor = (await resolveActor(headersWith(viewing)))!;
    await expect(listConversations(actor)).rejects.toMatchObject({ status: 403 });
    expect((await call(conversationsRoute.GET, { path: "/x", cookie: viewing })).status).toBe(403);
    expect((await friendsBadgeCount(actor)).conversations).toBe(0);
    // Mesmo que a aplicação errasse: com app.view_as ligado, a RLS não devolve nada.
    const rows = await withTenant(actor, async (tx) => ({
      conversations: (await tx.select().from(s.conversations)).length,
      members: (await tx.select().from(s.conversationMembers)).length,
      messages: (await tx.select().from(s.chatMessages)).length,
    }));
    expect(rows).toEqual({ conversations: 0, members: 0, messages: 0 });
    // A própria Juliana continua vendo a conversa dela.
    const own = (await resolveActor(headersWith(await cookie("juliana"))))!;
    expect((await listConversations(own)).length).toBeGreaterThan(0);
  });

  it("o cookie vale só para a sessão que o recebeu e só com a concessão em vigor", async () => {
    const viewing = await startViewing("paula", "juliana");
    const viewCookie = viewing.split("; ").at(-1)!;
    // Outra sessão (novo login) com o mesmo cookie: volta à própria visão.
    const other = (await signIn("aurora", "paula")).cookie;
    expect((await resolveActor(headersWith(`${other}; ${viewCookie}`)))!.viewAs).toBeNull();
    // Cookie adulterado: idem.
    const forged = viewCookie.replace(/\.[^.]+$/, ".abc");
    expect((await resolveActor(headersWith(`${await cookie("paula")}; ${forged}`)))!.userId).toBe(await idOf("paula"));

    // Concessão retirada: a visualização termina sozinha.
    const { db } = await testDatabase();
    await db.delete(s.viewAsGrants).where(eq(s.viewAsGrants.userId, await idOf("paula")));
    const back = (await resolveActor(headersWith(viewing)))!;
    expect(back.userId).toBe(await idOf("paula"));
    expect(back.canViewAs).toBe(false);
    await db.insert(s.viewAsGrants).values({ tenantId: back.tenantId, userId: back.userId });
  });

  it("pessoa vista desativada: a visualização termina sozinha", async () => {
    const viewing = await startViewing("paula", "juliana");
    const { db } = await testDatabase();
    await db.update(s.users).set({ status: "inactive" }).where(eq(s.users.id, await idOf("juliana")));
    try {
      expect((await resolveActor(headersWith(viewing)))!.userId).toBe(await idOf("paula"));
    } finally {
      await db.update(s.users).set({ status: "active" }).where(eq(s.users.id, await idOf("juliana")));
    }
  });

  it("sair da visualização limpa o cookie e audita", async () => {
    const viewing = await startViewing("paula", "juliana");
    const res = await call(viewAsRoute.DELETE, { path: "/x", method: "DELETE", cookie: viewing });
    expect(res.status).toBe(204);
    const { db } = await testDatabase();
    const ended = await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "view_as.ended"));
    expect(ended.at(-1)).toMatchObject({ actorUserId: await idOf("paula"), resourceId: await idOf("juliana") });
  });

  it("banco: a role de runtime só lê a própria concessão e nunca a grava", async () => {
    const { tenantId } = await userOf("aurora", "fernando");
    const as = (userId: string) =>
      asRole("luumu_app", async (tx) => {
        await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true), set_config('app.user_id', ${userId}, true)`);
        return tx.select().from(s.viewAsGrants);
      });
    expect(await as(await idOf("paula"))).toHaveLength(1);
    expect(await as(await idOf("fernando"))).toHaveLength(0);
    await expectDbError(
      asRole("luumu_app", async (tx) => {
        await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true), set_config('app.user_id', ${await idOf("fernando")}, true)`);
        await tx.insert(s.viewAsGrants).values({ tenantId, userId: await idOf("fernando") });
      }),
      /permission denied/,
    );
  });
});
