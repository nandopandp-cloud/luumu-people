/**
 * Feriados nacionais do Brasil (Lei 662/1949 e alterações, Lei 6.802/1980 e Lei 14.759/2023),
 * usados para marcar o calendário de férias. Pontos facultativos (Carnaval, Corpus Christi) e
 * feriados estaduais ou municipais ficam de fora.
 */

const FIXED: [monthDay: string, name: string][] = [
  ["01-01", "Confraternização Universal"],
  ["04-21", "Tiradentes"],
  ["05-01", "Dia do Trabalho"],
  ["09-07", "Independência do Brasil"],
  ["10-12", "Nossa Senhora Aparecida"],
  ["11-02", "Finados"],
  ["11-15", "Proclamação da República"],
  ["12-25", "Natal"],
];

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Feriados nacionais do ano: data ISO → nome. */
export function nationalHolidays(year: number): Map<string, string> {
  const holidays = new Map<string, string>(FIXED.map(([md, name]) => [`${year}-${md}`, name]));
  const easter = Date.parse(`${easterSunday(year)}T00:00:00Z`);
  holidays.set(new Date(easter - 2 * 86_400_000).toISOString().slice(0, 10), "Sexta-feira Santa");
  // Dia Nacional de Zumbi e da Consciência Negra: feriado nacional desde 2024 (Lei 14.759/2023).
  if (year >= 2024) holidays.set(`${year}-11-20`, "Dia Nacional de Zumbi e da Consciência Negra");
  return new Map([...holidays].sort(([a], [b]) => a.localeCompare(b)));
}
