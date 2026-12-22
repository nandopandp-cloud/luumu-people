import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/design-system/components/feedback";
import { PageHero } from "@/features/page/page-hero";
import { RequestUnavailableButton, RequestVacationButton } from "@/features/vacations/actions";
import { brDate } from "@/features/vacations/labels";
import { VacationOverviewView } from "@/features/vacations/overview";
import { VacationMap } from "@/features/vacations/team";
import { requireActor } from "@/server/dal";
import { getVacationOverview, listPeerVacations, type VacationOverview } from "@/server/modules/vacations/service";

export const metadata: Metadata = { title: "Férias" };

/** Minhas férias: quando posso pedir, saldo, prazos, pedidos e histórico; e as datas da minha área. */
export default function VacationsPage() {
  return (
    <>
      <PageHero title="Minhas férias" description="Acompanhe seu saldo, os prazos de cada período e o andamento dos seus pedidos." bubble="Descansar também faz parte do crescimento!" />
      <Suspense fallback={<Skeleton className="h-[480px] rounded-xl" />}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  const actor = await requireActor();
  const [overview, peers] = await Promise.all([getVacationOverview(actor), listPeerVacations(actor)]);
  return (
    <div className="space-y-6">
      <VacationOverviewView
        overview={overview}
        actions={
          overview.canRequest && overview.debitPeriod ? (
            <RequestVacationButton period={overview.debitPeriod} entries={overview.entries} today={overview.today} managerName={overview.manager?.name ?? null} />
          ) : (
            <RequestUnavailableButton reason={unavailableReason(overview)} />
          )
        }
      />
      {peers.orgUnit && peers.members.length ? (
        <VacationMap
          members={peers.members}
          entries={peers.entries}
          today={peers.today}
          title={`Férias da área ${peers.orgUnit}`}
          description="Férias aprovadas dos colegas da sua área, para combinar as ausências do time."
          showPending={false}
        />
      ) : null}
    </div>
  );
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
