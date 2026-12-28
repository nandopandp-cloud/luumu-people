# Controle de férias

Substitui a planilha de controle de férias usada pelos times (aba "Controle de férias", uma linha por pessoa e por ano, e aba "Mapa de férias"). O que a planilha calculava à mão — fim do período aquisitivo, limite para começar, dias faltantes e situação — a plataforma **deriva** da data de admissão e das férias registradas.

Código: regras em `src/lib/vacations.ts` (funções puras, usadas no servidor e no formulário), serviço em `src/server/modules/vacations`, telas em `src/features/vacations`, tabelas `vacation_requests` (migrations 0046 e 0047) e `vacation_approvals` (etapas de aprovação, 0050 e 0051).

## Conceitos (CLT, arts. 129–145)

| Termo | Regra na plataforma |
|---|---|
| Período aquisitivo | cada 12 meses de empresa, contados da admissão (`employee_profiles.hire_date`). Ao completar, a pessoa ganha **30 dias** |
| Período concessivo (prazo) | os 12 meses seguintes. As férias precisam terminar até o último dia dele |
| Último início | o último dia em que dá para começar e ainda tirar todo o saldo dentro do prazo |
| Fracionamento | até **3 partes** por período: uma com **14 dias ou mais**, as outras com **5 ou mais** |
| Pedido que atravessa períodos | um pedido debita o período **mais antigo com saldo** e, se passar dele, **continua** nos seguintes já adquiridos, em datas contínuas (ex.: 10 dias que sobraram de um período vencido + 30 do seguinte = um pedido de 40 dias, uma aprovação). Cada pedaço conta como uma parte do período dele e segue as regras de fracionamento; o abono fica no primeiro. Teto de 120 dias por pedido. Decisão de produto (dez/2026) |
| Abono pecuniário | vender até **10 dias** (1/3) por período, numa única parte |
| Início | de **segunda a quinta-feira** (vedado nos dois dias antes do repouso semanal e no domingo) |
| Antecedência | pedido com pelo menos **10 dias** antes do primeiro dia de gozo (decisão da empresa, dez/2026; antes eram 30) |
| Contratos | **todos** (CLT, PJ, estágio, aprendiz, temporário), com as mesmas regras — decisão de produto (dez/2026): o PJ recebe férias como o CLT. Basta a data de admissão |

Simplificações conscientes: não há calendário de feriados (a regra dos dois dias antes de feriado não é checada), o direito é sempre de 30 dias (redução por faltas, art. 130, não é calculada) e o prazo do abono (pedir até 15 dias antes do fim do período aquisitivo) não é checado.

## Situação de cada período

| Situação | Quando |
|---|---|
| Em aquisição | os 12 meses ainda estão correndo |
| Disponíveis | adquirido, com saldo, prazo confortável |
| A vencer | com saldo e o último início está a até **60 dias** |
| Vencidas | o prazo terminou com saldo (a empresa paga em dobro) |
| Planejadas | todo o saldo aprovado, com parte ainda por vir |
| Concluídas | todo o saldo gozado |

A situação da pessoa é a mais urgente entre os períodos (vencidas > a vencer > disponíveis > planejadas > concluídas > em aquisição). Nada disso é gravado.

**Histórico completo.** Todos os períodos desde a admissão aparecem; não há "início do controle" (removido em dez/2026, a pedido do produto). Período antigo sem lançamento aparece como **vencido** até a gestão lançar as férias que a pessoa já tirou.

## Fluxos

1. **Pedir (colaborador, `/ferias`).** Qualquer pessoa, de qualquer nível hierárquico e contrato, depois de 12 meses de empresa. O botão **Solicitar férias** aparece sempre; quando ainda não dá para pedir, explica o motivo e o que destrava (admissão a informar, data dos 12 meses, próximo período). O pedido debita o período **mais antigo com saldo** (vencidos primeiro), continua nos seguintes se passar dele, e nasce **em análise** — salvo o de **Head, Diretoria e C-level**, que nasce **aprovado** (`auto_approved`, sem etapa). O formulário mostra quem vai aprovar, em ordem, e as regras ao vivo (retorno, saldo depois, aviso de "termina depois do prazo").
2. **Aprovar, em etapas (decisão de produto, dez/2026).** O pedido sobe pela gestão **atual** (`manager_relationships`) até a primeira pessoa de **Gerência ou acima**, inclusive, e cada uma aprova **na sua vez** (`vacation.approve`). Exemplos: analista → coordenação → gerente/head; analista com gerente ou head direto → só essa pessoa; coordenação → a gestão de cima; gerente → head/diretoria. Liderança que não é gerência (coordenação, supervisão, tech lead, analista que lidera) aprova a etapa dela e o pedido sobe. Sem ninguém de Gerência ou acima na cadeia, vai até o topo; sem gestão cadastrada, o **G&G/Administrador** decide. Quem ainda não está na vez acompanha o andamento ("aguardando Fulana"), mas não decide.
   - **Nível pelo nome do cargo** (`vacationTier`): Head, Diretor(a), Chief/CEO/CFO/CPO/CTO/COO…, Presidente e VP = liderança executiva; Gerente = gerência; o resto = time. Não usamos `job_levels` porque o nível "Liderança" cobre de coordenação a C-level. Cargo novo com esses nomes já entra na regra; para mudar a classificação, renomeie o cargo.
   - **Cada etapa** é uma linha de `vacation_approvals` (de quem era a etapa, quem aprovou, comentário). A última também grava a decisão no pedido (`decided_by`). A cadeia é recalculada pela hierarquia atual: se a gestão mudar no meio, a nova pessoa aprova a etapa dela.
   - **G&G e Administrador** (`vacation.manage` na empresa toda) **cobrem** a etapa da vez (ausências): a aprovação conta como a etapa daquela pessoa ("aprovou no lugar de…") e o pedido segue para a próxima — o G&G não pula a gerência.
   - **Recusar** encerra o pedido em qualquer etapa. Ninguém decide as próprias férias.
   - Na gestão (`/gestao/ferias`, aba Pedidos em análise), os pedidos **na sua vez** vêm primeiro, marcados, e o indicador mostra quantos são.

