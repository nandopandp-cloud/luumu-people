# Controle de férias

Substitui a planilha de controle de férias usada pelos times (aba "Controle de férias", uma linha por pessoa e por ano, e aba "Mapa de férias"). O que a planilha calculava à mão — fim do período aquisitivo, limite para começar, dias faltantes e situação — a plataforma **deriva** da data de admissão e das férias registradas.

Código: regras em `src/lib/vacations.ts` (funções puras, usadas no servidor e no formulário), serviço em `src/server/modules/vacations`, telas em `src/features/vacations`, tabela `vacation_requests` (migrations 0046 e 0047).

## Conceitos (CLT, arts. 129–145)

| Termo | Regra na plataforma |
|---|---|
| Período aquisitivo | cada 12 meses de empresa, contados da admissão (`employee_profiles.hire_date`). Ao completar, a pessoa ganha **30 dias** |
| Período concessivo (prazo) | os 12 meses seguintes. As férias precisam terminar até o último dia dele |
| Último início | o último dia em que dá para começar e ainda tirar todo o saldo dentro do prazo |
| Fracionamento | até **3 partes** por período: uma com **14 dias ou mais**, as outras com **5 ou mais** |
| Abono pecuniário | vender até **10 dias** (1/3) por período, numa única parte |
| Início | de **segunda a quinta-feira** (vedado nos dois dias antes do repouso semanal e no domingo) |
| Antecedência | pedido com pelo menos **30 dias** antes do início |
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

1. **Pedir (colaborador, `/ferias`).** Qualquer pessoa, de qualquer nível hierárquico e contrato, depois de 12 meses de empresa. O botão **Solicitar férias** aparece sempre; quando ainda não dá para pedir, explica o motivo e o que destrava (admissão a informar, data dos 12 meses, próximo período). Quem não tem gestão direta (topo da hierarquia) pede ao **G&G/Administrador**, que decide. O pedido debita o período **mais antigo com saldo** (vencidos primeiro) e nasce **em análise**. O formulário mostra as regras ao vivo (retorno, saldo depois, aviso de "termina depois do prazo").
2. **Decidir (gestão direta).** Quem aprova ou recusa é a gestão **direta atual** da pessoa (`manager_relationships`), com `vacation.approve`. G&G e Administrador (`vacation.manage` na empresa toda) também decidem, para cobrir ausências. A gestão indireta acompanha, mas não decide. Ninguém decide as próprias férias.
3. **Cancelar.** A pessoa cancela o próprio pedido enquanto está em análise; quem decide cancela férias aprovadas antes do início; o G&G cancela a qualquer tempo (correção). Os dias voltam ao saldo.
4. **Lançar (gestão direta ou G&G, `/gestao/ferias/[userId]`).** Para migrar o histórico da planilha ou registrar férias acertadas fora da plataforma: escolhe o período aquisitivo, e o lançamento entra **aprovado** em nome de quem lançou. Só valem datas, saldo e sobreposição (o histórico pode não seguir as regras de pedido). A gestão indireta não lança. Nunca para si.

**Data de admissão.** É a base de tudo, e pode estar **em branco**: na importação real (dez/2026) as datas vieram com a data do cadastro e foram apagadas para a gestão informar a verdadeira. Sem ela, a pessoa aparece como "Sem data de admissão" (filtro e aviso em Gestão → Férias) e não tem períodos. A **gestão direta** informa uma única vez, na tela da pessoa; depois disso só o **G&G/Administrador** corrige (aqui ou na edição do colaborador). Com férias lançadas ou em análise, a data não muda, nem pelo G&G, porque cada lançamento aponta o período aquisitivo da admissão atual: cancele os lançamentos antes. A pessoa não informa a própria. Auditado como `people.updated` (`fields: ["hireDate"]`).

## Quem vê o quê

| Papel | Acesso |
|---|---|
| Todas as pessoas | as próprias férias (`/ferias`) e, no **calendário do time**, as datas das férias **aprovadas** dos colegas da mesma área (lotação atual), inclusive a liderança lotada nela — sem saldo, vencidas, pedidos em análise, abono ou comentários |
| Gestor | as próprias + `vacation.read` na **cadeia de gestão** abaixo dela (TEAM_TREE: liderados diretos e indiretos, em qualquer área — o time é a hierarquia, não a área); `vacation.approve` (decide só a equipe direta) |
| Editor | como qualquer pessoa: papel de conteúdo, sem `vacation.*` (a exceção de dez/2026 foi removida) |
| G&G / People, Administrador | `vacation.read`, `vacation.approve`, `vacation.manage` na empresa toda |

