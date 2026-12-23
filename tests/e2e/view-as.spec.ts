import { expect, test } from "@playwright/test";
import { expectAccessible, gotoHydrated, signIn } from "./helpers";

test.describe("Ver como", () => {
  test("quem tem a concessão navega na visão de outra pessoa, só leitura e sem conversas", async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page, "paula.ribeiro@aurora.example");
    await gotoHydrated(page, "/inicio");
    await page.getByRole("button", { name: "Menu da conta de Paula Ribeiro" }).click();
    await page.getByRole("menuitem", { name: "Ver como outra pessoa" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Ver como" })).toBeVisible();
    await expectAccessible(page);

    await page.getByRole("searchbox", { name: "Buscar pessoa" }).fill("juliana");
    await page.getByRole("button", { name: "Ver como Juliana Mendes" }).click();
    await expect(page).toHaveURL(/\/inicio$/);
    const banner = page.getByRole("region", { name: "Visualização como outra pessoa" });
    await expect(banner).toContainText("Juliana Mendes");
    await expect(banner).toContainText("Somente leitura");
    await expect(page.getByRole("button", { name: "Menu da conta de Juliana Mendes" })).toBeVisible();
    await expectAccessible(page);

    // Papel da Juliana (G&G): a gestão de férias abre na empresa toda.
    await gotoHydrated(page, "/gestao/ferias");
    await expect(page.getByRole("region", { name: "Visualização como outra pessoa" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // Conversas ficam de fora, e nada é gravado em nome da pessoa.
    await gotoHydrated(page, "/conversas");
    await expect(page.getByText("As conversas ficam de fora do modo ver como")).toBeVisible();
    const status = await page.evaluate(async () => (await fetch("/api/v1/me/presence", { method: "POST" })).status);
    expect(status).toBe(403);

    // Trocar de pessoa e sair.
    await page.getByRole("link", { name: "Trocar pessoa" }).click();
    await expect(page.getByText("Vendo agora")).toBeVisible();
    await page.getByRole("searchbox", { name: "Buscar pessoa" }).fill("fernando santos");
    await page.getByRole("button", { name: "Ver como Fernando Santos" }).click();
    await expect(page.getByRole("region", { name: "Visualização como outra pessoa" })).toContainText("Fernando Santos");
    await page.getByRole("button", { name: "Sair da visualização" }).click();
    await expect(page).toHaveURL(/\/ver-como$/);
    await expect(page.getByRole("region", { name: "Visualização como outra pessoa" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Menu da conta de Paula Ribeiro" })).toBeVisible();
  });

  test("sem a concessão, a página não existe", async ({ page }) => {
    await signIn(page, "fernando.santos@aurora.example");
    await gotoHydrated(page, "/inicio");
    await page.getByRole("button", { name: /^Menu da conta de / }).click();
    await expect(page.getByRole("menuitem", { name: "Ver como outra pessoa" })).toHaveCount(0);
    // Com streaming, o status já saiu como 200; o conteúdo é o "não encontrado".
    await page.goto("/ver-como");
    await expect(page.getByText("Não encontramos esta página")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Ver como / })).toHaveCount(0);
  });
});
