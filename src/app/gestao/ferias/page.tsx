import { AlarmClock, CalendarX2, ClipboardList, Plane, type LucideIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, Skeleton } from "@/design-system/components/feedback";
import { LinkTabs } from "@/design-system/components/link-tabs";
import { cn } from "@/design-system/cn";
import { TrackingSinceButton } from "@/features/vacations/actions";
import { PendingRequests, VacationMap, VacationTeamTable } from "@/features/vacations/team";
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

async function Overview({ searchParams }: { searchParams: PageProps<"/gestao/ferias">["searchParams"] }) {
  const actor = await requirePermission("vacation.read");
  const [team, sp] = await Promise.all([listTeamVacations(actor), searchParams]);
  const raw = Array.isArray(sp.aba) ? sp.aba[0] : sp.aba;
  const tab: Tab = TABS.some((t) => t.value === raw) ? (raw as Tab) : "visao-geral";
  const managers = Object.fromEntries(team.members.map((m) => [m.id, m.managerName]));
  const withoutHireDate = team.members.filter((m) => !m.hireDate).length;
  const onlyWithoutHireDate = (Array.isArray(sp.filtro) ? sp.filtro[0] : sp.filtro) === "sem-admissao";
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-h1 font-extrabold tracking-[-0.02em] text-neutral-900">Férias</h1>
          <p className="mt-1 text-body text-neutral-600">{team.tenantWide ? "Saldos, prazos e pedidos de férias de toda a empresa." : "Saldos, prazos e pedidos de férias da sua equipe."}</p>
        </div>
        {team.canManage ? <TrackingSinceButton value={team.trackingSince} today={team.today} /> : null}
      </header>
      <section aria-label="Indicadores de férias" className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <Kpi label="Férias vencidas" value={team.kpis.expired} hint="pessoas com prazo encerrado" icon={CalendarX2} tone="bg-red-100 text-red-700" />
        <Kpi label="A vencer" value={team.kpis.expiring} hint="último início em até 60 dias" icon={AlarmClock} tone="bg-orange-100 text-orange-700" />
        <Kpi label="Pedidos em análise" value={team.kpis.pending} hint="aguardando a gestão direta" icon={ClipboardList} tone="bg-yellow-100 text-yellow-800" />
        <Kpi label="Em férias agora" value={team.kpis.onVacation} hint={`${team.kpis.upcoming} saem nos próximos 30 dias`} icon={Plane} tone="bg-blue-100 text-blue-700" />
      </section>
      {withoutHireDate ? (
        <Alert
          tone="warning"
          title={withoutHireDate === 1 ? "1 pessoa está sem data de admissão" : `${withoutHireDate} pessoas estão sem data de admissão`}
          action={
            <Link href={"/gestao/ferias?filtro=sem-admissao" as Route} className="text-body-sm font-semibold text-purple-600 underline-offset-2 hover:underline">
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
        items={TABS.map((t) => ({ ...t, label: t.value === "solicitacoes" && team.kpis.pending ? `${t.label} (${team.kpis.pending})` : t.label, href: (t.value === "visao-geral" ? "/gestao/ferias" : `/gestao/ferias?aba=${t.value}`) as Route }))}
      />
      {tab === "visao-geral" ? <VacationTeamTable key={onlyWithoutHireDate ? "sem-admissao" : "todos"} members={team.members} today={team.today} initialFilter={onlyWithoutHireDate ? "sem-admissao" : "todos"} /> : null}
      {tab === "solicitacoes" ? <PendingRequests requests={team.pending} managers={managers} /> : null}
      {tab === "mapa" ? <VacationMap members={team.members} entries={team.calendar} today={team.today} /> : null}
    </div>
  );
}
