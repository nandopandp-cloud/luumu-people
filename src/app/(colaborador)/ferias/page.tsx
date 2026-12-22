import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/design-system/components/feedback";
import { PageHero } from "@/features/page/page-hero";
import { RequestVacationButton } from "@/features/vacations/actions";
import { VacationOverviewView } from "@/features/vacations/overview";
import { VacationMap } from "@/features/vacations/team";
import { requireActor } from "@/server/dal";
import { getVacationOverview, listPeerVacations } from "@/server/modules/vacations/service";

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
          ) : null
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
