import type { PeriodStatus, VacationEntryStatus } from "@/lib/vacations";

type Tone = "purple" | "orange" | "green" | "yellow" | "blue" | "pink" | "red" | "neutral";

/** Situação do período aquisitivo (e da pessoa: a mais urgente entre os períodos). */
export const PERIOD_STATUS: Record<PeriodStatus, { label: string; tone: Tone; hint: string }> = {
  expired: { label: "Vencidas", tone: "red", hint: "O prazo para tirar estas férias terminou." },
  expiring: { label: "A vencer", tone: "orange", hint: "O prazo para começar está chegando." },
  available: { label: "Disponíveis", tone: "blue", hint: "Saldo liberado para pedir." },
  scheduled: { label: "Planejadas", tone: "purple", hint: "Todo o saldo já está agendado." },
  completed: { label: "Concluídas", tone: "green", hint: "Todo o saldo foi gozado." },
  accruing: { label: "Em aquisição", tone: "neutral", hint: "O período de 12 meses ainda está correndo." },
};

export const REQUEST_STATUS: Record<VacationEntryStatus, { label: string; tone: Tone }> = {
  pending: { label: "Em análise", tone: "yellow" },
  approved: { label: "Aprovadas", tone: "green" },
  rejected: { label: "Recusadas", tone: "red" },
  cancelled: { label: "Canceladas", tone: "neutral" },
};

const WEEKDAY = new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "UTC" });
const LONG = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** 2026-03-02 → 02/03/2026. */
export function brDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** 2026-03-02 → 2 de março de 2026. */
export function longDate(iso: string): string {
  return LONG.format(new Date(`${iso}T00:00:00Z`));
}

export function weekdayName(iso: string): string {
  return WEEKDAY.format(new Date(`${iso}T00:00:00Z`));
}

export function dateRange(start: string, end: string): string {
  return `${brDate(start)} a ${brDate(end)}`;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "vence em 12 dias", "venceu há 3 dias", "vence hoje". */
export function deadlineText(daysToDeadline: number): string {
  if (daysToDeadline === 0) return "vence hoje";
  if (daysToDeadline > 0) return `vence em ${plural(daysToDeadline, "dia", "dias")}`;
  return `venceu há ${plural(-daysToDeadline, "dia", "dias")}`;
}
