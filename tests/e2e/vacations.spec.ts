import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, gotoHydrated, signIn } from "./helpers";

const todayBR = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monday = (iso: string) => addDays(iso, (8 - new Date(`${iso}T00:00:00Z`).getUTCDay()) % 7);
const br = (iso: string) => iso.split("-").reverse().join("/");

/** Digita a data no campo (o calendário continua disponível pelo ícone). */
async function pickDate(page: Page, label: string, iso: string) {
  const dialog = page.getByRole("dialog", { name: "Solicitar férias" });
  await dialog.getByLabel(label, { exact: true }).fill(br(iso));
}

test.describe("Férias", () => {
  test("colaborador acompanha o saldo e pede férias; a gestão direta aprova", async ({ page }) => {
    test.setTimeout(180_000);
    const start = monday(addDays(todayBR(), 45));

    await signIn(page, "fernando.santos@aurora.example");
    await gotoHydrated(page, "/ferias");
    await expect(page.getByRole("heading", { level: 1, name: "Férias" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Resumo das férias" }).getByText("15 dias")).toBeVisible();
    await expect(page.getByRole("link", { name: "Meus períodos" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("Você já pode solicitar suas férias.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Próximo período" })).toBeVisible();
    // Mês do time: a própria pessoa e os colegas de Growth (só datas aprovadas, sem saldo).
    await expect(page.getByRole("heading", { name: "Férias da equipe" })).toBeVisible();
    await expect(page.getByRole("list", { name: /^Férias do time em / }).getByText(/^Você/)).toBeVisible();
    await expectAccessible(page);

    await page.getByRole("link", { name: "Calendário do time" }).click();
    await expect(page.getByRole("heading", { name: "Calendário do time" })).toBeVisible();
    await expect(page.getByText(/em período vencido/)).toHaveCount(0);
    const month = page.getByRole("combobox", { name: "Mês do calendário" });
    const before = await month.inputValue();
    await page.getByRole("button", { name: "Próximo mês" }).click();
    await expect(month).not.toHaveValue(before);
    await expectAccessible(page);

    await page.getByRole("link", { name: "Histórico" }).click();
    await expect(page.getByRole("heading", { name: "Histórico de férias" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Período atual" })).toBeVisible();
    await expectAccessible(page);

    await page.getByRole("button", { name: "Solicitar férias" }).click();
    const dialog = page.getByRole("dialog", { name: "Solicitar férias" });
    await pickDate(page, "Primeiro dia", start);
    // 15 dias a partir de uma segunda terminam numa segunda: o retorno é na terça.
    await expect(dialog.getByText(/Retorno na terça-feira/)).toBeVisible();
    // Regra da CLT ao vivo: mais dias que o saldo bloqueia o envio.
    await dialog.getByLabel("Dias de descanso", { exact: true }).fill("25");
    await expect(dialog.getByText(/saldo disponível é de 15 dias/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Enviar pedido" })).toBeDisabled();
    await dialog.getByLabel("Dias de descanso", { exact: true }).fill("15");
    await dialog.getByLabel("Mensagem para a gestão (opcional)", { exact: true }).fill("Viagem com a família.");
    await expect(dialog.getByRole("button", { name: "Enviar pedido" })).toBeEnabled();
    await page.waitForTimeout(400); // fim da transição de cor do botão (o axe mede o contraste)
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Pedido enviado para Carla Mendes!").first()).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: br(start) });
    await expect(row.getByText("Em análise")).toBeVisible();
    await row.getByRole("button", { name: /^Opções de férias/ }).click();
    await page.getByRole("menuitem", { name: "Ver detalhes" }).click();
    const details = page.getByRole("dialog", { name: new RegExp(`^Férias de ${br(start)}`) });
    await expect(details.getByText("“Viagem com a família.”")).toBeVisible();
    await expect(details.getByRole("button", { name: /Cancelar férias/ })).toBeVisible();
    await details.getByRole("button", { name: "Fechar", exact: true }).last().click();
    await expect(details).toBeHidden();

    await page.context().clearCookies();
    await signIn(page, "carla.mendes@aurora.example");
    await gotoHydrated(page, "/gestao/ferias");
    await expect(page.getByRole("heading", { level: 1, name: "Férias" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Indicadores de férias" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "Helena Duarte" }).getByText("Vencidas")).toBeVisible();
    // As próprias férias junto com as do time (Growth e Plataforma, pela hierarquia).
    await expect(page.getByRole("row").filter({ hasText: "Carla Mendes" }).getByText("Você")).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "Lucas Ferreira" })).toBeVisible();
    // Lidera mais de uma área: abas por área (Growth, Plataforma e a própria, Produto).
    await page.getByRole("link", { name: /^Growth \(\d+\)$/ }).click();
    await expect(page.getByRole("row").filter({ hasText: "Lucas Ferreira" })).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: "Gabriel Rocha" })).toBeVisible();
    await page.getByRole("link", { name: "Todas as áreas" }).click();
    await expect(page.getByRole("row").filter({ hasText: "Lucas Ferreira" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Todas as áreas" })).toHaveAttribute("aria-current", "page");
    await page.waitForTimeout(400); // fim da transição de cor das abas (o axe mede o contraste)
    await expectAccessible(page);

    await page.getByRole("link", { name: /Pedidos em análise/ }).click();
    await expect(page.getByRole("heading", { name: "Pedidos em análise" })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: new RegExp(`Aprovar férias Fernando Santos: ${br(start)}`) }).click();
    const approve = page.getByRole("dialog", { name: "Aprovar férias" });
    await approve.getByLabel("Mensagem (opcional)", { exact: true }).fill("Boas férias!");
    await approve.getByRole("button", { name: "Aprovar" }).click();
    await expect(approve).toBeHidden();
    await expect(page.getByText("Férias aprovadas!").first()).toBeVisible();
    await expect(page.getByRole("button", { name: new RegExp(`Aprovar férias Fernando Santos: ${br(start)}`) })).toHaveCount(0);

    // Na área de colaborador, quem lidera vê o time pela hierarquia e quantos têm férias vencidas.
    await gotoHydrated(page, "/ferias?aba=calendario");
    await expect(page.getByText(/^\d+ em período vencido$/)).toBeVisible();
    await expect(page.getByRole("list", { name: /^Férias do time em / }).getByRole("listitem").filter({ hasText: "Lucas Ferreira" })).toBeVisible();
    await expectAccessible(page);

    await gotoHydrated(page, "/gestao/ferias");
    await page.getByRole("link", { name: "Mapa de férias" }).click();
    // Abre no calendário do mês, com navegação, busca e os pedidos em análise.
    await expect(page.getByRole("heading", { name: "Mapa de férias", exact: true })).toBeVisible();
    const mapMonth = page.getByRole("combobox", { name: "Mês do calendário" });
    await mapMonth.selectOption(start.slice(0, 7));
    const mapRows = page.getByRole("list", { name: /^Férias do time em / }).getByRole("listitem");
    await expect(mapRows.filter({ hasText: "Fernando Santos" }).getByRole("button", { name: new RegExp(`férias de ${br(start)}`) })).toBeVisible();
    await page.getByRole("button", { name: "Próximo mês" }).click();
    await expect(mapMonth).not.toHaveValue(start.slice(0, 7));
    await page.getByRole("searchbox", { name: "Buscar pessoa no mapa" }).fill("Lucas");
    await expect(mapRows).toHaveCount(1);
    await expect(mapRows.filter({ hasText: "Lucas Ferreira" })).toBeVisible();
    await page.waitForTimeout(400); // fim das transições de cor (o axe mede o contraste)
    await expectAccessible(page);

    await page.getByRole("link", { name: "Ano inteiro" }).click();
    await expect(page.getByRole("heading", { name: /^Mapa de férias de \d{4}$/ })).toBeVisible();
    // O mesmo cartão do calendário do time ao passar o mouse numa faixa do mapa.
    await page.getByRole("list", { name: /^Férias por pessoa em / }).getByRole("button").first().hover();
    await expect(page.getByRole("tooltip")).toContainText(/dias? de férias/);
    await page.mouse.move(0, 0);
    await expectAccessible(page);

    await gotoHydrated(page, "/gestao/ferias");
    await page.getByRole("link", { name: "Ver férias de Helena Duarte" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Helena Duarte" })).toBeVisible();
    await expect(page.getByText(/de férias vencidos/)).toBeVisible();
    // A gestão direta lança o histórico de quem lidera; a admissão já informada, só o G&G corrige.
    await expect(page.getByRole("button", { name: "Lançar férias" })).toBeVisible();
    await expect(page.getByRole("button", { name: /admissão/ })).toHaveCount(0);
    await expectAccessible(page);
  });

  test("analista: a coordenação aprova primeiro e o pedido sobe para a diretoria", async ({ page }) => {
    test.setTimeout(180_000);
    const start = monday(addDays(todayBR(), 60));

    await signIn(page, "otavio.ferraz@aurora.example");
    await gotoHydrated(page, "/ferias");
    await page.getByRole("button", { name: "Solicitar férias" }).click();
    const dialog = page.getByRole("dialog", { name: "Solicitar férias" });
    await expect(dialog.getByText("Vanessa Correia aprova primeiro; depois, Fábio Monteiro.")).toBeVisible();
    await pickDate(page, "Primeiro dia", start);
    await dialog.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Pedido enviado para Vanessa Correia!").first()).toBeVisible();

    await page.context().clearCookies();
    await signIn(page, "vanessa.correia@aurora.example");
    // O sino avisa que o pedido está na vez dela.
    await gotoHydrated(page, "/notificacoes");
    await expect(page.getByText("Férias aguardando sua aprovação").first()).toBeVisible();
    await expectAccessible(page);
    await gotoHydrated(page, "/gestao/ferias?aba=solicitacoes");
    const mine = page.getByRole("listitem").filter({ hasText: "Otávio Ferraz" }).filter({ hasText: br(start) });
    await expect(mine.getByText("Na sua vez")).toBeVisible();
    await expect(mine.getByText("Depois: Fábio Monteiro")).toBeVisible();
    await expectAccessible(page);
    await mine.getByRole("button", { name: /^Aprovar férias Otávio Ferraz/ }).click();
    const step = page.getByRole("dialog", { name: "Aprovar etapa" });
    await expect(step.getByText("Depois da sua aprovação, o pedido segue para Fábio Monteiro.")).toBeVisible();
    await step.getByRole("button", { name: "Aprovar" }).click();
    await expect(step).toBeHidden();
    await expect(page.getByText("Etapa aprovada! Agora segue para Fábio Monteiro.").first()).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Otávio Ferraz" }).filter({ hasText: br(start) }).getByText("Aguardando Fábio Monteiro")).toBeVisible();

    await page.context().clearCookies();
    await signIn(page, "fabio.monteiro@aurora.example");
    await gotoHydrated(page, "/gestao/ferias?aba=solicitacoes");
    const director = page.getByRole("listitem").filter({ hasText: "Otávio Ferraz" }).filter({ hasText: br(start) });
    await expect(director.getByText("Vanessa Correia aprovou")).toBeVisible();
    await director.getByRole("button", { name: /^Aprovar férias Otávio Ferraz/ }).click();
    const final = page.getByRole("dialog", { name: "Aprovar férias" });
    await final.getByRole("button", { name: "Aprovar" }).click();
    await expect(final).toBeHidden();
    await expect(page.getByText("Férias aprovadas!").first()).toBeVisible();
  });

  test("férias vencidas: aviso no topo e o histórico já filtrado", async ({ page }) => {
    await signIn(page, "helena.duarte@aurora.example");
    await gotoHydrated(page, "/ferias");
    await expect(page.getByRole("alert").getByText(/^Você tem \d+ dias? de férias vencidos$/)).toBeVisible();
    await page.getByRole("link", { name: "Ver detalhes" }).click();
    await expect(page.getByRole("heading", { name: "Histórico de férias" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("vencido");
    await expect(page.getByRole("cell", { name: "Férias não usufruídas" }).first()).toBeVisible();
    await expect(page.getByRole("cell", { name: "Concluído" })).toHaveCount(0);
    await expectAccessible(page);
  });

  test("colaborador sem papel de gestão não acessa o controle da equipe", async ({ page }) => {
    // Tatiane não tem papel extra (nem o Editor acessa a gestão de férias).
    await signIn(page, "tatiane.rocha@aurora.example");
    await gotoHydrated(page, "/gestao/ferias");
    await expect(page.getByText("Esta área não está disponível para você")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Férias", level: 1 })).toHaveCount(0);
  });
});
