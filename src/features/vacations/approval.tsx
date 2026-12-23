import { ArrowDown, Check, Clock, Sparkles } from "lucide-react";
import type { VacationRequestView } from "@/server/modules/vacations/service";
import { cn } from "@/design-system/cn";

type Approval = Pick<VacationRequestView, "status" | "steps" | "awaiting" | "nextAfterApproval"> & { autoApproved?: boolean };

const GG = "o time de Gente & Gestão";
const dateOf = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** "Aguardando Fábio Monteiro" (ou o G&G, sem gestão cadastrada). */
export function awaitingLabel(r: Pick<Approval, "awaiting">) {
  return `Aguardando ${r.awaiting?.name ?? GG}`;
}

/**
 * Andamento da aprovação de um pedido: etapas cumpridas (quem aprovou e quando; "no lugar
 * de" quando o G&G cobriu), com quem está agora e quem vem depois. Pedido de liderança
 * executiva: aprovado na hora.
 */
export function ApprovalSteps({ request: r, compact = false, className }: { request: Approval; compact?: boolean; className?: string }) {
  if (r.autoApproved) {
    return (
      <p className={cn("flex items-center gap-1.5 text-caption text-neutral-600", className)}>
        <Sparkles aria-hidden className="size-3.5 text-purple-600" /> Aprovação automática (Head, Diretoria ou C-level)
      </p>
    );
  }
  const pending = r.status === "pending";
  if (!r.steps.length && !pending) return null;
  return (
    <ol className={cn("space-y-1 text-caption", className)} aria-label="Etapas da aprovação">
      {r.steps.map((s) => (
        <li key={s.step} className="flex items-start gap-1.5 text-neutral-700">
          <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-green-600" />
          <span>
            <strong className="font-semibold text-neutral-900">{s.approvedByName}</strong> aprovou
            {s.onBehalf ? ` no lugar de ${s.ownerName ?? "a gestão"}` : ""}
            {compact ? "" : ` em ${dateOf(s.createdAt)}`}
            {!compact && s.note ? <span className="block text-neutral-600">“{s.note}”</span> : null}
          </span>
        </li>
      ))}
      {pending ? (
        <li className="flex items-start gap-1.5 font-semibold text-yellow-800">
          <Clock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{awaitingLabel(r)}</span>
        </li>
      ) : null}
      {pending && r.nextAfterApproval ? (
        <li className="flex items-start gap-1.5 text-neutral-600">
          <ArrowDown aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>Depois: {r.nextAfterApproval}</span>
        </li>
      ) : null}
    </ol>
  );
}
