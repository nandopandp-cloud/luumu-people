import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { Avatar } from "@/design-system/components/avatar";
import { Skeleton } from "@/design-system/components/feedback";
import { Breadcrumb } from "@/design-system/components/navigation";
import { HireDateButton, RecordVacationButton } from "@/features/vacations/actions";
import { brDate } from "@/features/vacations/labels";
import { VacationOverviewView } from "@/features/vacations/overview";
import { requirePermission } from "@/server/dal";
import { HttpError } from "@/server/http/errors";
import { getVacationOverview, type VacationOverview } from "@/server/modules/vacations/service";

export const metadata: Metadata = { title: "Férias da pessoa" };

export default function PersonVacationsPage({ params }: PageProps<"/gestao/ferias/[userId]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[480px] rounded-xl" />}>
      <Person params={params} />
    </Suspense>
  );
}

async function Person({ params }: { params: PageProps<"/gestao/ferias/[userId]">["params"] }) {
  const actor = await requirePermission("vacation.read");
  const { userId } = await params;
  if (!z.uuid().safeParse(userId).success) notFound();
  let overview: VacationOverview;
  try {
    overview = await getVacationOverview(actor, userId);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  }
  const { person } = overview;
  return (
    <div>
      <Breadcrumb items={[{ label: "Férias", href: "/gestao/ferias" }, { label: person.name }]} />
      <header className="mb-6 mt-6 flex flex-wrap items-center gap-4">
        <Avatar name={person.name} src={person.image} size="lg" />
        <div className="min-w-0">
          <h1 className="text-h1 font-extrabold tracking-[-0.02em] text-neutral-900">{person.name}</h1>
          <p className="text-body text-neutral-600">
            {[person.position, person.orgUnit, person.hireDate ? `na empresa desde ${brDate(person.hireDate)}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
      </header>
      <VacationOverviewView
        overview={overview}
        setup={overview.canSetHireDate ? <HireDateButton userId={person.id} personName={person.name} value={null} today={overview.today} /> : null}
        actions={
          overview.canRecord || overview.canSetHireDate ? (
            <>
              {overview.canRecord ? <RecordVacationButton userId={person.id} personName={person.name} periods={overview.periods} entries={overview.entries} today={overview.today} /> : null}
              {overview.canSetHireDate && person.hireDate ? <HireDateButton userId={person.id} personName={person.name} value={person.hireDate} today={overview.today} /> : null}
            </>
          ) : null
        }
      />
    </div>
  );
}
