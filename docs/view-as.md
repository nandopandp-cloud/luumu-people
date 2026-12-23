# Ver como

Permite a uma pessoa autorizada navegar pela plataforma **na visão de outra pessoa ativa da empresa**: as telas, os papéis e os dados que ela vê. Serve para conferir permissões, telas de gestão e de G&G e o que cada pessoa enxerga, sem pedir a senha a ninguém.

Pedido de produto de dez/2026: um módulo exclusivo do Head de Produto (Fernando Rodrigues dos Santos), que vê a visão de todas as pessoas, G&G incluído, **exceto as conversas do chat**.

## Quem pode

- Não é papel nem permissão do catálogo. É uma **concessão individual** (`view_as_grants`), que nem o Administrador consegue dar pela aplicação: a role de runtime só **lê** a própria linha (RLS + grant de `SELECT`).
- Conceder, retirar e listar: `scripts/view-as-grant.mts`, com o dono do banco ([scripts.md](scripts.md)).
- Sem a concessão, a funcionalidade não existe: `/ver-como` e `/api/v1/view-as` respondem 404, e o menu da conta não mostra a entrada.
- Dá para ver qualquer pessoa **ativa** da mesma empresa, menos a si mesmo.

## Como funciona

| Etapa | O que acontece |
|---|---|
| Escolher | Menu da conta → **Ver como outra pessoa** (`/ver-como`): busca por nome, cargo ou área, com filtro por papel. **Ver como** abre a visão da pessoa em `/inicio` |
| Navegar | Uma faixa no topo dos dois ambientes mostra de quem é a visão, "Somente leitura" e "Conversas ocultas", com **Trocar pessoa** e **Sair da visualização** |
| Encerrar | **Sair da visualização** volta à própria visão. Também termina sozinha ao sair da conta, ao expirar a sessão, se a concessão for retirada ou se a pessoa vista for desativada |

## Garantias

| Garantia | Implementação |
|---|---|
| Visão fiel | `resolveActor` devolve o ator **da pessoa vista** (id, papéis com escopo, nome e foto), então páginas e API aplicam exatamente as regras dela |
| Sessão | cookie `luumu.view_as` (`__Secure-` em produção), `HttpOnly`, `SameSite=Lax`, 12 h, com o id da pessoa vista e um **HMAC** (`BETTER_AUTH_SECRET`) sobre a sessão atual: vale só para a sessão que o recebeu. A cada requisição o servidor confere a assinatura, a concessão de quem está logado e se a pessoa vista continua ativa |
| Somente leitura (API) | `defineRoute` recusa com 403 qualquer `POST`/`PUT`/`PATCH`/`DELETE` durante a visualização, exceto as rotas que começam e encerram o "ver como" (`viewAs: "allow"`) |
| Somente leitura (banco) | `withTenant` abre a transação como `READ ONLY` quando o ator é uma visualização: mesmo que a aplicação tentasse gravar algo em nome da pessoa, o Postgres recusa |
| Sem conversas | os serviços de conversa recusam (403), o contador do menu fica em 0, a janela de chat, o sinal de presença e "grupos em comum" somem, `/conversas` mostra um aviso, e anexos de conversa não são entregues. No banco, policies `RESTRICTIVE` escondem conversas, participantes, mensagens, curtidas e anexos de conversa sempre que `app.view_as` está ligado |
| Sem efeitos colaterais | presença e uso da plataforma não são gravados, e o modal do sentimento do dia não abre |
| Rastreável | `view_as.started` (a pessoa vista e, numa troca, a anterior) e `view_as.ended` na auditoria, **em nome de quem está logado** |

## Privacidade

- **Pesquisas anônimas:** nada muda. A visão de uma pessoa mostra só o que ela mesma vê: o convite e se já respondeu. Respostas anônimas não ficam ligadas à pessoa (cofre), e o rascunho fica só no `sessionStorage` do navegador de quem responde ([anonymous-surveys.md](anonymous-surveys.md)). Enviar uma resposta é mutação, recusada.
- **Dados pessoais:** durante a visualização aparecem os dados que a própria pessoa vê sobre si (perfil, férias, PDI, notificações, sentimento do dia). Por isso a concessão é individual, fora do alcance da aplicação, e auditada.
- **Conversas:** nunca. Continua valendo que nenhum papel, nem Administrador, lê conversas de outras pessoas.
