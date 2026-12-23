import { Eye, Lock, MessageSquareOff, Repeat } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/design-system/components/avatar";
import { getCurrentActor } from "@/server/dal";
import { ExitViewAsButton } from "./exit-button";

/**
 * Faixa do "ver como" (docs/view-as.md), no topo dos dois ambientes enquanto a visualização
 * estiver ativa: de quem é a visão, que é só leitura e sem conversas, trocar e sair.
 */
export async function ViewAsBanner() {
  const actor = await getCurrentActor();
  if (!actor?.viewAs) return null;
  return (
    <div role="region" aria-label="Visualização como outra pessoa" className="mb-4 flex animate-fade-in flex-col gap-3 rounded-xl border border-purple-200 bg-purple-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden className="relative">
          <Avatar name={actor.user.name} src={actor.user.image} />
          <span className="absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full bg-purple-500 text-white ring-2 ring-purple-50">
            <Eye className="size-3" />
          </span>
        </span>
        <div className="min-w-0">
          <p className="truncate text-body-sm font-semibold text-neutral-900">
            Você está vendo a plataforma como <span className="text-purple-700">{actor.user.name}</span>
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-neutral-700">
            <span className="inline-flex items-center gap-1">
              <Lock aria-hidden className="size-3.5" /> Somente leitura
            </span>
            <span className="inline-flex items-center gap-1">
              <MessageSquareOff aria-hidden className="size-3.5" /> Conversas ocultas
            </span>
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Link href="/ver-como" className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-body-sm font-semibold text-purple-700 transition-colors hover:bg-purple-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500">
          <Repeat aria-hidden className="size-4" /> Trocar pessoa
        </Link>
        <ExitViewAsButton />
      </div>
    </div>
  );
}
