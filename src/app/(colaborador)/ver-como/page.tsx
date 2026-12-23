import type { Metadata } from "next";
import { Eye } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, CardHeader } from "@/design-system/components/card";
import { Skeleton } from "@/design-system/components/feedback";
import { ViewAsPicker } from "@/features/view-as/picker";
import { requireActor } from "@/server/dal";
import { listViewAsPeople } from "@/server/modules/view-as/service";

export const metadata: Metadata = { title: "Ver como" };

/**
 * "Ver como" (docs/view-as.md): só para quem tem a concessão individual; para os demais, a
 * página não existe (404). A visão aberta é somente leitura e não inclui as conversas.
 */
export default function ViewAsPage() {
  return (
    <>
      <header className="mb-6 flex items-center gap-4">
        <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-purple-100 text-purple-600">
          <Eye className="size-7" />
        </span>
        <div>
          <h1 className="text-h1 font-extrabold tracking-[-0.02em] text-neutral-900">Ver como</h1>
          <p className="text-body-sm text-neutral-700">Navegue pela plataforma na visão de outra pessoa da empresa.</p>
        </div>
      </header>
      <Suspense fallback={<Skeleton className="h-[480px] rounded-xl" />}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  const actor = await requireActor();
  if (!actor.canViewAs) notFound();
  const people = await listViewAsPeople(actor);
  return (
    <Card className="p-5 sm:p-6">
      <CardHeader
        title="Escolha a pessoa"
        description="Veja a plataforma na visão de qualquer pessoa da empresa — telas, permissões e dados dela —, para conferir o que cada uma enxerga. Somente leitura: nada é alterado em nome da pessoa. As conversas no chat ficam de fora."
      />
      <ViewAsPicker people={people} viewingId={actor.viewAs ? actor.userId : null} />
    </Card>
  );
}
