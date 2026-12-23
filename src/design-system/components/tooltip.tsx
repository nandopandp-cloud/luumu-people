"use client";

import { Tooltip as RadixTooltip } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../cn";

/** Tooltip — styleguide "10. Tooltip". Conteúdo complementar, nunca essencial. */
export function Tooltip({ content, children, side = "top" }: { content: ReactNode; children: ReactNode; side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <RadixTooltip.Provider delayDuration={200}>
      <RadixTooltip.Root>
        <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            side={side}
            sideOffset={8}
            className="z-50 max-w-64 rounded-md bg-neutral-900 px-3 py-2 text-caption text-white shadow-lg data-[state=delayed-open]:animate-tooltip-in data-[state=instant-open]:animate-tooltip-in"
          >
            {content}
            <RadixTooltip.Arrow className="fill-neutral-900" />
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}

/**
 * Grupo de dicas ricas: depois da primeira, passar de um gatilho para o vizinho abre a
 * próxima sem espera (ex.: as faixas de um calendário).
 */
export function TooltipGroup({ children, delay = 150 }: { children: ReactNode; delay?: number }) {
  return (
    <RadixTooltip.Provider delayDuration={delay} skipDelayDuration={400} disableHoverableContent>
      {children}
    </RadixTooltip.Provider>
  );
}

/**
 * Dica rica: um cartão claro que abre ao passar o mouse ou focar pelo teclado (Esc fecha).
 * Só informação — nada clicável dentro. Precisa de um `TooltipGroup` acima.
 */
export function RichTooltip({
  content,
  children,
  side = "top",
  align = "center",
  className,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  className?: string;
}) {
  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          align={align}
          sideOffset={10}
          collisionPadding={12}
          className={cn(
            "z-50 w-72 rounded-xl border border-line bg-white p-4 text-body-sm text-neutral-700 shadow-lg data-[state=delayed-open]:animate-tooltip-in data-[state=instant-open]:animate-tooltip-in",
            className,
          )}
        >
          {content}
          <RadixTooltip.Arrow width={14} height={7} className="fill-white drop-shadow-[0_1px_0_var(--color-line)]" />
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
