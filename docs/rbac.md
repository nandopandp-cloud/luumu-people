# RBAC — papéis, permissões e escopos

Fonte da verdade: `src/server/authz/permissions.ts` (catálogo) e `src/server/authz/system-roles.ts` (papéis de sistema). O motor de decisão (`policy.ts`) é puro e coberto por testes.

## Modelo

```
permissão (catálogo em código) ─┐
papel = conjunto de permissões ─┼─ atribuição = usuário + papel + ESCOPO
                                 │
escopo: SELF < TEAM_DIRECT < TEAM_TREE < ORG_UNIT_TREE < TENANT
```

Uma decisão sempre responde a duas perguntas:

1. O ator tem a permissão em algum papel?
2. O recurso está dentro do escopo daquele papel?

```ts
await can(actor, "people.directory.read", { kind: "user", userId }, resolver);
```

Os alvos possíveis são `tenant`, `user`, `orgUnit` e `ownTeam`. O resolvedor consulta a hierarquia de gestores e a árvore de áreas no banco, sempre dentro do tenant.

## Separação de domínios

| Domínio | Exemplos | Observação |
|---|---|---|
| `content.*`, `comms.*` | cursos, trilhas, biblioteca, comunicados | **não** dá acesso a dados de pessoas |
| `people.*`, `org.*` | diretório, dados pessoais, estrutura | dados profissionais ≠ dados pessoais (`people.profile.read_full`) |
| `learning.*`, `development.*` | progresso, PDI | sempre com escopo |
| `vacation.*` | acompanhar, aprovar (etapa da gestão na cadeia) e lançar férias | sem escopo de área: o time é a cadeia de gestão (TEAM_TREE) |
| `survey.*` | criar, lançar, ler resultados **agregados** | não existe leitura individual de pesquisa anônima |
| `reports.*`, `access.*`, `tenant.*`, `audit.read` | relatórios, papéis, configurações | |

No desenvolvimento: **Gestor** lê e gerencia PDIs e avalia competências da própria equipe (`development.read` + `development.pdi.manage` em TEAM_TREE); **G&G** e **Administrador** fazem o mesmo para a empresa e mantêm o catálogo de competências. **PDI, metas (objetivos e etiquetas), ações, avaliações e a mentoria do ciclo são lançados só pela liderança** — nunca pela própria pessoa, nem por um gestor sobre si mesmo. A pessoa mentora (qualquer colega ativo) só aparece no PDI: não ganha acesso aos dados de desenvolvimento da pessoa. Na aba Competências, a própria pessoa vê o histórico das suas avaliações (nota, origem e data — sem comentário nem avaliador) e sugestões de conteúdo; "Adicionar competência" (catálogo) aparece só para a liderança, na visão da pessoa acompanhada (`userId` no escopo de `development.pdi.manage`) — nunca na área do próprio colaborador; o catálogo completo (`/gestao/desenvolvimento/competencias`) segue com G&G e Administrador. **Editar e remover** uma competência: G&G e Administrador, qualquer uma; a liderança, só as que ela mesma criou (`competencies.created_by`; o catálogo base não tem autor) — remover arquiva, sem apagar o histórico de avaliações. **Editar e cancelar o PDI** (nome e período do ciclo) é da liderança, sobre o PDI ativo de quem ela gere; o cancelado fica no histórico, só leitura, e libera um novo PDI. Conquistas e recomendações estão ocultas na área do colaborador por ora. O titular apenas atualiza o andamento (não iniciada/em andamento/concluída) e as evidências das próprias ações. Relatórios (`reports.read`) mostram o mapa de competências do escopo; a exportação CSV exige `reports.export` e é auditada (`data.exported`). O **Editor** não tem acesso a desenvolvimento — é um papel de conteúdo, sem dados de pessoas.

No dashboard de gestão (`/gestao`), cada bloco segue a permissão de quem vê: indicadores de pessoas e convites pendentes por `people.directory.read` (no escopo; "Gestores" só com escopo da empresa), PDIs com ações atrasadas por `development.read` (no escopo), pesquisas que encerram em 7 dias por `survey.launch`, **Visão da plataforma** (acessos, usuários únicos e tempo médio de uso — sempre agregados, nunca por pessoa) por `reports.read` com escopo da empresa, e **Atividade recente** (auditoria sem eventos de login) por `audit.read` com escopo da empresa.

Capacidades sobre os **próprios** dados (perfil, cursos, responder pesquisas, amigos e conversas) não são permissões atribuíveis: derivam de ser o titular dos dados. Em **Amigos**, toda pessoa ativa vê o cartão profissional público dos colegas (nome, foto, cargo, área, local, frase), distinto do diretório (`people.directory.read`), que segue restrito ao escopo. Nenhum papel — nem Administrador — lê conversas de outras pessoas. Em **Conexões** (`/amigos`), toda pessoa ativa vê também os interesses do perfil dos colegas; "Conectar" e "Seguir" são a mesma ação (pedido de amizade). Conversar (privado ou em grupo) não exige conexão: vale para qualquer colega ativo da empresa. Não há convite de pessoas: quem entra na plataforma é cadastrado pelo time de Gente e Gestão.

## Papéis de sistema

