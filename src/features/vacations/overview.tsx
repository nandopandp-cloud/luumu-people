import { CalendarClock, CalendarDays, Hourglass, Plane, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/design-system/components/badge";
import { Card, CardHeader } from "@/design-system/components/card";
import { EmptyState } from "@/design-system/components/empty-state";
import { Alert } from "@/design-system/components/feedback";
import { Progress } from "@/design-system/components/progress";
import { Table, Td, Th, THead, Tr } from "@/design-system/components/table";
import { cn } from "@/design-system/cn";
import { daysBetween, VACATION_RULES, type AcquisitionPeriod } from "@/lib/vacations";
import type { VacationOverview } from "@/server/modules/vacations/service";
import { CancelVacationButton, DecisionButtons } from "./actions";
import { ApprovalSteps } from "./approval";
import { brDate, dateRange, deadlineText, PERIOD_STATUS, plural, REQUEST_STATUS } from "./labels";

function Kpi({ label, value, hint, icon: Icon, tone }: { label: string; value: ReactNode; hint?: ReactNode; icon: LucideIcon; tone: string }) {
  return (
    <div className="card flex items-center gap-4 p-5">
      <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-full", tone)}>
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-body-sm text-neutral-600">{label}</p>
        <p className="text-h3 font-bold text-neutral-900">{value}</p>
        {hint ? <p className="text-caption text-neutral-600">{hint}</p> : null}
      </div>
    </div>
  );
}

/** Período mais urgente com saldo (o que vence primeiro). */
function urgent(periods: AcquisitionPeriod[]) {
  return periods.find((p) => p.status !== "accruing" && p.remainingDays > 0) ?? null;
}

/**
 * Férias de uma pessoa: indicadores, avisos (elegibilidade, vencidas, a vencer),
 * períodos aquisitivos e o histórico de pedidos. `self` muda o tom dos textos.
 */
export function VacationOverviewView({ overview, actions, setup }: { overview: VacationOverview; actions?: ReactNode; setup?: ReactNode }) {
  const { periods, today } = overview;
  const self = overview.isSelf;
  const next = urgent(periods);
  const current = periods.find((p) => p.status === "accruing") ?? null;

  if (overview.missingHireDate) {
    return (
      <Card>
        <EmptyState
          title="Data de admissão não informada"
          description={
            self
              ? "Seu saldo e seus prazos de férias aparecem assim que sua gestão direta informar a sua data de admissão."
              : "Informe a data de admissão para calcular os períodos aquisitivos, o saldo e os prazos. Depois, lance as férias que já foram tiradas."
          }
          action={setup ?? actions}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <section aria-label="Resumo das férias" className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <Kpi
          label="Saldo disponível"
          value={plural(overview.availableDays, "dia", "dias")}
          hint={overview.eligible ? "para pedir agora" : `a partir de ${brDate(overview.eligibleFrom)}`}
          icon={CalendarDays}
          tone="bg-purple-100 text-purple-600"
        />
        <Kpi
          label={overview.onVacation ? "Em férias" : "Próximas férias"}
          value={overview.nextVacation ? dateRange(overview.nextVacation.startDate, overview.nextVacation.endDate) : "Nenhuma agendada"}
          hint={overview.nextVacation ? plural(overview.nextVacation.days, "dia", "dias") : undefined}
          icon={Plane}
          tone="bg-blue-100 text-blue-700"
        />
        <Kpi
          label="Prazo para tirar"
          value={next ? brDate(next.concessionEnd) : "Sem pendências"}
          hint={next ? `${deadlineText(next.daysToDeadline)} · comece até ${brDate(next.latestStart)}` : "nenhum saldo a vencer"}
          icon={CalendarClock}
          tone={next && (next.status === "expired" || next.status === "expiring") ? "bg-pink-100 text-pink-700" : "bg-green-100 text-green-700"}
        />
        <Kpi
          label="Próximo período"
          value={current ? brDate(current.acquiredOn) : "—"}
          hint={current ? `+${VACATION_RULES.entitlementDays} dias ao completar ${dateRange(current.start, current.end)}` : undefined}
          icon={Hourglass}
          tone="bg-yellow-100 text-yellow-800"
        />
      </section>

      <Notices overview={overview} next={next} />

      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <PeriodsCard periods={periods} today={today} />
        <RulesCard approval={overview.approvalPath} />
      </div>

      <HistoryCard overview={overview} />
    </div>
  );
}

function Notices({ overview, next }: { overview: VacationOverview; next: AcquisitionPeriod | null }) {
  const self = overview.isSelf;
  const notices: ReactNode[] = [];
  if (!overview.eligible && overview.eligibleFrom && overview.person.hireDate) {
    const total = daysBetween(overview.person.hireDate, overview.eligibleFrom);
    const done = daysBetween(overview.person.hireDate, overview.today);
    notices.push(
      <Alert key="eligible" tone="info" title={self ? `Você poderá solicitar férias a partir de ${brDate(overview.eligibleFrom)}` : `Poderá solicitar férias a partir de ${brDate(overview.eligibleFrom)}`}>
        <p>Férias são liberadas depois de 12 meses de empresa (período aquisitivo completo).</p>
        <Progress className="mt-2 max-w-sm" value={(done / total) * 100} label="Progresso do primeiro período aquisitivo" />
      </Alert>,
    );
  }
  const expired = overview.periods.filter((p) => p.status === "expired");
  if (expired.length) {
    const days = expired.reduce((sum, p) => sum + p.remainingDays, 0);
    notices.push(
      <Alert key="expired" tone="error" title={`${plural(days, "dia", "dias")} de férias vencidos`}>
        {self ? "O prazo para tirar parte das suas férias terminou. Combine as datas com a sua gestão o quanto antes." : "O prazo terminou sem o gozo completo. A empresa deve pagar esses dias em dobro: combine as datas o quanto antes."}
      </Alert>,
    );
  } else if (next?.status === "expiring") {
    notices.push(
      <Alert key="expiring" tone="warning" title={`Férias a vencer: comece até ${brDate(next.latestStart)}`}>
        {plural(next.remainingDays, "dia", "dias")} do período {dateRange(next.start, next.end)} precisam ser tirados até {brDate(next.concessionEnd)}.
      </Alert>,
    );
  }
  return notices.length ? <div className="space-y-3">{notices}</div> : null;
}

function PeriodsCard({ periods, today }: { periods: AcquisitionPeriod[]; today: string }) {
  return (
    <Card className="p-5 sm:p-6">
      <CardHeader title="Períodos aquisitivos" description="A cada 12 meses de empresa você ganha 30 dias, que precisam ser tirados nos 12 meses seguintes (prazo)." />
      {periods.length === 0 ? (
        <EmptyState compact title="Nenhum período ainda" />
      ) : (
        <Table>
          <caption className="sr-only">Períodos aquisitivos, saldos e prazos</caption>
          <THead>
            <tr>
              <Th>Período aquisitivo</Th>
              <Th>Prazo para tirar</Th>
              <Th className="text-right">Gozados</Th>
              <Th className="text-right">Agendados</Th>
              <Th className="text-right">Em análise</Th>
              <Th className="text-right">Saldo</Th>
              <Th>Situação</Th>
            </tr>
          </THead>
          <tbody>
            {[...periods].reverse().map((p) => {
              const status = PERIOD_STATUS[p.status];
              return (
                <Tr key={p.start}>
                  <Td data-label="Período aquisitivo" className="font-medium text-neutral-900">
                    {dateRange(p.start, p.end)}
                  </Td>
                  <Td data-label="Prazo para tirar">
                    {p.status === "accruing" ? (
                      <span className="text-neutral-600">libera em {brDate(p.acquiredOn)}</span>
                    ) : (
                      <>
                        até {brDate(p.concessionEnd)}
                        {p.remainingDays > 0 ? <span className="block text-caption text-neutral-600">{p.concessionEnd >= today ? `comece até ${brDate(p.latestStart)}` : deadlineText(p.daysToDeadline)}</span> : null}
                      </>
                    )}
                  </Td>
                  <Td data-label="Gozados" className="text-right tabular-nums">
                    {p.takenDays}
                  </Td>
                  <Td data-label="Agendados" className="text-right tabular-nums">
                    {p.scheduledDays}
                    {p.abonoDays ? <span className="block text-caption text-neutral-600">+{p.abonoDays} vendidos</span> : null}
                  </Td>
                  <Td data-label="Em análise" className="text-right tabular-nums">
                    {p.pendingDays}
                  </Td>
                  <Td data-label="Saldo" className="text-right font-semibold tabular-nums text-neutral-900">
                    {p.status === "accruing" ? "—" : p.availableDays}
                  </Td>
                  <Td data-label="Situação">
                    <Badge tone={status.tone} title={status.hint}>
                      {status.label}
                    </Badge>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function RulesCard({ approval }: { approval: VacationOverview["approvalPath"] }) {
  const R = VACATION_RULES;
  return (
    <Card className="p-5 sm:p-6" as="aside">
      <CardHeader title="Como funciona" />
      <ul className="space-y-3 text-body-sm text-neutral-700">
        <li>
          <strong className="text-neutral-900">Quando pedir:</strong> depois de 12 meses de empresa, com pelo menos {R.minAdvanceDays} dias de antecedência.
        </li>
        <li>
          <strong className="text-neutral-900">Quem aprova:</strong>{" "}
          {approval.auto
            ? "ninguém — Head, Diretoria e C-level têm as férias aprovadas na hora."
            : approval.approvers.length
              ? `${approval.approvers.map((a) => a.name).join(" e depois ")}${approval.approvers.length > 1 ? ", nessa ordem (a gestão sobe até a Gerência ou acima)" : ""}.`
              : "o time de Gente & Gestão (sem gestão cadastrada)."}
        </li>
        <li>
          <strong className="text-neutral-900">Dividir:</strong> em até {R.maxParts} partes — uma com {R.mainPartMinDays} dias ou mais e as outras com pelo menos {R.partMinDays}.
        </li>
        <li>
          <strong className="text-neutral-900">Início:</strong> de segunda a quinta-feira (nunca nos dois dias antes do descanso semanal).
        </li>
        <li>
          <strong className="text-neutral-900">Vender dias:</strong> até {R.maxAbonoDays} dias (1/3) por período, numa das partes.
        </li>
      </ul>
    </Card>
  );
}

function HistoryCard({ overview }: { overview: VacationOverview }) {
  const { requests } = overview;
  return (
    <Card className="p-5 sm:p-6">
      <CardHeader title="Histórico de férias" description="Pedidos, aprovações e férias lançadas pela gestão ou pelo time de Gente & Gestão." />
      {requests.length === 0 ? (
        <EmptyState compact title="Nenhuma férias registrada ainda" description={overview.isSelf ? "Seus pedidos e férias aparecem aqui." : undefined} />
      ) : (
        <Table>
          <caption className="sr-only">Histórico de férias</caption>
          <THead>
            <tr>
              <Th>Férias</Th>
              <Th className="text-right">Dias</Th>
              <Th>Período aquisitivo</Th>
              <Th>Situação</Th>
              <Th>Decisão</Th>
              <Th className="text-right">
                <span className="sr-only">Ações</span>
              </Th>
            </tr>
          </THead>
          <tbody>
            {requests.map((r) => {
              const status = REQUEST_STATUS[r.status];
              const decided = r.status === "cancelled" ? r.cancelledByName : r.decidedByName;
              const when = r.status === "cancelled" ? r.cancelledAt : r.decidedAt;
              return (
                <Tr key={r.id}>
                  <Td data-label="Férias" className="font-medium text-neutral-900">
                    {dateRange(r.startDate, r.endDate)}
                    {r.note ? <span className="block max-w-xs truncate text-caption font-normal text-neutral-600" title={r.note}>“{r.note}”</span> : null}
                  </Td>
                  <Td data-label="Dias" className="text-right tabular-nums">
                    {r.days}
                    {r.abonoDays ? <span className="block text-caption text-neutral-600">+{r.abonoDays} vendidos</span> : null}
                  </Td>
                  <Td data-label="Período aquisitivo">{brDate(r.acquisitionStart)}</Td>
                  <Td data-label="Situação">
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={status.tone}>{status.label}</Badge>
                      {r.source === "record" ? <Badge tone="neutral">Lançada</Badge> : null}
                      {r.exceedsDeadline && (r.status === "pending" || r.status === "approved") ? <Badge tone="orange">Após o prazo</Badge> : null}
                    </span>
                  </Td>
                  <Td data-label="Decisão" className="text-caption text-neutral-600">
                    {decided ? (
                      <>
                        {decided}
                        {when ? `, ${when.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : ""}
                        {r.decisionNote ? <span className="block max-w-xs truncate" title={r.decisionNote}>“{r.decisionNote}”</span> : null}
                      </>
                    ) : r.status === "pending" || r.autoApproved ? (
                      <ApprovalSteps request={r} compact />
                    ) : (
                      "—"
                    )}
                  </Td>
                  <Td data-label="Ações" className="text-right">
                    <span className="inline-flex flex-wrap justify-end gap-2">
                      {r.canDecide ? <DecisionButtons request={{ id: r.id, name: overview.person.name, startDate: r.startDate, endDate: r.endDate, days: r.days, nextAfterApproval: r.nextAfterApproval }} /> : null}
                      {r.canCancel ? <CancelVacationButton request={{ id: r.id, startDate: r.startDate, endDate: r.endDate, days: r.days }} /> : null}
                    </span>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