Exemplo: a coordenação vê o próprio time; a gerência vê a coordenação e o time dela; a head vê gerência, coordenação e times — mesmo quando lidera mais de uma área (Produto e Design; Engenharia e Suporte). Ninguém vê a própria gestão nem lideranças do mesmo nível pela gestão de férias.

Gestão (`vacation.approve`) decide, lança o histórico e informa a admissão em branco **somente** de quem tem nela a gestão direta atual.

Fora do escopo, 404. Na gestão (`/gestao/ferias`), quem lidera abre em **Meus times** (a própria pessoa + a cadeia abaixo dela); G&G/Administrador que também lidera alterna para **Empresa toda** (`?escopo=empresa`), e quem tem esse alcance sem liderar ninguém abre direto na empresa. Quem lidera mais de uma área (ex.: Produto e Design; Engenharia e Suporte) vê abas **por área** (`?area=`), com as áreas da lotação atual das pessoas do escopo; indicadores, pessoas, pedidos e mapa seguem a área escolhida. Depois: indicadores (vencidas, a vencer, pedidos em análise, em férias agora), abas **Pessoas** (busca e filtros por situação), **Pedidos em análise** e **Mapa de férias** (ano a ano, aprovadas e em análise).

**Tela do colaborador (`/ferias`).** Cabeçalho com a arte da praia; indicadores (saldo disponível, dias vencidos, próximas férias, aquisitivo atual); o aviso mais urgente (vencidas → "Ver detalhes" abre o histórico já filtrado, a vencer, ou quando completa 12 meses); e três abas por URL, com **Solicitar férias** sempre à direita:

- **Meus períodos** (padrão): o **período atual** (o adquirido mais antigo ainda no prazo com saldo; no primeiro ano, o que está em aquisição) com a linha do tempo início → elegível (12 meses) → vencimento, o **próximo período** (30 dias estimados) e o mês do time.
- **Calendário do time** (`?aba=calendario`): ao passar o mouse (ou focar) numa faixa, um cartão mostra dias, período, dia de retorno (próximo dia útil), andamento e quem sai ao mesmo tempo — e o calendário destaca o período, a coluna do dia (com quantos estão de férias e o feriado) e as sobreposições em laranja; os indicadores "em férias" e "agendadas" filtram as linhas. O mês, com navegação de jan. do ano passado a dez. do próximo, fins de semana e **feriados nacionais** (`src/lib/holidays.ts`: fixos, Sexta-feira Santa e Consciência Negra desde 2024; pontos facultativos ficam de fora) e exportação `.ics` do mês, gerada no navegador com o que já está na tela. Quem lidera alguém vê a própria pessoa + a cadeia de gestão e quantos estão em período vencido; os demais, a própria pessoa + os colegas da área, só com datas aprovadas (`getTeamCalendar`).
- **Histórico** (`?aba=historico&status=`): uma linha por pedido/férias e uma de saldo por período (em andamento, a vencer, vencido, em aquisição), com filtros por período e status, detalhes de cada linha (saldo, prazos, quem aprovou, comentários, cancelar quando pode) e exportação CSV (gerada no navegador, células neutralizadas contra fórmulas).

## Garantias no banco (0047)

- RLS por tenant; pedidos e lançamentos só em nome de quem está logado (`requested_by`).
- Ciclo fechado por trigger (`app.vacation_requests_guard`): `pending → approved | rejected | cancelled`, `approved → cancelled`; recusado e cancelado são finais; a decisão gravada não muda; decisão e cancelamento só em nome próprio.
- Nenhuma parte pendente ou aprovada se sobrepõe a outra da mesma pessoa (checagem serializada por pessoa).
- CHECKs: 1–30 dias, abono 0–10, `end_date = start_date + days - 1`, ninguém decide as próprias férias, lançamento nasce aprovado.
- Sem `DELETE`: o histórico não se apaga. Auditoria: `vacation.requested`, `vacation.recorded`, `vacation.approved`, `vacation.rejected`, `vacation.cancelled`.

## Próximos passos

- Notificar a gestão de um pedido novo e a pessoa da decisão (sino e e-mail).
- Calendário de feriados por empresa/localidade.
- Exportação CSV (`reports.export`) e importação em lote do histórico da planilha.
