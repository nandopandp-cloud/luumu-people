import { describe, expect, it } from "vitest";
import { easterSunday, nationalHolidays } from "@/lib/holidays";

describe("feriados nacionais", () => {
  it("calcula a Páscoa e a Sexta-feira Santa", () => {
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    expect(nationalHolidays(2026).get("2026-04-03")).toBe("Sexta-feira Santa");
  });

  it("lista os fixos em ordem e a Consciência Negra só a partir de 2024", () => {
    const y2026 = [...nationalHolidays(2026).keys()];
    expect(y2026).toEqual([...y2026].sort());
    expect(y2026).toHaveLength(10);
    expect(nationalHolidays(2026).get("2026-11-20")).toMatch(/Consciência Negra/);
    expect(nationalHolidays(2023).has("2023-11-20")).toBe(false);
    // Carnaval e Corpus Christi são pontos facultativos: fora da lista.
    expect(nationalHolidays(2026).has("2026-02-17")).toBe(false);
    expect(nationalHolidays(2026).has("2026-06-04")).toBe(false);
  });
});