**Notificações no sino** (categoria **Férias**, calculadas do estado atual em `vacationNotices`; quem quiser silencia nas preferências). Não há e-mail.

| Quem recebe | Quando | Some quando |
|---|---|---|
| Quem aprova (a pessoa da etapa; no G&G, pedidos de quem não tem gestão cadastrada) | o pedido chega na vez dela — na criação ou depois da etapa anterior ("Fulana já aprovou a etapa anterior") | a etapa é decidida ou o pedido é cancelado |
| Quem pediu | cada etapa aprovada (com quem o pedido está agora), a aprovação final, a recusa (com o motivo) e o cancelamento feito por outra pessoa | 30 dias depois |
| Quem aprovou uma etapa | o desfecho decidido por outra pessoa: aprovação final, recusa ou cancelamento | 30 dias depois |

Pedido aprovado na hora (Head, Diretoria, C-level) não gera aviso. Ninguém é avisado da própria ação.
3. **Cancelar.** A pessoa cancela o próprio pedido enquanto está em análise (a gestão direta e quem está na vez também); a gestão direta ou quem deu a aprovação final cancela férias aprovadas antes do início; o G&G cancela a qualquer tempo (correção). Os dias voltam ao saldo.
4. **Lançar (gestão direta ou G&G, `/gestao/ferias/[userId]`).** Para migrar o histórico da planilha ou registrar férias acertadas fora da plataforma: escolhe o período aquisitivo, e o lançamento entra **aprovado** em nome de quem lançou. Só valem datas, saldo e sobreposição (o histórico pode não seguir as regras de pedido). A gestão indireta não lança. Nunca para si.

**Data de admissão.** É a base de tudo, e pode estar **em branco**: na importação real (dez/2026) as datas vieram com a data do cadastro e foram apagadas para a gestão informar a verdadeira. Sem ela, a pessoa aparece como "Sem data de admissão" (filtro e aviso em Gestão → Férias) e não tem períodos. A **gestão direta** informa uma única vez, na tela da pessoa; depois disso só o **G&G/Administrador** corrige (aqui ou na edição do colaborador). Com férias lançadas ou em análise, a data não muda, nem pelo G&G, porque cada lançamento aponta o período aquisitivo da admissão atual: cancele os lançamentos antes. A pessoa não informa a própria. Auditado como `people.updated` (`fields: ["hireDate"]`).

## Quem vê o quê

| Papel | Acesso |
|---|---|
| Todas as pessoas | as próprias férias (`/ferias`) e, no **calendário do time**, as datas das férias **aprovadas** dos colegas da mesma área (lotação atual), inclusive a liderança lotada nela — sem saldo, vencidas, pedidos em análise, abono ou comentários |
| Gestor | as próprias + `vacation.read` na **cadeia de gestão** abaixo dela (TEAM_TREE: liderados diretos e indiretos, em qualquer área — o time é a hierarquia, não a área); `vacation.approve` (aprova a etapa dela na cadeia de aprovação) |
| Editor | como qualquer pessoa: papel de conteúdo, sem `vacation.*` (a exceção de dez/2026 foi removida) |
| G&G / People, Administrador | `vacation.read`, `vacation.approve`, `vacation.manage` na empresa toda |

Exemplo: a coordenação vê o próprio time; a gerência vê a coordenação e o time dela; a head vê gerência, coordenação e times — mesmo quando lidera mais de uma área (Produto e Design; Engenharia e Suporte). Ninguém vê a própria gestão nem lideranças do mesmo nível pela gestão de férias.

Gestão (`vacation.approve`) aprova a **etapa dela** nos pedidos da cadeia abaixo; lança o histórico e informa a admissão em branco **somente** de quem tem nela a gestão direta atual.

