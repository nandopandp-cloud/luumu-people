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
    await expect(page.getByRole("heading", { level: 1, name: "Minhas férias" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Períodos aquisitivos" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Histórico de férias" })).toBeVisible();
    await expect(page.getByText("Carla Mendes, sua gestão direta.")).toBeVisible();
    // Mapa da área: só as datas aprovadas dos colegas de Growth (sem saldo nem pedidos).
    await expect(page.getByRole("heading", { name: /^Férias da área Growth em \d{4}$/ })).toBeVisible();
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
    await expect(page.getByText("Pedido enviado para aprovação!").first()).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: br(start) });
    await expect(row.getByText("Em análise")).toBeVisible();
    await expect(row.getByText("Aguardando a gestão")).toBeVisible();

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

    await page.getByRole("link", { name: "Mapa de férias" }).click();
    await expect(page.getByRole("heading", { name: /^Mapa de férias de \d{4}$/ })).toBeVisible();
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

  test("colaborador sem papel de gestão não acessa o controle da equipe", async ({ page }) => {
    // Tatiane não tem papel extra (nem o Editor acessa a gestão de férias).
    await signIn(page, "tatiane.rocha@aurora.example");
    await gotoHydrated(page, "/gestao/ferias");
    await expect(page.getByText("Esta área não está disponível para você")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Férias", level: 1 })).toHaveCount(0);
  });
});
