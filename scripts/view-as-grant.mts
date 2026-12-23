import { parseArgs } from "node:util";
import { ownerDatabase } from "./_db";

/**
 * Concede, retira ou lista a concessão de "ver como" (docs/view-as.md): navegar na visão de
 * outra pessoa, somente leitura e sem as conversas. Não é papel nem permissão do catálogo; a
 * aplicação só LÊ esta tabela, então conceder é sempre por aqui, com o dono do banco.
 *
 *   pnpm tsx scripts/view-as-grant.mts --tenant jovens-genios --list
 *   pnpm tsx scripts/view-as-grant.mts --tenant jovens-genios --user "Nome Completo"             # simulação
 *   pnpm tsx scripts/view-as-grant.mts --tenant jovens-genios --user "Nome Completo" --apply
 *   pnpm tsx scripts/view-as-grant.mts --tenant jovens-genios --user "Nome Completo" --revoke --apply
 *
 * `--user` aceita o nome completo exato (sem diferenciar maiúsculas), o e-mail ou o id.
 */
const { values } = parseArgs({
  options: {
    tenant: { type: "string" },
    user: { type: "string" },
    list: { type: "boolean", default: false },
    revoke: { type: "boolean", default: false },
    apply: { type: "boolean", default: false },
  },
});
if (!values.tenant || (!values.list && !values.user)) {
  console.error('Uso: --tenant <slug> (--list | --user "<nome, e-mail ou id>" [--revoke] [--apply])');
  process.exit(1);
}

const { pool } = ownerDatabase();
try {
  const org = (await pool.query<{ id: string }>("select id from organizations where slug = $1", [values.tenant])).rows[0];
  if (!org) throw new Error(`Empresa "${values.tenant}" não encontrada.`);

  if (values.list) {
    const rows = (await pool.query<{ name: string; created_at: Date }>("select u.name, g.created_at from view_as_grants g join users u on u.id = g.user_id where g.tenant_id = $1 order by u.name", [org.id])).rows;
    console.log(rows.length ? rows.map((r) => `- ${r.name} (desde ${r.created_at.toISOString().slice(0, 10)})`).join("\n") : "Ninguém tem a concessão.");
  } else {
    const key = values.user!.trim();
    const people = (
      await pool.query<{ id: string; name: string; status: string }>(
        "select id, name, status from users where tenant_id = $1 and (lower(name) = lower($2) or lower(email) = lower($2) or id::text = $2)",
        [org.id, key],
      )
    ).rows;
    if (people.length !== 1) throw new Error(people.length ? `Mais de uma pessoa encontrada para "${key}": use o e-mail ou o id.` : `Ninguém encontrado para "${key}".`);
    const person = people[0]!;
    if (!values.revoke && person.status !== "active") throw new Error(`${person.name} não está ativa.`);
    const action = values.revoke ? "retirar de" : "conceder a";
    if (!values.apply) {
      console.log(`Simulação: ${action} ${person.name} o "ver como". Rode de novo com --apply.`);
    } else if (values.revoke) {
      const { rowCount } = await pool.query("delete from view_as_grants where tenant_id = $1 and user_id = $2", [org.id, person.id]);
      console.log(rowCount ? `Concessão retirada de ${person.name}. Vale na próxima requisição.` : `${person.name} não tinha a concessão.`);
    } else {
      const { rowCount } = await pool.query("insert into view_as_grants (tenant_id, user_id) values ($1, $2) on conflict do nothing", [org.id, person.id]);
      console.log(rowCount ? `"Ver como" concedido a ${person.name}.` : `${person.name} já tinha a concessão.`);
    }
  }
} finally {
  await pool.end();
}
