import { AlarmClock, CalendarX2, ClipboardList, Plane, type LucideIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { Alert, Skeleton } from "@/design-system/components/feedback";
import { LinkTabs } from "@/design-system/components/link-tabs";
import { cn } from "@/design-system/cn";
import { PendingRequests, VacationMap, VacationTeamTable } from "@/features/vacations/team";
import { TeamCalendar } from "@/features/vacations/team-calendar";
import { requirePermission } from "@/server/dal";
import { listTeamVacations } from "@/server/modules/vacations/service";

export const metadata: Metadata = { title: "Férias" };

const TABS = [
  { value: "visao-geral", label: "Pessoas" },
  { value: "solicitacoes", label: "Pedidos em análise" },
  { value: "mapa", label: "Mapa de férias" },
] as const;
type Tab = (typeof TABS)[number]["value"];

export default function ManagementVacationsPage({ searchParams }: PageProps<"/gestao/ferias">) {
  return (
    <Suspense fallback={<Skeleton className="h-[480px] rounded-xl" />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

function Kpi({ label, value, hint, icon: Icon, tone }: { label: string; value: number; hint: string; icon: LucideIcon; tone: string }) {
  return (
    <div className="card flex items-center gap-4 p-5">
      <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-full", tone)}>
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-body-sm text-neutral-600">{label}</p>
        <p className="text-h2 font-bold tabular-nums text-neutral-900">{value}</p>
        <p className="text-caption text-neutral-600">{hint}</p>
      </div>
    </div>
  );
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Overview({ searchParams }: { searchParams: PageProps<"/gestao/ferias">["searchParams"] }) {
  const actor = await requirePermission("vacation.read");
  const sp = await searchParams;
  const rawScope = first(sp.escopo);
  const rawArea = first(sp.area);
  const team = await listTeamVacations(actor, {
    scope: rawScope === "empresa" || rawScope === "times" ? rawScope : undefined,
    orgUnitId: rawArea && z.uuid().safeParse(rawArea).success ? rawArea : undefined,
  });
  const raw = first(sp.aba);
  const tab: Tab = TABS.some((t) => t.value === raw) ? (raw as Tab) : "visao-geral";
  /** Mapa: calendário do mês (padrão) ou o ano inteiro. */
  const view = first(sp.visao) === "ano" ? "ano" : "mes";
  const onlyWithoutHireDate = first(sp.filtro) === "sem-admissao";
  /** Link que preserva escopo, área, aba e visão do mapa (troca só o que for passado). */
  const href = (next: { aba?: string | null; escopo?: string | null; area?: string | null; filtro?: string | null; visao?: string | null }) => {
    const params = new URLSearchParams();
    const state = { aba: tab === "visao-geral" ? null : tab, escopo: team.canSwitchScope ? team.scope : null, area: team.orgUnitId, filtro: null as string | null, visao: view === "ano" ? view : null, ...next };
    for (const [key, value] of Object.entries(state)) if (value) params.set(key, value);
    const query = params.toString();
    return (query ? `/gestao/ferias?${query}` : "/gestao/ferias") as Route;
  };
  const withoutHireDate = team.members.filter((m) => !m.hireDate).length;
  const areaName = team.areas.find((a) => a.id === team.orgUnitId)?.name;
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-h1 font-extrabold tracking-[-0.02em] text-neutral-900">Férias</h1>
          <p className="mt-1 text-body text-neutral-600">
            {team.scope === "empresa" ? "Saldos, prazos e pedidos de férias de toda a empresa." : "Suas férias e as dos times que você lidera, diretos e indiretos."}
          </p>
        </div>
        {team.canSwitchScope ? (
          <LinkTabs
            size="sm"
            label="Alcance"
            current={team.scope}
            items={[
              { value: "times", label: "Meus times", href: href({ escopo: "times", area: null }) },
              { value: "empresa", label: "Empresa toda", href: href({ escopo: "empresa", area: null }) },
            ]}
          />
        ) : null}
      </header>
      {team.areas.length > 1 ? (
        <LinkTabs
          size="sm"
          label="Áreas"
          current={team.orgUnitId ?? "todas"}
          items={[
            { value: "todas", label: "Todas as áreas", href: href({ area: null }) },
            ...team.areas.map((a) => ({ value: a.id, label: `${a.name} (${a.people})`, href: href({ area: a.id }) })),
          ]}
        />
      ) : null}
      <section aria-label={areaName ? `Indicadores de férias — ${areaName}` : "Indicadores de férias"} className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <Kpi label="Férias vencidas" value={team.kpis.expired} hint="pessoas com prazo encerrado" icon={CalendarX2} tone="bg-red-100 text-red-700" />
        <Kpi label="A vencer" value={team.kpis.expiring} hint="último início em até 60 dias" icon={AlarmClock} tone="bg-orange-100 text-orange-700" />
        <Kpi label="Pedidos em análise" value={team.kpis.pending} hint={team.kpis.awaitingMe ? `${team.kpis.awaitingMe} na sua vez` : "aguardando decisão"} icon={ClipboardList} tone="bg-yellow-100 text-yellow-800" />
        <Kpi label="Em férias agora" value={team.kpis.onVacation} hint={`${team.kpis.upcoming} saem nos próximos 30 dias`} icon={Plane} tone="bg-blue-100 text-blue-700" />
      </section>
      {withoutHireDate ? (
        <Alert
          tone="warning"
          title={withoutHireDate === 1 ? "1 pessoa está sem data de admissão" : `${withoutHireDate} pessoas estão sem data de admissão`}
          action={
            <Link href={href({ aba: null, filtro: "sem-admissao" })} className="text-body-sm font-semibold text-purple-600 underline-offset-2 hover:underline">
              Ver quem falta
            </Link>
          }
        >
          Sem ela não há saldo nem prazos. Abra a pessoa, informe a data em que ela começou na empresa e lance as férias que ela já tirou.
        </Alert>
      ) : null}
      <LinkTabs
        variant="soft"
        label="Seções das férias"
        current={tab}
        items={TABS.map((t) => ({ ...t, label: t.value === "solicitacoes" && team.kpis.pending ? `${t.label} (${team.kpis.pending})` : t.label, href: href({ aba: t.value === "visao-geral" ? null : t.value }) }))}
      />
      {tab === "visao-geral" ? (
        <VacationTeamTable key={`${team.scope}-${team.orgUnitId}-${onlyWithoutHireDate}`} members={team.members} today={team.today} initialFilter={onlyWithoutHireDate ? "sem-admissao" : "todos"} />
      ) : null}
      {tab === "solicitacoes" ? <PendingRequests requests={team.pending} /> : null}
      {tab === "mapa" ? (
        <div className="space-y-4">
          <LinkTabs
            size="sm"
            label="Visão do mapa"
            current={view}
            items={[
              { value: "mes", label: "Por mês", href: href({ visao: null }) },
              { value: "ano", label: "Ano inteiro", href: href({ visao: "ano" }) },
            ]}
          />
          {view === "ano" ? (
            <VacationMap members={team.members} entries={team.calendar} today={team.today} />
          ) : (
            <TeamCalendar
              key={`${team.scope}-${team.orgUnitId}`}
              management
              variant="full"
              members={team.members.map(({ id, name, image, position, isSelf }) => ({ id, name, image, position, isSelf }))}
              entries={team.calendar.map(({ id, userId, startDate, endDate, days, status }) => ({ id, userId, startDate, endDate, days, pending: status === "pending" }))}
              today={team.today}
              expired={team.kpis.expired}
              orgUnit={null}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}
