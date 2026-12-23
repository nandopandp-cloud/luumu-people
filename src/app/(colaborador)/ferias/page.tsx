import type { Metadata } from "next";
import type { Route } from "next";
import { Suspense } from "react";
import { Card } from "@/design-system/components/card";
import { EmptyState } from "@/design-system/components/empty-state";
import { Skeleton } from "@/design-system/components/feedback";
import { RequestUnavailableButton, RequestVacationButton } from "@/features/vacations/actions";
import { VacationHistory } from "@/features/vacations/history";
import { brDate } from "@/features/vacations/labels";
import { CurrentPeriodCard, NextPeriodCard, VACATION_TABS, VacationNotice, VacationSummary, VacationTabs, VacationsHero, type VacationTab } from "@/features/vacations/my-vacations";
import { currentPeriod, nextPeriod } from "@/features/vacations/periods";
import { TeamCalendar } from "@/features/vacations/team-calendar";
import { requireActor } from "@/server/dal";
import { getTeamCalendar, getVacationOverview, type VacationOverview } from "@/server/modules/vacations/service";

export const metadata: Metadata = { title: "Férias" };

type SP = PageProps<"/ferias">["searchParams"];
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * Minhas férias: saldo, vencidas, próximas férias e o período em aquisição; e três abas —
 * Meus períodos (período atual, próximo e o mês do time), Calendário do time e Histórico.
 */
export default function VacationsPage({ searchParams }: PageProps<"/ferias">) {
  return (
    <>
      <VacationsHero />
      <Suspense fallback={<Skeleton className="h-[480px] rounded-xl" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Content({ searchParams }: { searchParams: SP }) {
  const [actor, sp] = await Promise.all([requireActor(), searchParams]);
  const raw = first(sp.aba);
  const tab: VacationTab = VACATION_TABS.some((t) => t.value === raw) ? (raw as VacationTab) : "periodos";
  const [overview, calendar] = await Promise.all([getVacationOverview(actor), tab === "historico" ? null : getTeamCalendar(actor)]);
  const current = currentPeriod(overview.periods);
  const next = nextPeriod(overview.periods, current);

  const action =
    overview.canRequest && overview.debitPeriod ? (
      <RequestVacationButton size="lg" period={overview.debitPeriod} following={overview.requestPool.slice(1)} entries={overview.entries} today={overview.today} approval={overview.approvalPath} />
    ) : (
      <RequestUnavailableButton size="lg" reason={unavailableReason(overview)} />
    );

  return (
    <>
      {overview.missingHireDate ? null : <VacationSummary overview={overview} />}
      <VacationNotice overview={overview} detailsHref={(status) => `/ferias?aba=historico&status=${status}` as Route} />
      <VacationTabs current={tab} action={action} />

      {tab === "periodos" ? (
        <div className="space-y-6">
          {overview.missingHireDate ? (
            <Card>
              <EmptyState title="Data de admissão não informada" description={unavailableReason(overview)} />
            </Card>
          ) : current ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
              <CurrentPeriodCard period={current} today={overview.today} message={periodMessage(overview)} />
              {next ? <NextPeriodCard period={next} /> : null}
            </div>
          ) : null}
          {calendar ? <TeamCalendar variant="compact" members={calendar.members} entries={calendar.entries} today={calendar.today} expired={calendar.expired} orgUnit={calendar.orgUnit} /> : null}
        </div>
      ) : null}

      {tab === "calendario" && calendar ? (
        <TeamCalendar variant="full" members={calendar.members} entries={calendar.entries} today={calendar.today} expired={calendar.expired} orgUnit={calendar.orgUnit} />
      ) : null}

      {tab === "historico" ? <VacationHistory periods={overview.periods} requests={overview.requests} today={overview.today} currentStart={current?.start ?? null} initialStatus={first(sp.status)} /> : null}
    </>
  );
}

/** Frase do "Período atual": se já dá para pedir ou o que falta. */
function periodMessage(overview: VacationOverview) {
  if (overview.canRequest) return "Você já pode solicitar suas férias.";
  if (!overview.eligible && overview.eligibleFrom) return `Você poderá solicitar a partir de ${brDate(overview.eligibleFrom)}, quando completar 12 meses de empresa.`;
  return "Todo o saldo deste período já foi pedido ou agendado.";
}

/** Por que ainda não dá para pedir, e o que destrava. */
function unavailableReason(overview: VacationOverview) {
  if (overview.missingHireDate) {
    const who = overview.manager?.name ? `${overview.manager.name}, sua gestão direta,` : "O time de Gente & Gestão";
    return `Sua data de admissão ainda não foi informada. ${who} precisa informá-la; aí seu saldo e seus prazos aparecem aqui e você já pode pedir.`;
  }
  if (!overview.eligible && overview.eligibleFrom) return `Você poderá pedir a partir de ${brDate(overview.eligibleFrom)}, quando completar 12 meses de empresa.`;
  const next = overview.periods.find((p) => p.status === "accruing");
  return `Você não tem saldo para pedir agora: todo o saldo já foi pedido ou tirado.${next ? ` Seu próximo período de 30 dias completa em ${brDate(next.acquiredOn)}.` : ""}`;
}
