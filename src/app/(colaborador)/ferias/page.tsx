import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/design-system/components/feedback";
import { PageHero } from "@/features/page/page-hero";
import { RequestVacationButton } from "@/features/vacations/actions";
import { VacationOverviewView } from "@/features/vacations/overview";
import { requireActor } from "@/server/dal";
import { getVacationOverview } from "@/server/modules/vacations/service";

export const metadata: Metadata = { title: "Férias" };

/** Minhas férias: quando posso pedir, saldo, prazos, pedidos e histórico. */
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
  const overview = await getVacationOverview(actor);
  return (
    <VacationOverviewView
      overview={overview}
      actions={
        overview.canRequest && overview.debitPeriod ? (
          <RequestVacationButton period={overview.debitPeriod} entries={overview.entries} today={overview.today} managerName={overview.manager?.name ?? null} />
        ) : null
      }
    />
  );
}
