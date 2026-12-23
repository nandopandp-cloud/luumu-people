"use client";

import { Ban, CalendarCheck2, CalendarClock, CalendarDays, CalendarX2, Clock3, Download, Eye, Hourglass, Info, MoreVertical, TreePalm, TriangleAlert, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/design-system/components/badge";
import { Button, IconButton } from "@/design-system/components/button";
import { Modal } from "@/design-system/components/dialog";
import { EmptyState } from "@/design-system/components/empty-state";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/design-system/components/menu";
import { Select } from "@/design-system/components/select";
import { Table, Td, Th, THead, Tr } from "@/design-system/components/table";
import { cn } from "@/design-system/cn";
import type { AcquisitionPeriod } from "@/lib/vacations";
import type { VacationRequestView } from "@/server/modules/vacations/service";
import { CancelVacationButton } from "./actions";
import { ApprovalSteps, awaitingLabel } from "./approval";
import { brDate, deadlineText, plural } from "./labels";

type Tone = "purple" | "orange" | "green" | "yellow" | "blue" | "red" | "neutral";

/** Situação de cada linha do histórico (pedido/férias ou saldo de um período). */
export const HISTORY_STATUS = {
  "em-andamento": { label: "Em andamento", tone: "blue", icon: CalendarDays, iconTone: "bg-purple-50 text-purple-600" },
  "a-vencer": { label: "A vencer", tone: "orange", icon: Clock3, iconTone: "bg-orange-50 text-orange-600" },
  vencido: { label: "Vencido", tone: "red", icon: TriangleAlert, iconTone: "bg-red-50 text-red-700" },
  "em-aquisicao": { label: "Em aquisição", tone: "neutral", icon: Hourglass, iconTone: "bg-neutral-100 text-neutral-600" },
  "em-analise": { label: "Em análise", tone: "yellow", icon: Hourglass, iconTone: "bg-yellow-100 text-yellow-800" },
  agendado: { label: "Agendado", tone: "purple", icon: CalendarClock, iconTone: "bg-purple-50 text-purple-600" },
  "em-gozo": { label: "Em gozo", tone: "purple", icon: TreePalm, iconTone: "bg-purple-50 text-purple-600" },
  concluido: { label: "Concluído", tone: "green", icon: CalendarCheck2, iconTone: "bg-green-50 text-green-700" },
  recusado: { label: "Recusado", tone: "red", icon: CalendarX2, iconTone: "bg-red-50 text-red-700" },
  cancelado: { label: "Cancelado", tone: "neutral", icon: Ban, iconTone: "bg-neutral-100 text-neutral-600" },
} satisfies Record<string, { label: string; tone: Tone; icon: LucideIcon; iconTone: string }>;
type HistoryStatus = keyof typeof HISTORY_STATUS;

type Row = {
  key: string;
  period: AcquisitionPeriod;
  /** Férias/pedido; sem ela, a linha é o saldo do período. */
  entry: VacationRequestView | null;
  status: HistoryStatus;
  days: number;
  note: string | null;
};

function entryStatus(e: VacationRequestView, today: string): HistoryStatus {
  if (e.status === "pending") return "em-analise";
  if (e.status === "rejected") return "recusado";
  if (e.status === "cancelled") return "cancelado";
  if (e.endDate < today) return "concluido";
  return e.startDate <= today ? "em-gozo" : "agendado";
}

function balanceStatus(p: AcquisitionPeriod): HistoryStatus {
  if (p.status === "accruing") return "em-aquisicao";
  if (p.status === "expired") return "vencido";
  return p.status === "expiring" ? "a-vencer" : "em-andamento";
}

/** Uma linha de saldo por período (o que falta tirar, ou o que está em aquisição) e uma por pedido. */
export function historyRows(periods: AcquisitionPeriod[], requests: VacationRequestView[], today: string, currentStart: string | null): Row[] {
  return [...periods]
    .sort((a, b) => b.start.localeCompare(a.start))
    .flatMap((p) => {
      const mine = requests.filter((r) => r.acquisitionStart === p.start).sort((a, b) => b.startDate.localeCompare(a.startDate));
      const rows: Row[] = [];
      if (p.status === "accruing" || p.remainingDays > 0) {
        const status = balanceStatus(p);
        const note = p.start === currentStart ? "Período atual" : status === "vencido" ? "Férias não usufruídas" : status === "em-aquisicao" ? "Em aquisição" : null;
        rows.push({ key: `saldo-${p.start}`, period: p, entry: null, status, days: p.status === "accruing" ? p.entitledDays : p.remainingDays, note });
      }
      for (const r of mine) rows.push({ key: r.id, period: p, entry: r, status: entryStatus(r, today), days: r.days, note: r.status === "pending" ? awaitingLabel(r) : null });
      return rows;
    });
}

const range = (start: string, end: string) => `${brDate(start)} – ${brDate(end)}`;
const dateOf = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const csvCell = (value: string | number) => {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[;"\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

function downloadCsv(rows: Row[]) {
  const header = ["Período aquisitivo", "Período de férias", "Dias", "Dias vendidos", "Status", "Solicitação"];
  const lines = rows.map((r) => [
    range(r.period.start, r.period.end),
    r.entry ? range(r.entry.startDate, r.entry.endDate) : "",
    r.days,
    r.entry?.abonoDays ?? 0,
    HISTORY_STATUS[r.status].label,
    r.entry ? dateOf(r.entry.createdAt) : "",
  ]);
  const body = "\uFEFF" + [header, ...lines].map((l) => l.map(csvCell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "historico-de-ferias.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
      <dt className="text-neutral-600">{label}</dt>
      <dd className="text-right font-medium text-neutral-900">{children}</dd>
    </div>
  );
}

function RowDetails({ row, onClose }: { row: Row; onClose: () => void }) {
  const { period: p, entry: e } = row;
  const status = HISTORY_STATUS[row.status];
  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={e ? `Férias de ${range(e.startDate, e.endDate)}` : `Período ${range(p.start, p.end)}`}
      description={e ? `Período aquisitivo ${range(p.start, p.end)}` : "Direito, uso e prazo deste período aquisitivo."}
      footer={
        <>
          {e?.canCancel ? <CancelVacationButton request={{ id: e.id, startDate: e.startDate, endDate: e.endDate, days: e.days }} /> : null}
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
        </>
      }
    >
      <dl className="text-body-sm">
        <Detail label="Situação">
          <Badge tone={status.tone}>{status.label}</Badge>
        </Detail>
        {e ? (
          <>
            <Detail label="Dias de descanso">{plural(e.days, "dia", "dias")}</Detail>
            {e.abonoDays ? <Detail label="Dias vendidos">{plural(e.abonoDays, "dia", "dias")}</Detail> : null}
            <Detail label={e.source === "record" ? "Lançada em" : "Pedido em"}>
              {dateOf(e.createdAt)}
              {e.source === "record" && e.requestedByName ? <span className="block text-caption font-normal text-neutral-600">por {e.requestedByName}</span> : null}
            </Detail>
            {e.source === "request" && (e.autoApproved || e.steps.length || e.status === "pending") ? (
              <Detail label="Aprovação">
                <ApprovalSteps request={e} className="font-normal" />
              </Detail>
            ) : null}
            {e.status === "rejected" && e.decidedByName ? (
              <Detail label="Recusada por">
                {e.decidedByName}
                {e.decidedAt ? <span className="block text-caption font-normal text-neutral-600">{dateOf(e.decidedAt)}</span> : null}
              </Detail>
            ) : null}
            {e.status !== "rejected" && e.decidedByName && !e.steps.length ? (
              <Detail label="Aprovada por">
                {e.decidedByName}
                {e.decidedAt ? <span className="block text-caption font-normal text-neutral-600">{dateOf(e.decidedAt)}</span> : null}
              </Detail>
            ) : null}
            {e.cancelledByName ? (
              <Detail label="Cancelada por">
                {e.cancelledByName}
                {e.cancelledAt ? <span className="block text-caption font-normal text-neutral-600">{dateOf(e.cancelledAt)}</span> : null}
              </Detail>
            ) : null}
            {e.note ? <Detail label="Mensagem do pedido">“{e.note}”</Detail> : null}
            {e.decisionNote ? <Detail label="Comentário da decisão">“{e.decisionNote}”</Detail> : null}
            {e.exceedsDeadline && (e.status === "pending" || e.status === "approved") ? <Detail label="Prazo">Termina depois do prazo do período</Detail> : null}
          </>
        ) : (
          <>
            <Detail label="Direito">{plural(p.entitledDays, "dia", "dias")}</Detail>
            {p.status === "accruing" ? (
              <Detail label="Completa em">{brDate(p.acquiredOn)}</Detail>
            ) : (
              <>
                <Detail label="Gozados">{plural(p.takenDays, "dia", "dias")}</Detail>
                <Detail label="Agendados">{plural(p.scheduledDays, "dia", "dias")}</Detail>
                {p.abonoDays ? <Detail label="Vendidos">{plural(p.abonoDays, "dia", "dias")}</Detail> : null}
                {p.pendingDays ? <Detail label="Em análise">{plural(p.pendingDays, "dia", "dias")}</Detail> : null}
                <Detail label="Saldo">{plural(p.remainingDays, "dia", "dias")}</Detail>
                <Detail label="Prazo para tirar">
                  até {brDate(p.concessionEnd)}
                  <span className="block text-caption font-normal text-neutral-600">{p.status === "expired" ? deadlineText(p.daysToDeadline) : p.latestStart ? `comece até ${brDate(p.latestStart)}` : deadlineText(p.daysToDeadline)}</span>
                </Detail>
              </>
            )}
          </>
        )}
      </dl>
    </Modal>
  );
}

/** Histórico de férias: períodos aquisitivos, como foram usados, pedidos e situação. */
export function VacationHistory({ periods, requests, today, currentStart, initialStatus }: { periods: AcquisitionPeriod[]; requests: VacationRequestView[]; today: string; currentStart: string | null; initialStatus?: string }) {
  const rows = useMemo(() => historyRows(periods, requests, today, currentStart), [periods, requests, today, currentStart]);
  const statuses = [...new Set(rows.map((r) => r.status))];
  const [period, setPeriod] = useState("");
  const [status, setStatus] = useState(initialStatus && statuses.includes(initialStatus as HistoryStatus) ? initialStatus : "");
  const [open, setOpen] = useState<Row | null>(null);
  const visible = rows.filter((r) => (!period || r.period.start === period) && (!status || r.status === status));

  return (
    <section aria-labelledby="historico-titulo" className="card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="historico-titulo" className="text-h2 font-bold tracking-[-0.01em] text-neutral-900">
            Histórico de férias
          </h2>
          <p className="mt-0.5 text-body-sm text-neutral-700">Consulte todos os seus períodos de férias, solicitações e status.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Select aria-label="Período aquisitivo" className="w-56 rounded-xl" value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="">Todos os períodos</option>
            {[...periods].reverse().map((p) => (
              <option key={p.start} value={p.start}>
                {range(p.start, p.end)}
              </option>
            ))}
          </Select>
          <Select aria-label="Status" className="w-48 rounded-xl" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos os status</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {HISTORY_STATUS[s].label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState compact title={rows.length ? "Nada com esses filtros" : "Nenhum período ainda"} description={rows.length ? "Troque o período ou o status." : "Seus períodos e férias aparecem aqui."} />
      ) : (
        <Table>
          <caption className="sr-only">Histórico de férias por período aquisitivo</caption>
          <THead>
            <tr>
              <Th className="w-14">
                <span className="sr-only">Tipo</span>
              </Th>
              <Th>Período aquisitivo</Th>
              <Th>Período de férias</Th>
              <Th className="text-right">Dias</Th>
              <Th>Status</Th>
              <Th>Solicitação</Th>
              <Th className="w-12">
                <span className="sr-only">Ações</span>
              </Th>
            </tr>
          </THead>
          <tbody key={`${period}|${status}`}>
            {visible.map((r, index) => {
              const s = HISTORY_STATUS[r.status];
              const Icon = s.icon;
              return (
                <Tr
                  key={r.key}
                  onClick={() => setOpen(r)}
                  className="group cursor-pointer animate-fade-in transition-colors duration-200 [animation-fill-mode:backwards] hover:bg-purple-50/50 [&>td:first-child]:rounded-l-xl [&>td:last-child]:rounded-r-xl"
                  style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}
                >
                  <Td className="max-md:hidden md:pl-2!">
                    <span aria-hidden className={cn("flex size-11 items-center justify-center rounded-full transition-transform duration-300 ease-out-soft group-hover:scale-110 group-hover:-rotate-6", s.iconTone)}>
                      <Icon className="size-5" />
                    </span>
                  </Td>
                  <Td data-label="Período aquisitivo">
                    <span className="font-semibold text-neutral-900">{range(r.period.start, r.period.end)}</span>
                    {r.note ? <span className={cn("block text-caption", r.status === "vencido" ? "text-red-700" : "text-neutral-600")}>{r.note}</span> : null}
                  </Td>
                  <Td data-label="Período de férias" className="whitespace-nowrap">
                    {r.entry ? range(r.entry.startDate, r.entry.endDate) : "—"}
                  </Td>
                  <Td data-label="Dias" className="text-right font-semibold tabular-nums text-neutral-900">
                    {r.days}
                    {r.entry?.abonoDays ? <span className="block text-caption font-normal text-neutral-600">+{r.entry.abonoDays} vendidos</span> : null}
                  </Td>
                  <Td data-label="Status">
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </Td>
                  <Td data-label="Solicitação" className="whitespace-nowrap">
                    {r.entry ? (
                      <>
                        {dateOf(r.entry.createdAt)}
                        {r.entry.source === "record" ? <span className="block text-caption text-neutral-600">lançada pela gestão</span> : null}
                      </>
                    ) : (
                      "—"
                    )}
                  </Td>
                  <Td data-label="Ações" className="text-right md:pr-2!" onClick={(event) => event.stopPropagation()}>
                    <Menu>
                      <MenuTrigger asChild>
                        <IconButton label={`Opções de ${r.entry ? `férias de ${range(r.entry.startDate, r.entry.endDate)}` : `período ${range(r.period.start, r.period.end)}`}`} variant="plain" size="sm" className="text-neutral-700 transition-colors group-hover:bg-white group-hover:text-purple-600">
                          <MoreVertical />
                        </IconButton>
                      </MenuTrigger>
                      <MenuContent align="end">
                        <MenuItem onSelect={() => setOpen(r)}>
                          <Eye aria-hidden /> Ver detalhes
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-4 rounded-xl bg-purple-50 px-5 py-4">
        <Info aria-hidden className="size-6 shrink-0 text-purple-600" />
        <div className="min-w-0 flex-1">
          <p className="text-body-sm font-bold text-purple-700">Dica</p>
          <p className="text-body-sm text-neutral-700">O histórico mostra seus períodos aquisitivos e como as férias foram usadas. Para ver saldo, prazos, quem aprovou e os comentários, clique na linha ou abra o menu ⋮.</p>
        </div>
        <Button variant="ghost" className="group" disabled={rows.length === 0} onClick={() => downloadCsv(visible)}>
          <Download aria-hidden className="transition-transform duration-200 group-hover:translate-y-0.5" /> Exportar histórico
        </Button>
      </div>
      {open ? <RowDetails row={open} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}
