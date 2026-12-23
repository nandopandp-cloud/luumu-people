"use client";

import { CalendarDays, CalendarX2, ChevronLeft, ChevronRight, Download, TreePalm, UsersRound } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import { Avatar } from "@/design-system/components/avatar";
import { Button, IconButton } from "@/design-system/components/button";
import { EmptyState } from "@/design-system/components/empty-state";
import { Select } from "@/design-system/components/select";
import { cn } from "@/design-system/cn";
import { nationalHolidays } from "@/lib/holidays";
import { brDate, plural } from "./labels";

export type CalendarMember = { id: string; name: string; image: string | null; position: string | null; isSelf: boolean };
export type CalendarEntry = { id: string; userId: string; startDate: string; endDate: string; days: number };

const MONTH_NAME = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });
const NAME_COL = 216;

const monthLabel = (month: string) => {
  const name = MONTH_NAME.format(new Date(`${month}-01T00:00:00Z`));
  return `${name[0]!.toUpperCase()}${name.slice(1)} de ${month.slice(0, 4)}`;
};
const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const shift = (month: string, n: number) => {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const icsDate = (iso: string) => iso.replaceAll("-", "");
const icsText = (text: string) => text.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

/** Arquivo .ics com as férias do mês (importa no Google Agenda, Outlook…). */
function downloadIcs(month: string, entries: CalendarEntry[], names: Map<string, string>) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const events = entries.map((e) => {
    const end = new Date(Date.parse(`${e.endDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    return ["BEGIN:VEVENT", `UID:${e.id}@luumu-people`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${icsDate(e.startDate)}`, `DTEND;VALUE=DATE:${icsDate(end)}`, `SUMMARY:${icsText(`Férias — ${names.get(e.userId) ?? ""}`)}`, "TRANSP:TRANSPARENT", "END:VEVENT"].join("\r\n");
  });
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Luumu People//Férias//PT-BR", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
  const url = URL.createObjectURL(new Blob([body], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `ferias-do-time-${month}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

function Legend({ compact }: { compact: boolean }) {
  return (
    <ul aria-label="Legenda" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-body-sm text-neutral-700">
      <li className="flex items-center gap-2">
        <span aria-hidden className="size-4 rounded bg-purple-500" /> {compact ? "Férias do time" : "Férias"}
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className="size-4 rounded bg-purple-100" /> Feriado
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className="size-4 rounded bg-[repeating-linear-gradient(135deg,var(--color-purple-100)_0_3px,transparent_3px_6px)] ring-1 ring-purple-100" /> Fim de semana
      </li>
    </ul>
  );
}

function Chip({ icon: Icon, children, className }: { icon: typeof UsersRound; children: React.ReactNode; className: string }) {
  return (
    <li className={cn("inline-flex h-11 items-center gap-2.5 rounded-xl px-5 text-body-sm font-semibold", className)}>
      <Icon aria-hidden className="size-5" />
      {children}
    </li>
  );
}

/**
 * Calendário mensal de férias do time: uma linha por pessoa e uma faixa por parte de férias
 * aprovada, com fins de semana e feriados nacionais marcados. `full` (aba Calendário do time)
 * mostra os indicadores do mês e a exportação; `compact` fica em Meus períodos.
 */
export function TeamCalendar({
  members,
  entries,
  today,
  variant,
  expired,
  orgUnit,
}: {
  members: CalendarMember[];
  entries: CalendarEntry[];
  today: string;
  variant: "compact" | "full";
  /** Pessoas do time com férias vencidas: só para quem lidera (null para colegas). */
  expired: number | null;
  /** Área dos colegas (visão de quem não lidera). */
  orgUnit: string | null;
}) {
  const full = variant === "full";
  const current = today.slice(0, 7);
  const first = `${Number(current.slice(0, 4)) - 1}-01`;
  const last = `${Number(current.slice(0, 4)) + 1}-12`;
  const [month, setMonth] = useState(current);
  const months = useMemo(() => {
    const list: string[] = [];
    for (let m = first; m <= last; m = shift(m, 1)) list.push(m);
    return list;
  }, [first, last]);

  const n = daysIn(month);
  const from = `${month}-01`;
  const to = `${month}-${String(n).padStart(2, "0")}`;
  const holidays = nationalHolidays(Number(month.slice(0, 4)));
  const days = Array.from({ length: n }, (_, i) => {
    const iso = `${month}-${String(i + 1).padStart(2, "0")}`;
    const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay();
    return { iso, label: String(i + 1).padStart(2, "0"), weekend: weekday === 0 || weekday === 6, holiday: holidays.get(iso) ?? null };
  });
  const inMonth = entries.filter((e) => e.startDate <= to && e.endDate >= from);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const away = new Set(inMonth.map((e) => e.userId));
  const scheduled = new Set(inMonth.filter((e) => e.startDate > today).map((e) => e.userId));
  const monthName = MONTH_NAME.format(new Date(`${month}-01T00:00:00Z`));
  const grid: CSSProperties = { gridTemplateColumns: `${NAME_COL}px repeat(${n}, minmax(0, 1fr))` };

  return (
    <section aria-labelledby={`calendario-${variant}`} className="card p-5 sm:p-6">
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 lg:flex-1">
          <h2 id={`calendario-${variant}`} className="text-h2 font-bold tracking-[-0.01em] text-neutral-900">
            {full ? "Calendário do time" : "Férias da equipe"}
          </h2>
          <p className="mt-0.5 text-body-sm text-neutral-700">
            {full ? "Acompanhe as férias da sua equipe, evite sobreposições e planeje entregas." : "Visualize os períodos de férias do seu time e planeje melhor as demandas."}
            {orgUnit ? ` Você vê as férias aprovadas dos colegas da área ${orgUnit}.` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2 lg:shrink-0">
          <IconButton label="Mês anterior" className="size-11 rounded-xl" disabled={month <= first} onClick={() => setMonth(shift(month, -1))}>
            <ChevronLeft />
          </IconButton>
          <div className="min-w-0 flex-1 lg:w-60 lg:flex-none">
          <Select aria-label="Mês do calendário" leading={<CalendarDays />} className="w-full rounded-xl font-semibold" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </Select>
          </div>
          <IconButton label="Próximo mês" className="size-11 rounded-xl" disabled={month >= last} onClick={() => setMonth(shift(month, 1))}>
            <ChevronRight />
          </IconButton>
        </div>
      </div>

      {full ? (
        <ul aria-label={`Resumo de ${monthLabel(month)}`} className="mb-5 flex flex-wrap gap-3">
          <Chip icon={UsersRound} className="border border-line bg-white text-neutral-800">
            {plural(members.length, "colaborador", "colaboradores")}
          </Chip>
          <Chip icon={CalendarDays} className="bg-purple-50 text-purple-700">
            {away.size} em férias
          </Chip>
          <Chip icon={CalendarDays} className="bg-blue-50 text-blue-700">
            {plural(scheduled.size, "agendada", "agendadas")}
          </Chip>
          {expired !== null ? (
            <Chip icon={CalendarX2} className="bg-red-50 text-red-700">
              {expired} em período vencido
            </Chip>
          ) : null}
        </ul>
      ) : null}

      {members.length === 0 ? (
        <EmptyState compact title="Nenhum colega na sua área" description="Quando sua lotação tiver colegas, as férias deles aparecem aqui." />
      ) : (
        <div className="-mx-5 overflow-x-auto px-5 sm:-mx-6 sm:px-6">
          <div className="relative min-w-[920px]">
            {/* Colunas dos dias: fins de semana listrados, feriados preenchidos e as linhas da grade. */}
            <div aria-hidden className="pointer-events-none absolute bottom-0 right-0 grid" style={{ left: NAME_COL, top: full ? 30 : 0, gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
              {days.map((d) => (
                <span
                  key={d.iso}
                  className={cn(
                    "border-l border-line/70",
                    d.holiday ? "bg-purple-100/80" : d.weekend ? "bg-[repeating-linear-gradient(135deg,var(--color-purple-50)_0_4px,transparent_4px_8px)]" : "",
                  )}
                />
              ))}
            </div>

            {full ? (
              <div aria-hidden className="relative grid pb-2" style={grid}>
                <span />
                <span className="pl-1.5 text-body-sm font-bold text-neutral-900" style={{ gridColumn: `2 / span ${n}` }}>
                  {monthLabel(month)}
                </span>
              </div>
            ) : null}
            <div aria-hidden className="relative grid items-end border-b border-line pb-3" style={grid}>
              {full ? (
                <span className="pr-3">
                  <span className="block text-body-sm font-bold text-neutral-900">Colaborador</span>
                  <span className="block text-caption text-neutral-600">Equipe / Cargo</span>
                </span>
              ) : (
                <span className="text-caption font-semibold uppercase tracking-wide text-neutral-700">Colaborador</span>
              )}
              {days.map((d) => (
                <span key={d.iso} className="text-center">
                  <span
                    title={d.holiday ?? undefined}
                    className={cn("inline-flex size-6 items-center justify-center rounded-full text-caption font-semibold tabular-nums text-neutral-800", d.iso === today && "bg-purple-500 text-white")}
                  >
                    {d.label}
                  </span>
                </span>
              ))}
            </div>

            <ul aria-label={`Férias do time em ${monthLabel(month)}`} className="relative">
              {members.map((m) => {
                const mine = inMonth.filter((e) => e.userId === m.id);
                return (
                  <li key={m.id} className="grid items-center border-b border-line py-2.5 last:border-b-0" style={grid}>
                    <span className="flex min-w-0 items-center gap-3 pr-3">
                      <Avatar name={m.name} src={m.image} />
                      <span className="min-w-0">
                        <span className="block truncate text-body-sm font-bold text-neutral-900">{m.name}</span>
                        <span className="block truncate text-caption text-neutral-700">
                          {m.isSelf ? <span className="font-semibold text-purple-600">Você{m.position ? " · " : ""}</span> : null}
                          {m.position}
                        </span>
                      </span>
                    </span>
                    <span className="relative h-8" style={{ gridColumn: `2 / span ${n}` }}>
                      {mine.length === 0 ? <span className="sr-only">Sem férias em {monthName}</span> : null}
                      {mine.map((e) => {
                        const start = e.startDate < from ? 0 : Number(e.startDate.slice(8, 10)) - 1;
                        const end = e.endDate > to ? n - 1 : Number(e.endDate.slice(8, 10)) - 1;
                        const span = end - start + 1;
                        const label = `${m.name}: férias de ${brDate(e.startDate)} a ${brDate(e.endDate)} (${plural(e.days, "dia", "dias")})`;
                        return (
                          <span
                            key={e.id}
                            title={label}
                            className={cn(
                              "absolute inset-y-0 flex items-center gap-1.5 overflow-hidden bg-purple-100 px-3 text-caption font-semibold text-purple-700 ring-1 ring-purple-200/60",
                              e.startDate < from ? "rounded-l-none pl-2" : "rounded-l-full",
                              e.endDate > to ? "rounded-r-none" : "rounded-r-full",
                            )}
                            style={{ left: `calc(${(start / n) * 100}% + 3px)`, width: `calc(${(span / n) * 100}% - 6px)` }}
                          >
                            <TreePalm aria-hidden className="size-4 shrink-0" />
                            {span >= 3 ? <span aria-hidden className="truncate">{full && span >= 6 ? `Férias (${ddmm(e.startDate)} – ${ddmm(e.endDate)})` : "Férias"}</span> : null}
                            <span className="sr-only">{label}</span>
                          </span>
                        );
                      })}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <Legend compact={!full} />
        {full ? (
          <Button variant="ghost" disabled={inMonth.length === 0} onClick={() => downloadIcs(month, inMonth, names)}>
            <Download aria-hidden /> Exportar calendário
          </Button>
        ) : (
          <p className="text-body-sm text-neutral-700">
            {away.size === 0 ? `Ninguém de férias em ${monthName}` : `${plural(away.size, "colaborador", "colaboradores")} de férias em ${monthName}`}
          </p>
        )}
      </div>
    </section>
  );
}
