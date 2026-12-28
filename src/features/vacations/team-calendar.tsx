"use client";

import { ArrowRight, CalendarDays, CalendarX2, ChevronLeft, ChevronRight, ClipboardList, Download, LogIn, Search, TreePalm, UsersRound } from "lucide-react";
import { useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Avatar } from "@/design-system/components/avatar";
import { Badge } from "@/design-system/components/badge";
import { Button, IconButton } from "@/design-system/components/button";
import { EmptyState } from "@/design-system/components/empty-state";
import { Input } from "@/design-system/components/field";
import { Select } from "@/design-system/components/select";
import { RichTooltip, TooltipGroup } from "@/design-system/components/tooltip";
import { cn } from "@/design-system/cn";
import { nationalHolidays } from "@/lib/holidays";
import { addDays, daysBetween } from "@/lib/vacations";
import { brDate, plural } from "./labels";

export type CalendarMember = { id: string; name: string; image: string | null; position: string | null; isSelf: boolean };
export type CalendarEntry = { id: string; userId: string; startDate: string; endDate: string; days: number; /** Pedido ainda em análise (só na gestão). */ pending?: boolean };

const MONTH_NAME = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });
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
const normalize = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const weekday = (iso: string) => WEEKDAY.format(new Date(`${iso}T00:00:00Z`)).replace(".", "");
const isWeekend = (iso: string) => [0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
const overlaps = (a: CalendarEntry, b: CalendarEntry) => a.startDate <= b.endDate && b.startDate <= a.endDate;

/** Primeiro dia útil depois das férias (pula fins de semana e feriados nacionais). */
function returnDay(endDate: string) {
  let day = addDays(endDate, 1);
  while (isWeekend(day) || nationalHolidays(Number(day.slice(0, 4))).has(day)) day = addDays(day, 1);
  return day;
}

const icsDate = (iso: string) => iso.replaceAll("-", "");
const icsText = (text: string) => text.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

/** Arquivo .ics com as férias do mês (importa no Google Agenda, Outlook…). */
function downloadIcs(month: string, entries: CalendarEntry[], names: Map<string, string>) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const events = entries.map((e) =>
    ["BEGIN:VEVENT", `UID:${e.id}@luumu-people`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${icsDate(e.startDate)}`, `DTEND;VALUE=DATE:${icsDate(addDays(e.endDate, 1))}`, `SUMMARY:${icsText(`Férias — ${names.get(e.userId) ?? ""}`)}`, "TRANSP:TRANSPARENT", "END:VEVENT"].join("\r\n"),
  );
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Luumu People//Férias//PT-BR", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
  const url = URL.createObjectURL(new Blob([body], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `ferias-do-time-${month}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

type Highlight = "vacation" | "pending" | "holiday" | "weekend" | null;

/**
 * Cartão da faixa: quem, quantos dias, período, retorno, andamento e quem sai junto.
 * Também usado no mapa anual da gestão, onde `pending` marca o pedido ainda em análise.
 */
export function EntryCard({ entry, member, together, today, pending = false }: { entry: CalendarEntry; member: CalendarMember; together: string[]; today: string; pending?: boolean }) {
  const ongoing = entry.startDate <= today && today <= entry.endDate;
  const upcoming = entry.startDate > today;
  const total = daysBetween(entry.startDate, entry.endDate) + 1;
  const elapsed = ongoing ? daysBetween(entry.startDate, today) + 1 : 0;
  const back = returnDay(entry.endDate);
  return (
    <div>
      <div className="flex items-center gap-3">
        <Avatar name={member.name} src={member.image} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-semibold text-neutral-900">{member.isSelf ? `${member.name} (você)` : member.name}</p>
          {member.position ? <p className="truncate text-caption text-neutral-600">{member.position}</p> : null}
        </div>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="text-neutral-700">
          <span className="text-h2 font-bold leading-none tracking-[-0.02em] text-purple-600">{entry.days}</span> {entry.days === 1 ? "dia" : "dias"} de férias
        </p>
        {pending ? <Badge tone="orange">Em análise</Badge> : <Badge tone={ongoing ? "purple" : upcoming ? "blue" : "green"}>{ongoing ? "Em férias agora" : upcoming ? "Agendada" : "Concluída"}</Badge>}
      </div>
      <dl className="mt-3 space-y-2 rounded-lg bg-neutral-50 p-3 text-caption">
        <div className="flex items-center gap-2">
          <dt className="flex w-16 shrink-0 items-center gap-1.5 text-neutral-600">
            <CalendarDays aria-hidden className="size-3.5" /> Período
          </dt>
          <dd className="flex items-center gap-1.5 whitespace-nowrap font-semibold text-neutral-900">
            {weekday(entry.startDate)}, {ddmm(entry.startDate)} <ArrowRight aria-hidden className="size-3 text-neutral-500" /> {weekday(entry.endDate)}, {brDate(entry.endDate)}
          </dd>
        </div>
        <div className="flex items-center gap-2">
          <dt className="flex w-16 shrink-0 items-center gap-1.5 text-neutral-600">
            <LogIn aria-hidden className="size-3.5" /> Retorno
          </dt>
          <dd className="font-semibold text-neutral-900">
            {weekday(back)}, {brDate(back)}
          </dd>
        </div>
      </dl>
      {ongoing && !pending ? (
        <div className="mt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-purple-100">
            <div className="h-full origin-left animate-grow-x rounded-full bg-purple-500" style={{ width: `${(elapsed / total) * 100}%` }} />
          </div>
          <p className="mt-1.5 text-caption text-neutral-600">
            Dia {elapsed} de {total} · {total - elapsed === 0 ? "último dia" : `faltam ${plural(total - elapsed, "dia", "dias")}`}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-caption text-neutral-600">
          {pending && !upcoming ? "Aguardando aprovação" : upcoming ? `Começa ${daysBetween(today, entry.startDate) === 1 ? "amanhã" : `em ${plural(daysBetween(today, entry.startDate), "dia", "dias")}`}` : `Terminou há ${plural(daysBetween(entry.endDate, today), "dia", "dias")}`}
        </p>
      )}
      {together.length ? (
        <p className="mt-3 rounded-lg bg-orange-50 px-3 py-2 text-caption text-orange-700">
          <span className="font-semibold">Ao mesmo tempo:</span> {together.length > 2 ? `${together.slice(0, 2).join(", ")} e mais ${together.length - 2}` : together.join(" e ")}
        </p>
      ) : null}
    </div>
  );
}

function Legend({ compact, showPending, onHighlight }: { compact: boolean; showPending: boolean; onHighlight: (h: Highlight) => void }) {
  const items: { key: Exclude<Highlight, null>; label: string; swatch: string }[] = [
    { key: "vacation", label: compact ? "Férias do time" : "Férias", swatch: "bg-purple-500" },
    ...(showPending ? [{ key: "pending" as const, label: "Em análise", swatch: "border-2 border-dashed border-orange-500 bg-yellow-100" }] : []),
    { key: "holiday", label: "Feriado", swatch: "bg-purple-100" },
    { key: "weekend", label: "Fim de semana", swatch: "bg-[repeating-linear-gradient(135deg,var(--color-purple-100)_0_3px,transparent_3px_6px)] ring-1 ring-purple-100" },
  ];
  return (
    <ul aria-label="Legenda" className="flex flex-wrap items-center gap-x-2 gap-y-2 text-body-sm text-neutral-700" onMouseLeave={() => onHighlight(null)}>
      {items.map((item) => (
        <li key={item.key} onMouseEnter={() => onHighlight(item.key)} className="flex cursor-default items-center gap-2 rounded-full px-2.5 py-1 transition-colors hover:bg-purple-50 hover:text-purple-700">
          <span aria-hidden className={cn("size-4 rounded transition-transform duration-200", item.swatch)} /> {item.label}
        </li>
      ))}
    </ul>
  );
}

function Chip({ icon: Icon, children, className, pressed, onClick }: { icon: typeof UsersRound; children: ReactNode; className: string; pressed?: boolean; onClick?: () => void }) {
  const base = "inline-flex h-11 items-center gap-2.5 rounded-xl px-5 text-body-sm font-semibold transition-[transform,box-shadow,background-color] duration-200 ease-out-soft";
  if (!onClick) {
    return (
      <li className={cn(base, className)}>
        <Icon aria-hidden className="size-5" />
        {children}
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        aria-pressed={pressed}
        onClick={onClick}
        className={cn(base, "hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500", pressed && "shadow-md ring-2 ring-current/40", className)}
      >
        <Icon aria-hidden className="size-5" />
        {children}
      </button>
    </li>
  );
}

/**
 * Calendário mensal de férias do time: uma linha por pessoa e uma faixa por parte de férias
 * aprovada, com fins de semana e feriados nacionais marcados. Ao passar o mouse (ou focar)
 * numa faixa, um cartão mostra dias, período, retorno e quem sai junto; a coluna do dia e o
 * período ficam em destaque. `full` (aba Calendário do time) traz os indicadores (que também
 * filtram) e a exportação; `compact` fica em Meus períodos. `management` é o mapa mensal da
 * gestão (/gestao/ferias): soma os pedidos em análise e a busca, e traz para cima quem tem
 * férias no mês (a lista pode ser a empresa toda).
 */
export function TeamCalendar({
  members,
  entries,
  today,
  variant,
  expired,
  orgUnit,
  management = false,
}: {
  members: CalendarMember[];
  entries: CalendarEntry[];
  today: string;
  variant: "compact" | "full";
  /** Pessoas do time com férias vencidas: só para quem lidera (null para colegas). */
  expired: number | null;
  /** Área dos colegas (visão de quem não lidera). */
  orgUnit: string | null;
  management?: boolean;
}) {
  const full = variant === "full";
  const current = today.slice(0, 7);
  const first = `${Number(current.slice(0, 4)) - 1}-01`;
  const last = `${Number(current.slice(0, 4)) + 1}-12`;
  const [month, setMonthState] = useState(current);
  const [direction, setDirection] = useState<"next" | "prev" | null>(null);
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const [hoverEntry, setHoverEntry] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<Highlight>(null);
  const [filter, setFilter] = useState<"all" | "away" | "scheduled" | "pending">("all");
  const [query, setQuery] = useState("");
  const months = useMemo(() => {
    const list: string[] = [];
    for (let m = first; m <= last; m = shift(m, 1)) list.push(m);
    return list;
  }, [first, last]);

  function setMonth(next: string) {
    setDirection(next > month ? "next" : "prev");
    setMonthState(next);
    setHoverEntry(null);
    setHoverDay(null);
  }

  const n = daysIn(month);
  const from = `${month}-01`;
  const to = `${month}-${String(n).padStart(2, "0")}`;
  const holidays = nationalHolidays(Number(month.slice(0, 4)));
  const days = Array.from({ length: n }, (_, i) => {
    const iso = `${month}-${String(i + 1).padStart(2, "0")}`;
    return { iso, label: String(i + 1).padStart(2, "0"), weekend: isWeekend(iso), holiday: holidays.get(iso) ?? null };
  });
  const inMonth = entries.filter((e) => e.startDate <= to && e.endDate >= from);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const approved = inMonth.filter((e) => !e.pending);
  const away = new Set(approved.map((e) => e.userId));
  const scheduled = new Set(approved.filter((e) => e.startDate > today).map((e) => e.userId));
  const pending = new Set(inMonth.filter((e) => e.pending).map((e) => e.userId));
  const shown = { all: null, away, scheduled, pending }[filter];
  const q = normalize(query.trim());
  const rows = members.filter((m) => (!shown || shown.has(m.id)) && (!q || normalize(`${m.name} ${m.position ?? ""}`).includes(q)));
  if (management) {
    const busy = (m: CalendarMember) => Number(away.has(m.id) || pending.has(m.id));
    rows.sort((a, b) => busy(b) - busy(a));
  }
  const monthName = MONTH_NAME.format(new Date(`${month}-01T00:00:00Z`));
  const grid: CSSProperties = { gridTemplateColumns: `${NAME_COL}px repeat(${n}, minmax(0, 1fr))` };

  const hovered = hoverEntry ? (inMonth.find((e) => e.id === hoverEntry) ?? null) : null;
  const sameTime = new Set(hovered ? inMonth.filter((e) => e.id !== hovered.id && e.userId !== hovered.userId && overlaps(e, hovered)).map((e) => e.id) : []);
  const clip = (e: CalendarEntry) => ({ start: e.startDate < from ? 0 : Number(e.startDate.slice(8, 10)) - 1, end: e.endDate > to ? n - 1 : Number(e.endDate.slice(8, 10)) - 1 });
  const band = hovered ? clip(hovered) : null;
  const dayInfo = hoverDay !== null ? days[hoverDay] : null;
  const awayOnDay = dayInfo ? new Set(approved.filter((e) => e.startDate <= dayInfo.iso && dayInfo.iso <= e.endDate).map((e) => e.userId)).size : 0;

  /** Coluna do dia sob o mouse, a partir da posição na faixa de dias da linha. */
  function trackDay(event: MouseEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const index = Math.min(n - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * n)));
    if (index !== hoverDay) setHoverDay(index);
  }

  return (
    <section aria-labelledby={`calendario-${variant}`} className="card p-5 sm:p-6">
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 lg:flex-1">
          <h2 id={`calendario-${variant}`} className="text-h2 font-bold tracking-[-0.01em] text-neutral-900">
            {management ? "Mapa de férias" : full ? "Calendário do time" : "Férias da equipe"}
          </h2>
          <p className="mt-0.5 text-body-sm text-neutral-700">
            {management ? "Quem sai quando, mês a mês: ajuda a evitar que a equipe toda fique fora ao mesmo tempo." : full ? "Acompanhe as férias da sua equipe, evite sobreposições e planeje entregas." : "Visualize os períodos de férias do seu time e planeje melhor as demandas."}
            {orgUnit ? ` Você vê as férias aprovadas dos colegas da área ${orgUnit}.` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2 lg:shrink-0">
          <IconButton label="Mês anterior" className="size-11 rounded-xl transition-transform active:scale-95" disabled={month <= first} onClick={() => setMonth(shift(month, -1))}>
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
          <IconButton label="Próximo mês" className="size-11 rounded-xl transition-transform active:scale-95" disabled={month >= last} onClick={() => setMonth(shift(month, 1))}>
            <ChevronRight />
          </IconButton>
          {month !== current ? (
            <Button variant="soft" size="sm" className="animate-fade-in" onClick={() => setMonth(current)}>
              Hoje
            </Button>
          ) : null}
        </div>
      </div>

      {full ? (
        <ul aria-label={`Resumo de ${monthLabel(month)}`} className="mb-5 flex flex-wrap gap-3">
          <Chip icon={UsersRound} pressed={filter === "all"} onClick={() => setFilter("all")} className="border border-line bg-white text-neutral-800">
            {plural(members.length, "colaborador", "colaboradores")}
          </Chip>
          <Chip icon={CalendarDays} pressed={filter === "away"} onClick={() => setFilter(filter === "away" ? "all" : "away")} className="bg-purple-50 text-purple-700">
            <span key={`a-${month}-${away.size}`} className="animate-fade-in">
              {away.size} em férias
            </span>
          </Chip>
          <Chip icon={CalendarDays} pressed={filter === "scheduled"} onClick={() => setFilter(filter === "scheduled" ? "all" : "scheduled")} className="bg-blue-50 text-blue-700">
            <span key={`s-${month}-${scheduled.size}`} className="animate-fade-in">
              {plural(scheduled.size, "agendada", "agendadas")}
            </span>
          </Chip>
          {management ? (
            <Chip icon={ClipboardList} pressed={filter === "pending"} onClick={() => setFilter(filter === "pending" ? "all" : "pending")} className="bg-yellow-100 text-yellow-800">
              <span key={`p-${month}-${pending.size}`} className="animate-fade-in">
                {pending.size} em análise
              </span>
            </Chip>
          ) : null}
          {expired !== null ? (
            <Chip icon={CalendarX2} className="bg-red-50 text-red-700">
              {expired} em período vencido
            </Chip>
          ) : null}
        </ul>
      ) : null}
      {management ? (
        <div className="mb-5 max-w-md">
          <Input type="search" aria-label="Buscar pessoa no mapa" placeholder="Buscar por nome ou cargo" leading={<Search aria-hidden className="size-4" />} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      ) : null}

      {members.length === 0 ? (
        <EmptyState compact title="Nenhum colega na sua área" description="Quando sua lotação tiver colegas, as férias deles aparecem aqui." />
      ) : (
        <TooltipGroup>
          <div className="-mx-5 overflow-x-auto px-5 sm:-mx-6 sm:px-6">
            <div
              key={month}
              className={cn("relative min-w-[920px] pt-7", direction === "next" ? "animate-slide-from-right" : direction === "prev" ? "animate-slide-from-left" : "")}
              onMouseLeave={() => setHoverDay(null)}
            >
              {/* Colunas dos dias: fins de semana listrados, feriados preenchidos, o dia sob o mouse e o período em foco. */}
              <div aria-hidden className="pointer-events-none absolute bottom-0 right-0 grid" style={{ left: NAME_COL, top: full ? 58 : 28, gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
                {days.map((d, i) => (
                  <span
                    key={d.iso}
                    className={cn(
                      "relative border-l border-line/70 transition-colors duration-200",
                      d.holiday ? (highlight === "holiday" ? "bg-purple-200" : "bg-purple-100/80") : d.weekend ? (highlight === "weekend" ? "bg-[repeating-linear-gradient(135deg,var(--color-purple-200)_0_4px,transparent_4px_8px)]" : "bg-[repeating-linear-gradient(135deg,var(--color-purple-50)_0_4px,transparent_4px_8px)]") : "",
                      hoverDay === i && "bg-purple-100/70",
                    )}
                  >
                    {d.iso === today ? <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-purple-400/70" /> : null}
                  </span>
                ))}
                {band ? (
                  <span
                    key={hovered!.id}
                    className="absolute inset-y-0 origin-left animate-grow-x border-x-2 border-dashed border-purple-300 bg-purple-100/40"
                    style={{ left: `${(band.start / n) * 100}%`, width: `${((band.end - band.start + 1) / n) * 100}%` }}
                  />
                ) : null}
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
                {days.map((d, i) => {
                  const inBand = band !== null && i >= band.start && i <= band.end;
                  return (
                    <span key={d.iso} className="relative text-center">
                      {hoverDay === i ? (
                        <span className="absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 animate-tooltip-in whitespace-nowrap rounded-full bg-neutral-900 px-2.5 py-1 text-[11px] font-semibold text-white shadow-md">
                          {weekday(d.iso)}, {ddmm(d.iso)}
                          {d.holiday ? ` · ${d.holiday}` : ""}
                          {awayOnDay ? ` · ${plural(awayOnDay, "pessoa", "pessoas")} de férias` : ""}
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          "inline-flex size-6 items-center justify-center rounded-full text-caption font-semibold tabular-nums text-neutral-800 transition-[transform,color,background-color] duration-200",
                          (hoverDay === i || inBand) && "scale-110 text-purple-700",
                          d.iso === today && "bg-purple-500 text-white",
                        )}
                      >
                        {d.label}
                      </span>
                    </span>
                  );
                })}
              </div>

              <ul aria-label={`Férias do time em ${monthLabel(month)}`} className="relative">
                {rows.length === 0 ? <li className="py-8 text-center text-body-sm text-neutral-600">{q ? "Ninguém encontrado com esta busca." : `Ninguém nesta situação em ${monthName}.`}</li> : null}
                {rows.map((m, row) => {
                  const mine = inMonth.filter((e) => e.userId === m.id);
                  const focused = hovered?.userId === m.id;
                  return (
                    <li key={m.id} className={cn("group grid items-center border-b border-line py-2.5 transition-colors duration-200 last:border-b-0 hover:bg-purple-50/40", focused && "bg-purple-50/60")} style={grid}>
                      <span className="flex min-w-0 items-center gap-3 pr-3">
                        <Avatar name={m.name} src={m.image} className="transition-transform duration-200 ease-out-soft group-hover:scale-105" />
                        <span className="min-w-0">
                          <span className={cn("block truncate text-body-sm font-bold text-neutral-900 transition-colors", focused && "text-purple-700", "group-hover:text-purple-700")}>{m.name}</span>
                          <span className="block truncate text-caption text-neutral-700">
                            {m.isSelf ? <span className="font-semibold text-purple-600">Você{m.position ? " · " : ""}</span> : null}
                            {m.position}
                          </span>
                        </span>
                      </span>
                      <span className="relative h-8" style={{ gridColumn: `2 / span ${n}` }} onMouseMove={trackDay}>
                        {mine.length === 0 ? <span className="sr-only">Sem férias em {monthName}</span> : null}
                        {mine.map((e, i) => {
                          const { start, end } = clip(e);
                          const span = end - start + 1;
                          const label = `${m.name}: férias de ${brDate(e.startDate)} a ${brDate(e.endDate)} (${plural(e.days, "dia", "dias")})${e.pending ? ", em análise" : ""}`;
                          const isHovered = hovered?.id === e.id;
                          const together = inMonth.filter((o) => o.userId !== e.userId && overlaps(o, e)).map((o) => names.get(o.userId) ?? "");
                          return (
                            <RichTooltip key={e.id} align="start" className="w-80" content={<EntryCard entry={e} member={m} together={[...new Set(together)]} today={today} pending={e.pending} />}>
                              <button
                                type="button"
                                aria-label={label}
                                onMouseEnter={() => setHoverEntry(e.id)}
                                onMouseLeave={() => setHoverEntry(null)}
                                onFocus={() => setHoverEntry(e.id)}
                                onBlur={() => setHoverEntry(null)}
                                className={cn(
                                  "absolute inset-y-0 flex origin-left animate-grow-x cursor-default [animation-fill-mode:backwards] items-center gap-1.5 overflow-hidden px-3 text-caption font-semibold transition-[background-color,color,opacity,box-shadow,transform] duration-200 ease-out-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500",
                                  e.startDate < from ? "rounded-l-none pl-2" : "rounded-l-full",
                                  e.endDate > to ? "rounded-r-none" : "rounded-r-full",
                                  e.pending
                                    ? cn("border-2 border-dashed border-orange-500 bg-yellow-100 text-yellow-800", isHovered && "-translate-y-0.5 shadow-md", (sameTime.has(e.id) || highlight === "pending") && "ring-2 ring-orange-500/60")
                                    : isHovered
                                      ? "-translate-y-0.5 bg-purple-500 text-white shadow-md"
                                      : sameTime.has(e.id)
                                        ? "bg-orange-50 text-orange-700 ring-2 ring-orange-500/60"
                                        : "bg-purple-100 text-purple-700 ring-1 ring-purple-200/60",
                                  hovered && !isHovered && !sameTime.has(e.id) && "opacity-40",
                                  highlight === "vacation" && !e.pending && "bg-purple-500 text-white",
                                )}
                                style={{ left: `calc(${(start / n) * 100}% + 3px)`, width: `calc(${(span / n) * 100}% - 6px)`, animationDelay: `${120 + Math.min(row + i, 12) * 40}ms` }}
                              >
                                <TreePalm aria-hidden className={cn("size-4 shrink-0 transition-transform duration-300", isHovered && "-rotate-12 scale-110")} />
                                {span >= 3 ? <span aria-hidden className="truncate">{full && span >= 6 ? `${e.pending ? "Em análise" : "Férias"} (${ddmm(e.startDate)} – ${ddmm(e.endDate)})` : e.pending ? "Em análise" : "Férias"}</span> : null}
                              </button>
                            </RichTooltip>
                          );
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </TooltipGroup>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <Legend compact={!full} showPending={management} onHighlight={setHighlight} />
        {full ? (
          <Button variant="ghost" className="group" disabled={approved.length === 0} onClick={() => downloadIcs(month, approved, names)}>
            <Download aria-hidden className="transition-transform duration-200 group-hover:translate-y-0.5" /> Exportar calendário
          </Button>
        ) : (
          <p key={`${month}-${away.size}`} className="animate-fade-in text-body-sm text-neutral-700">
            {away.size === 0 ? `Ninguém de férias em ${monthName}` : `${plural(away.size, "colaborador", "colaboradores")} de férias em ${monthName}`}
          </p>
        )}
      </div>
    </section>
  );
}