| Papel | Escopo padrão | Resumo |
|---|---|---|
| Colaborador | SELF | nenhum acesso de gestão |
| Gestor | TEAM_TREE | diretório da equipe, aprendizagem, desenvolvimento, férias (aprova a etapa dela na cadeia de aprovação), resultados agregados |
| Editor | TENANT | `content.*` + `comms.*` |
| G&G / People | TENANT | pessoas, estrutura, aprendizagem, desenvolvimento, férias, pesquisas, relatórios |
| Administrador | TENANT | todas as permissões do catálogo |

**"Ver como" não é papel nem permissão.** É uma concessão individual (`view_as_grants`), gravada só pela CLI: quem a tem navega na visão de outra pessoa ativa, com os papéis e escopos **dela**, somente leitura e sem as conversas ([view-as.md](view-as.md)). Não permite agir em nome de ninguém, então não é um caminho de escalonamento.

**Super Admin não é papel de tenant.** Opera no plano da plataforma (Fase 5), sem acesso a dados de empresas. Papéis de sistema não podem ser alterados pela aplicação: uma policy `RESTRICTIVE` no banco impede.

## Prevenção de escalonamento

`canGrantRole()` exige que:

1. ninguém altere os próprios papéis (regra também garantida por `CHECK` no banco);
2. o ator tenha `access.roles.assign` com escopo TENANT;
3. o ator possua **cada** permissão do papel concedido, em escopo igual ou maior.

A revogação segue a mesma regra. O papel Colaborador não pode ser removido, e a empresa sempre mantém ao menos um Administrador ativo. Conceder ou revogar um papel **encerra as sessões** da pessoa afetada e grava auditoria.

## Na interface

A navegação de gestão é filtrada por permissão (`nav-config.ts`). Isso é só conveniência: toda página chama `requirePermission()` e todo endpoint declara sua permissão em `defineRoute()`. Um recurso fora do escopo responde **404**, para não revelar que ele existe.


**Colaboradores (`/gestao/colaboradores`, antes "Usuários").** A lista segue `people.directory.read` no escopo (só dados profissionais). Extras por permissão: **Último acesso** (dado de uso) só com `people.manage` na empresa toda; o filtro **situação do vínculo** (em atividade/afastado/desligado, dado de RH) só com `people.profile.read_full` na empresa toda; **Exportar** com `reports.export`, limitado ao escopo da exportação; **Adicionar colaborador**, reenviar/cancelar convite e desativar/reativar acesso e **editar dados** do colaborador com `people.manage` (empresa toda), nunca sobre o próprio acesso. Quem é cadastrado nasce **convidado** só com o papel Colaborador; papéis extras continuam sendo concedidos na página da pessoa (`access.roles.assign`).

**Pesquisas (`/gestao/pesquisas`).** A lista e os indicadores aparecem para quem tem `survey.design`, `survey.launch` ou `survey.results.read_aggregate`; rascunhos, só para quem desenha ou lança (empresa toda). O **eNPS médio** usa apenas resultados agregados já liberados pelo cofre (≥ k) e só aparece para `survey.results.read_aggregate` com escopo da empresa. Respostas de pesquisas **identificadas** (por pessoa) só com `survey.identified.read` na empresa toda (papel G&G); pesquisa anônima nunca tem leitura individual. **Lançar e agendar** (com público por uma ou mais áreas) exige `survey.launch` na empresa toda. **Exportar participação** exige `reports.export` na empresa toda e nunca inclui respostas.

**Férias (`/ferias`, `/gestao/ferias`).** Cada pessoa vê e pede as próprias férias (capacidade de titular, depois de 12 meses de empresa). `vacation.read` no escopo acompanha saldos, prazos e o histórico; **decidir** exige `vacation.approve` **e** ser a pessoa da etapa atual: o pedido sobe pela gestão atual até a primeira pessoa de Gerência ou acima (analista → coordenação → gerência/head), e cada uma aprova na sua vez; quem ainda não está na vez só acompanha. Head, Diretoria e C-level têm o pedido aprovado na hora. A gestão direta também lança o histórico de quem lidera e informa a data de admissão quando está em branco (uma vez; depois só o G&G corrige). `vacation.manage` (G&G e Administrador, empresa toda) também decide (cobre a etapa da vez, sem pular as seguintes), cancela, lança o histórico e corrige a admissão. Ninguém decide nem lança as próprias férias (também garantido no banco). O Editor não tem `vacation.*` (a exceção de dez/2026 foi removida). Na gestão, quem lidera abre em "Meus times" (com abas por área); G&G/Administrador que também lidera alterna para "Empresa toda". Qualquer pessoa, de qualquer nível e contrato, pede as próprias férias; sem gestão cadastrada (fora da liderança executiva), o G&G decide. Fora de qualquer permissão, toda pessoa vê no **mapa da área** só as datas das férias aprovadas dos colegas da mesma área (capacidade de quem pertence à área, como o cartão de Amigos). Detalhes em [vacations.md](vacations.md).

**Cargos de produto.** Product Owner e Product Manager entram na lista fixa de cargos com os níveis Júnior, Pleno e Sênior (`POSITION_LEVELS` em `src/lib/job-catalog.ts`); cadastro e edição recusam outro nível para esses cargos.
