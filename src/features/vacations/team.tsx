"use client";

import { ArrowRight, Search } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar } from "@/design-system/components/avatar";
import { Badge } from "@/design-system/components/badge";
import { Card, CardHeader } from "@/design-system/components/card";
import { EmptyState } from "@/design-system/components/empty-state";
import { Input } from "@/design-system/components/field";
import { Select } from "@/design-system/components/select";
import { Table, Td, Th, THead, Tr } from "@/design-system/components/table";
import { RichTooltip, TooltipGroup } from "@/design-system/components/tooltip";
import { cn } from "@/design-system/cn";
import type { TeamVacationEntry, TeamVacationMember } from "@/server/modules/vacations/service";
import { CancelVacationButton, DecisionButtons } from "./actions";
import { ApprovalSteps } from "./approval";
import { EntryCard } from "./team-calendar";
import { brDate, dateRange, deadlineText, PERIOD_STATUS, plural, REQUEST_STATUS } from "./labels";

const PAGE = 20;
const normalize = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const FILTERS = {
  todos: "Todas as pessoas",
  vencidas: "Férias vencidas",
  "a-vencer": "Férias a vencer",
  disponiveis: "Com saldo disponível",
  "em-analise": "Pedidos em análise",
  "em-ferias": "Em férias agora",
  "sem-12-meses": "Ainda sem 12 meses",
  "sem-admissao": "Sem data de admissão",
} as const;
type Filter = keyof typeof FILTERS;

function matches(m: TeamVacationMember, filter: Filter, today: string) {
  switch (filter) {
    case "vencidas":
      return m.status === "expired";
    case "a-vencer":
      return m.status === "expiring";
    case "disponiveis":
      return m.availableDays > 0;
    case "em-analise":
      return m.pendingRequests > 0;
    case "em-ferias":
      return m.onVacation;
    case "sem-12-meses":
      return m.applicable && m.eligibleFrom !== null && m.eligibleFrom > today;
    case "sem-admissao":
      return !m.hireDate;
    default:
      return true;
  }
}