Fora do escopo, 404. Na gestão (`/gestao/ferias`), quem lidera abre em **Meus times** (a própria pessoa + a cadeia abaixo dela); G&G/Administrador que também lidera alterna para **Empresa toda** (`?escopo=empresa`), e quem tem esse alcance sem liderar ninguém abre direto na empresa. Quem lidera mais de uma área (ex.: Produto e Design; Engenharia e Suporte) vê abas **por área** (`?area=`), com as áreas da lotação atual das pessoas do escopo; indicadores, pessoas, pedidos e mapa seguem a área escolhida. Depois: indicadores (vencidas, a vencer, pedidos em análise, em férias agora), abas **Pessoas** (busca e filtros por situação), **Pedidos em análise** e **Mapa de férias**, que abre no **calendário do mês** (o mesmo do time em `/ferias`, com navegação por mês, feriados, busca por pessoa, filtros e exportação `.ics` das aprovadas; soma os pedidos **em análise**, tracejados, e traz para cima quem tem férias no mês) e alterna para o **ano inteiro** (`?visao=ano`: ano a ano, aprovadas e em análise; ao passar o mouse ou focar numa faixa, o mesmo cartão do calendário do time — dias, período, retorno, andamento ou "Em análise" e quem sai ao mesmo tempo —, com o período marcado no mapa todo e as sobreposições em laranja).

**Tela do colaborador (`/ferias`).** Cabeçalho com a arte da praia; indicadores (saldo disponível, dias vencidos, próximas férias, aquisitivo atual); o aviso mais urgente (vencidas → "Ver detalhes" abre o histórico já filtrado, a vencer, ou quando completa 12 meses); e três abas por URL, com **Solicitar férias** sempre à direita:

- **Meus períodos** (padrão): o **período atual** (o adquirido mais antigo ainda no prazo com saldo; no primeiro ano, o que está em aquisição) com a linha do tempo início → elegível (12 meses) → vencimento, o **próximo período** (30 dias estimados) e o mês do time.
- **Calendário do time** (`?aba=calendario`): ao passar o mouse (ou focar) numa faixa, um cartão mostra dias, período, dia de retorno (próximo dia útil), andamento e quem sai ao mesmo tempo — e o calendário destaca o período, a coluna do dia (com quantos estão de férias e o feriado) e as sobreposições em laranja; os indicadores "em férias" e "agendadas" filtram as linhas. O mês, com navegação de jan. do ano passado a dez. do próximo, fins de semana e **feriados nacionais** (`src/lib/holidays.ts`: fixos, Sexta-feira Santa e Consciência Negra desde 2024; pontos facultativos ficam de fora) e exportação `.ics` do mês, gerada no navegador com o que já está na tela. Quem lidera alguém vê a própria pessoa + a cadeia de gestão e quantos estão em período vencido; os demais, a própria pessoa + os colegas da área, só com datas aprovadas (`getTeamCalendar`).
- **Histórico** (`?aba=historico&status=`): uma linha por pedido/férias e uma de saldo por período (em andamento, a vencer, vencido, em aquisição), com filtros por período e status, detalhes de cada linha (saldo, prazos, quem aprovou, comentários, cancelar quando pode) e exportação CSV (gerada no navegador, células neutralizadas contra fórmulas).

## Garantias no banco (0047)

- RLS por tenant; pedidos e lançamentos só em nome de quem está logado (`requested_by`).
- Ciclo fechado por trigger (`app.vacation_requests_guard`): `pending → approved | rejected | cancelled`, `approved → cancelled`; recusado e cancelado são finais; a decisão gravada não muda; decisão e cancelamento só em nome próprio; pedido nasce em análise (aprovado na hora só o próprio, com `auto_approved`); `pending → approved` só com a etapa final registrada em `vacation_approvals` por quem decide.
- Etapas (`app.vacation_approvals_guard`, 0051): só `INSERT`, em nome próprio, numeradas em ordem, só em pedidos em análise e nunca nas próprias férias. Quem é a pessoa da etapa (hierarquia + nível do cargo) é decidido no serviço.
- Nenhuma parte pendente ou aprovada se sobrepõe a outra da mesma pessoa (checagem serializada por pessoa).
- CHECKs: 1–120 dias (pedido que atravessa períodos; 0053), abono 0–10, `end_date = start_date + days - 1`, ninguém decide as próprias férias, lançamento nasce aprovado.
- Sem `DELETE`: o histórico não se apaga. Auditoria: `vacation.requested` (com `autoApproved` quando nasce aprovado), `vacation.recorded`, `vacation.step_approved` (etapa intermediária, com a próxima pessoa), `vacation.approved`, `vacation.rejected`, `vacation.cancelled`.

## Próximos passos

- E-mail para quem está na vez de aprovar (o sino já avisa).
- Calendário de feriados por empresa/localidade.
- Exportação CSV (`reports.export`) e importação em lote do histórico da planilha.
