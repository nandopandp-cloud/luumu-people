import { addDays, addYears, type AcquisitionPeriod } from "@/lib/vacations";

/**
 * "Período atual" da área do colaborador: o período adquirido mais antigo que ainda está no
 * prazo e não foi todo usado; sem nenhum, o que está em aquisição (primeiro ano de casa).
 */
export function currentPeriod(periods: AcquisitionPeriod[]): AcquisitionPeriod | null {
  return periods.find((p) => p.status === "available" || p.status === "expiring" || p.status === "scheduled") ?? periods.find((p) => p.status === "accruing") ?? null;
}

/**
 * O próximo período depois do atual: o que está em aquisição ou, se o atual já é ele, o
 * seguinte (estimado: começa no dia em que o atual completa 12 meses).
 */
export function nextPeriod(periods: AcquisitionPeriod[], current: AcquisitionPeriod | null): { start: string; end: string; acquiredOn: string } | null {
  if (!current) return null;
  const accruing = periods.find((p) => p.status === "accruing");
  if (accruing && accruing.start !== current.start) return { start: accruing.start, end: accruing.end, acquiredOn: accruing.acquiredOn };
  const start = current.acquiredOn;
  const end = addDays(addYears(start, 1), -1);
  return { start, end, acquiredOn: addDays(end, 1) };
}

/** Dias de férias que venceram sem ser tirados. */
export const expiredDays = (periods: AcquisitionPeriod[]) => periods.filter((p) => p.status === "expired").reduce((sum, p) => sum + p.remainingDays, 0);