/** Pessoas no escopo: situação, saldo, prazo e próximas férias, com busca e filtros. */
export function VacationTeamTable({ members, today, initialFilter = "todos" }: { members: TeamVacationMember[]; today: string; initialFilter?: Filter }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [limit, setLimit] = useState(PAGE);
  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return members.filter((m) => matches(m, filter, today) && (!q || normalize([m.name, m.position, m.orgUnit, m.managerName].filter(Boolean).join(" ")).includes(q)));
  }, [members, query, filter, today]);

  if (members.length === 0) {
    return (
      <Card>
        <EmptyState title="Ninguém no seu escopo ainda" description="As pessoas que você acompanha aparecem aqui." />
      </Card>
    );
  }
  const visible = filtered.slice(0, limit);
  return (
    <Card className="p-5 sm:p-6">
      <CardHeader title="Pessoas" description="Situação mais urgente de cada pessoa, saldo para pedir e o prazo do período que vence primeiro." />
      <div className="mb-2 flex flex-wrap gap-3">
        <div className="min-w-56 flex-1">
          <Input
            type="search"
            aria-label="Buscar pessoa"
            placeholder="Buscar por nome, cargo, área ou gestão"
            leading={<Search aria-hidden className="size-4" />}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
          />
        </div>
        <Select
          aria-label="Filtrar pessoas"
          className="w-60"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as Filter);
            setLimit(PAGE);
          }}
        >
          {Object.entries(FILTERS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {filtered.length === 0 ? (
        <EmptyState compact title="Ninguém encontrado" description="Tente outro termo ou filtro." />
      ) : (
        <Table>
          <caption className="sr-only">Férias das pessoas</caption>
          <THead>
            <tr>
              <Th>Pessoa</Th>
              <Th>Situação</Th>
              <Th className="text-right">Saldo</Th>
              <Th>Prazo para tirar</Th>
              <Th>Próximas férias</Th>
              <Th className="w-20">
                <span className="sr-only">Abrir</span>
              </Th>
            </tr>
          </THead>
          <tbody>
            {visible.map((m) => {
              const status = m.status ? PERIOD_STATUS[m.status] : null;
              return (
                <Tr key={m.id}>
                  <Td data-label="Pessoa">
                    <span className="flex items-center gap-3">
                      <Avatar name={m.name} src={m.image} size="sm" />
                      <span className="min-w-0">
                        <span className="block font-semibold text-neutral-900">
                          {m.name}
                          {m.isSelf ? (
                            <Badge tone="purple" className="ml-2 align-middle">
                              Você
                            </Badge>
                          ) : null}
                        </span>
                        <span className="block text-caption text-neutral-600">{[m.position, m.orgUnit].filter(Boolean).join(" · ") || "—"}</span>
                      </span>
                    </span>
                  </Td>
                  <Td data-label="Situação">
                    <span className="flex flex-wrap gap-1.5">
                      {!m.hireDate ? <Badge tone="neutral">Sem data de admissão</Badge> : status ? <Badge tone={status.tone}>{status.label}</Badge> : null}
                      {m.onVacation ? <Badge tone="blue">Em férias</Badge> : null}
                      {m.pendingRequests ? <Badge tone="yellow">{plural(m.pendingRequests, "pedido", "pedidos")} em análise</Badge> : null}
                    </span>
                  </Td>
                  <Td data-label="Saldo" className="whitespace-nowrap text-right font-semibold tabular-nums text-neutral-900">
                    {m.applicable ? plural(m.availableDays, "dia", "dias") : "—"}
                  </Td>
                  <Td data-label="Prazo para tirar">
                    {m.urgentPeriod ? (
                      <>
                        <span className={cn(m.urgentPeriod.daysToDeadline < 0 && "font-semibold text-red-700")}>até {brDate(m.urgentPeriod.concessionEnd)}</span>
                        <span className="block text-caption text-neutral-600">
                          {m.urgentPeriod.daysToDeadline < 0 ? deadlineText(m.urgentPeriod.daysToDeadline) : `comece até ${brDate(m.urgentPeriod.latestStart)}`}
                        </span>
                      </>
                    ) : m.applicable && m.eligibleFrom && m.eligibleFrom > today ? (
                      <span className="text-caption text-neutral-600">pode pedir a partir de {brDate(m.eligibleFrom)}</span>
                    ) : (
                      "—"
                    )}
                  </Td>
                  <Td data-label="Próximas férias" className="whitespace-nowrap">{m.nextVacation ? dateRange(m.nextVacation.startDate, m.nextVacation.endDate) : "—"}</Td>
                  <Td data-label="Abrir" className="text-right">
                    <Link
                      href={`/gestao/ferias/${m.id}` as Route}
                      className="inline-flex items-center gap-1 font-semibold text-purple-600 hover:text-purple-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500"
                      aria-label={`Ver férias de ${m.name}`}
                    >
                      Ver <ArrowRight aria-hidden className="size-4" />
                    </Link>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {filtered.length > limit ? (
        <div className="mt-4 flex justify-center">
          <button type="button" className="text-body-sm font-semibold text-purple-600 hover:text-purple-700" onClick={() => setLimit((l) => l + PAGE)}>
            Mostrar mais ({filtered.length - limit})
          </button>
        </div>
      ) : null}
    </Card>
  );
}

/** Pedidos em análise: quem está na vez (ou o G&G) vê Aprovar/Recusar; os demais acompanham o andamento. */
export function PendingRequests({ requests }: { requests: TeamVacationEntry[] }) {
  return (
    <Card className="p-5 sm:p-6">
      <CardHeader
        title="Pedidos em análise"
        description="Cada pedido sobe pela gestão até a Gerência ou acima: a coordenação aprova primeiro e depois a gestão de cima. Primeiro os que estão na sua vez."
      />
      {requests.length === 0 ? (
        <EmptyState compact title="Nenhum pedido aguardando" description="Os novos pedidos de férias aparecem aqui." />
      ) : (
        <ul className="divide-y divide-line">
          {requests.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-neutral-900">
                  {r.name}
                  {r.myStep ? <Badge tone="yellow">Na sua vez</Badge> : null}
                </p>
                <p className="text-body-sm text-neutral-700">
                  {dateRange(r.startDate, r.endDate)} · {plural(r.days, "dia", "dias")}
                  {r.abonoDays ? ` + ${plural(r.abonoDays, "dia vendido", "dias vendidos")}` : ""}
                </p>
                <p className="text-caption text-neutral-600">Pedido em {r.createdAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>
                <ApprovalSteps request={r} compact className="mt-1.5" />
                {r.note ? <p className="mt-1 max-w-xl text-body-sm text-neutral-700">“{r.note}”</p> : null}
                {r.exceedsDeadline ? (
                  <Badge tone="orange" className="mt-1.5">
                    Termina depois do prazo do período
                  </Badge>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {r.canDecide ? <DecisionButtons request={{ id: r.id, name: r.name, startDate: r.startDate, endDate: r.endDate, days: r.days, nextAfterApproval: r.nextAfterApproval }} /> : null}
                {!r.canDecide && r.canCancel ? <CancelVacationButton request={{ id: r.id, name: r.name, startDate: r.startDate, endDate: r.endDate, days: r.days }} /> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const dayIndex = (iso: string, year: number) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(year, 0, 1)) / 86_400_000);

/**
 * Mapa anual (a aba "Mapa de férias" da planilha): uma linha por pessoa, uma
 * faixa por parte de férias. Aprovadas em verde, em análise em amarelo
 * tracejado — e cada faixa tem o texto completo para leitores de tela.
 */
type MapMember = Pick<TeamVacationMember, "id" | "name" | "image" | "position" | "isSelf"> & { applicable?: boolean };
type MapEntry = Pick<TeamVacationEntry, "id" | "userId" | "startDate" | "endDate" | "days" | "status">;

/** Mapa anual (quem sai quando). Recebe só o necessário: a visão dos colegas não leva saldo nem pedidos. */
export function VacationMap({
  members,
  entries,
  today,
  title,
  description = "Quem sai quando: ajuda a evitar que a equipe toda fique fora ao mesmo tempo.",
  showPending = true,
}: {
  members: MapMember[];
  entries: MapEntry[];
  today: string;
  title?: string;
  description?: string;
  showPending?: boolean;
}) {
  const currentYear = Number(today.slice(0, 4));
  const years = [currentYear - 1, currentYear, currentYear + 1];
  const [year, setYear] = useState(currentYear);
  const [query, setQuery] = useState("");
  const [onlyWithVacation, setOnlyWithVacation] = useState(true);
  const [hoverEntry, setHoverEntry] = useState<string | null>(null);
  const length = dayIndex(`${year + 1}-01-01`, year);
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const inYear = entries.filter((e) => e.startDate <= to && e.endDate >= from);
  const byUser = new Map<string, MapEntry[]>();
  for (const e of inYear) byUser.set(e.userId, [...(byUser.get(e.userId) ?? []), e]);
  const q = normalize(query.trim());
  const rows = members.filter((m) => m.applicable !== false && (!onlyWithVacation || byUser.has(m.id)) && (!q || normalize(m.name).includes(q)));
  const todayLeft = today.startsWith(String(year)) ? (dayIndex(today, year) / length) * 100 : null;
  const names = new Map(members.map((m) => [m.id, m.name]));
  const overlaps = (a: MapEntry, b: MapEntry) => a.startDate <= b.endDate && b.startDate <= a.endDate;
  const clip = (e: MapEntry) => ({ start: Math.max(0, dayIndex(e.startDate, year)), end: Math.min(length - 1, dayIndex(e.endDate, year)) });
  // Faixa em foco: as outras esmaecem, quem sai ao mesmo tempo ganha contorno laranja e o período fica marcado no mapa todo.
  const hovered = hoverEntry ? (inYear.find((e) => e.id === hoverEntry) ?? null) : null;
  const sameTime = new Set(hovered ? inYear.filter((e) => e.userId !== hovered.userId && overlaps(e, hovered)).map((e) => e.id) : []);
  const band = hovered ? clip(hovered) : null;
  const bandMonths = hovered ? new Set(MONTHS.map((_, i) => i).filter((i) => `${year}-${String(i + 1).padStart(2, "0")}-01` <= hovered.endDate && hovered.startDate <= `${year}-${String(i + 1).padStart(2, "0")}-31`)) : null;

  return (
    <Card className="p-5 sm:p-6">
      <CardHeader title={title ? `${title} em ${year}` : `Mapa de férias de ${year}`} description={description} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select aria-label="Ano" className="w-32" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </Select>
        <div className="min-w-56 flex-1">
          <Input type="search" aria-label="Buscar pessoa no mapa" placeholder="Buscar pessoa" leading={<Search aria-hidden className="size-4" />} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select aria-label="Pessoas no mapa" className="w-64" value={onlyWithVacation ? "com" : "todas"} onChange={(e) => setOnlyWithVacation(e.target.value === "com")}>
          <option value="com">Só quem tem férias no ano</option>
          <option value="todas">Todas as pessoas</option>
        </Select>
        <span className="flex items-center gap-4 text-caption text-neutral-600">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-5 rounded-full bg-green-500" /> {REQUEST_STATUS.approved.label}
          </span>
          {showPending ? (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-5 rounded-full border-2 border-dashed border-orange-500 bg-yellow-100" /> {REQUEST_STATUS.pending.label}
            </span>
          ) : null}
        </span>
      </div>
      {rows.length === 0 ? (
        <EmptyState compact title="Nenhuma férias neste ano" description="Troque o ano ou mostre todas as pessoas." />
      ) : (
        <TooltipGroup>
        <div className="-mx-6 overflow-x-auto px-6">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-[180px_minmax(0,1fr)] border-b border-line pb-2">
              <span className="text-caption font-semibold uppercase tracking-wide text-neutral-500">Pessoa</span>
              <div className="grid grid-cols-12 text-caption font-semibold uppercase tracking-wide text-neutral-500">
                {MONTHS.map((m, i) => (
                  <span key={m} className={cn("border-l border-line pl-1.5 transition-colors duration-200", bandMonths?.has(i) && "text-purple-700")}>
                    {m}
                  </span>
                ))}
              </div>
            </div>
            <div className="relative">
            {band ? (
              <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 left-[180px]">
                <span
                  key={hovered!.id}
                  className="absolute inset-y-0 origin-left animate-grow-x border-x-2 border-dashed border-purple-300 bg-purple-100/40"
                  style={{ left: `${(band.start / length) * 100}%`, width: `max(${((band.end - band.start + 1) / length) * 100}%, 6px)` }}
                />
              </div>
            ) : null}
            <ul aria-label={`Férias por pessoa em ${year}`} className="relative">
              {rows.map((m, row) => {
                const mine = (byUser.get(m.id) ?? []).sort((a, b) => a.startDate.localeCompare(b.startDate));
                const focused = hovered?.userId === m.id;
                return (
                  <li key={m.id} className={cn("group grid grid-cols-[180px_minmax(0,1fr)] items-center border-b border-line py-2 transition-colors duration-200 last:border-b-0 hover:bg-purple-50/40", focused && "bg-purple-50/60")}>
                    <span className={cn("truncate pr-3 text-body-sm font-medium text-neutral-900 transition-colors group-hover:text-purple-700", focused && "text-purple-700")}>{m.name}</span>
                    <div className="relative h-7 rounded-md bg-neutral-50">
                      <div aria-hidden className="absolute inset-0 grid grid-cols-12">
                        {MONTHS.map((month) => (
                          <span key={month} className="border-l border-line" />
                        ))}
                      </div>
                      {todayLeft !== null ? <span aria-hidden className="absolute inset-y-0 w-0.5 bg-purple-500" style={{ left: `${todayLeft}%` }} /> : null}
                      {mine.length === 0 ? <span className="sr-only">Sem férias em {year}</span> : null}
                      {mine.map((e, i) => {
                        const { start, end } = clip(e);
                        const label = `${m.name}: ${dateRange(e.startDate, e.endDate)}, ${plural(e.days, "dia", "dias")}, ${REQUEST_STATUS[e.status].label.toLowerCase()}`;
                        const isHovered = hovered?.id === e.id;
                        const together = [...new Set(inYear.filter((o) => o.userId !== e.userId && overlaps(o, e)).map((o) => names.get(o.userId) ?? ""))];
                        return (
                          <RichTooltip key={e.id} align="start" className="w-80" content={<EntryCard entry={e} member={m} together={together} today={today} pending={e.status === "pending"} />}>
                            <button
                              type="button"
                              aria-label={label}
                              onMouseEnter={() => setHoverEntry(e.id)}
                              onMouseLeave={() => setHoverEntry(null)}
                              onFocus={() => setHoverEntry(e.id)}
                              onBlur={() => setHoverEntry(null)}
                              className={cn(
                                "absolute top-1 bottom-1 min-w-1.5 origin-left animate-grow-x cursor-default rounded-full [animation-fill-mode:backwards] transition-[background-color,opacity,box-shadow,transform] duration-200 ease-out-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500",
                                e.status === "approved" ? (isHovered ? "bg-green-600" : "bg-green-500") : "border-2 border-dashed border-orange-500 bg-yellow-100",
                                isHovered && "-translate-y-0.5 scale-y-110 shadow-md",
                                sameTime.has(e.id) && "ring-2 ring-orange-500/70 ring-offset-1",
                                hovered && !isHovered && !sameTime.has(e.id) && "opacity-40",
                              )}
                              style={{ left: `${(start / length) * 100}%`, width: `${((end - start + 1) / length) * 100}%`, animationDelay: `${80 + (row + i) * 30}ms` }}
                            />
                          </RichTooltip>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
            </div>
          </div>
        </div>
        </TooltipGroup>
      )}
    </Card>
  );
}
