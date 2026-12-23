import { ArrowRight, CalendarDays, CalendarX2, Check, CircleCheck, Clock3, Hourglass, Info, Plane, TriangleAlert, UsersRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { Route } from "next";
import type { ReactNode } from "react";
import { Badge } from "@/design-system/components/badge";
import { Progress } from "@/design-system/components/progress";
import { Tooltip } from "@/design-system/components/tooltip";
import { cn } from "@/design-system/cn";
import { daysBetween, VACATION_RULES, type AcquisitionPeriod } from "@/lib/vacations";
import type { VacationOverview } from "@/server/modules/vacations/service";
import { brDate, dateRange, plural } from "./labels";
import { expiredDays } from "./periods";

/** Cabeçalho da página: título à esquerda e a arte da praia à direita (some em telas menores). */
export function VacationsHero() {
  return (
    <section aria-labelledby="ferias-titulo" className="relative mb-4 flex min-h-[200px] items-start gap-6 lg:min-h-[236px]">
      <div className="relative z-10 min-w-0 flex-1 pt-6">
        <p className="text-body font-medium text-neutral-700">Pessoas</p>
        <h1 id="ferias-titulo" className="mt-1 text-[2.5rem] font-extrabold leading-[1.05] tracking-[-0.03em] text-neutral-900 sm:text-display">
          Férias
        </h1>
        <p className="mt-3 max-w-[460px] text-body text-neutral-700 sm:text-[17px]">Gerencie seus períodos, solicite novas férias e acompanhe o calendário do seu time.</p>
      </div>
      <div aria-hidden className="pointer-events-none absolute -top-4 right-0 hidden w-[min(520px,52%)] lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element -- arte estática e decorativa */}
        <img src="/images/vacations/hero-beach.webp" alt="" width={1038} height={470} className="h-auto w-full animate-float" draggable={false} />
      </div>
    </section>
  );
}

function SummaryCard({ label, value, hint, icon: Icon, tone, big, index = 0 }: { label: string; value: ReactNode; hint?: ReactNode; icon: LucideIcon; tone: string; big?: boolean; index?: number }) {
  return (
    <div
      className="card group flex animate-fade-in items-center gap-4 p-5 transition-[transform,box-shadow] duration-300 ease-out-soft [animation-fill-mode:backwards] hover:-translate-y-1 hover:shadow-md"
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <span className={cn("flex size-14 shrink-0 items-center justify-center rounded-full transition-transform duration-300 ease-out-soft group-hover:scale-110 group-hover:-rotate-6", tone)}>
        <Icon aria-hidden className="size-6" />
      </span>
      <div className="min-w-0">
        <p className="text-body-sm text-neutral-700">{label}</p>
        <p className={cn("font-bold text-neutral-900", big ? "text-[1.75rem] leading-tight tracking-[-0.02em]" : "mt-0.5 text-body leading-snug")}>{value}</p>
        {hint ? <p className="mt-0.5 text-caption text-neutral-600">{hint}</p> : null}
      </div>
    </div>
  );
}

/** Saldo, dias vencidos, próximas férias e o período em aquisição. */
export function VacationSummary({ overview }: { overview: VacationOverview }) {
  const expired = expiredDays(overview.periods);
  const accruing = overview.periods.find((p) => p.status === "accruing") ?? null;
  const next = overview.nextVacation;
  return (
    <section aria-label="Resumo das férias" className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1.25fr)]">
      <SummaryCard label="Saldo disponível" value={plural(overview.availableDays, "dia", "dias")} icon={CalendarDays} tone="bg-purple-100 text-purple-600" big />
      {expired ? (
        <SummaryCard label="Dias vencidos" value={<span className="text-red-700">{plural(expired, "dia", "dias")}</span>} icon={TriangleAlert} tone="bg-red-50 text-red-700" big index={1} />
      ) : (
        <SummaryCard label="Dias vencidos" value="Nenhum" icon={CircleCheck} tone="bg-green-100 text-green-700" big index={1} />
      )}
      <SummaryCard
        label={overview.onVacation ? "Em férias" : "Próximas férias"}
        value={next ? dateRange(next.startDate, next.endDate) : "Nenhuma agendada"}
        hint={next ? plural(next.days, "dia", "dias") : undefined}
        icon={Plane}
        tone="bg-blue-100 text-blue-700"
        index={2}
      />
      <SummaryCard
        label="Aquisitivo atual"
        value={accruing ? `${brDate(accruing.start)} – ${brDate(accruing.end)}` : "—"}
        hint={accruing ? `+${VACATION_RULES.entitlementDays} dias ao completar` : undefined}
        icon={Hourglass}
        tone="bg-orange-50 text-orange-600"
        index={3}
      />
    </section>
  );
}

const BANNER = {
  error: { box: "border-red-100 bg-red-50", icon: "bg-red-100 text-red-700", title: "text-red-700", button: "border-red-500/40 text-red-700 hover:bg-red-50" },
  warning: { box: "border-orange-100 bg-orange-50", icon: "bg-orange-100 text-orange-700", title: "text-orange-700", button: "border-orange-500/40 text-orange-700 hover:bg-orange-50" },
  info: { box: "border-purple-100 bg-purple-50", icon: "bg-purple-100 text-purple-600", title: "text-purple-700", button: "border-purple-300 text-purple-700 hover:bg-purple-50" },
} as const;

function Banner({ tone, icon: Icon, title, children, href }: { tone: keyof typeof BANNER; icon: LucideIcon; title: string; children: ReactNode; href?: Route }) {
  const t = BANNER[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("mb-6 flex animate-fade-in flex-wrap items-center gap-4 rounded-xl border px-4 py-4 [animation-delay:200ms] [animation-fill-mode:backwards] sm:px-5", t.box)}>
      <span aria-hidden className={cn("flex size-14 shrink-0 items-center justify-center rounded-full", tone !== "info" && "animate-pulse-ring", t.icon)}>
        <Icon className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-h4 font-bold leading-snug", t.title)}>{title}</p>
        <div className="mt-0.5 text-body-sm text-neutral-700">{children}</div>
      </div>
      {href ? (
        <Link
          href={href}
          className={cn(
            "group inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border bg-white px-5 text-body-sm font-semibold transition-[background-color,box-shadow,transform] duration-200 hover:shadow-md active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500",
            t.button,
          )}
        >
          Ver detalhes
          <ArrowRight aria-hidden className="size-4 -translate-x-1 opacity-0 transition-[transform,opacity] duration-200 group-hover:translate-x-0 group-hover:opacity-100" />
        </Link>
      ) : null}
    </div>
  );
}

/** O aviso mais importante: vencidas, a vencer, ou quando o primeiro período completa. */
export function VacationNotice({ overview, detailsHref }: { overview: VacationOverview; detailsHref: (status: string) => Route }) {
  const expired = expiredDays(overview.periods);
  if (expired) {
    return (
      <Banner tone="error" icon={CalendarX2} title={`Você tem ${plural(expired, "dia", "dias")} de férias vencidos`} href={detailsHref("vencido")}>
        O prazo para tirar parte das suas férias terminou. Combine as datas com a sua gestão o quanto antes.
      </Banner>
    );
  }
  const expiring = overview.periods.find((p) => p.status === "expiring" && p.remainingDays > 0);
  if (expiring) {
    return (
      <Banner tone="warning" icon={Clock3} title={`Férias a vencer: comece até ${brDate(expiring.latestStart)}`} href={detailsHref("a-vencer")}>
        {plural(expiring.remainingDays, "dia", "dias")} do período {dateRange(expiring.start, expiring.end)} precisam ser tirados até {brDate(expiring.concessionEnd)}.
      </Banner>
    );
  }
  if (!overview.eligible && overview.eligibleFrom && overview.person.hireDate) {
    const total = daysBetween(overview.person.hireDate, overview.eligibleFrom);
    const done = daysBetween(overview.person.hireDate, overview.today);
    return (
      <Banner tone="info" icon={Info} title={`Você poderá solicitar férias a partir de ${brDate(overview.eligibleFrom)}`}>
        <p>Férias são liberadas depois de 12 meses de empresa (período aquisitivo completo).</p>
        <Progress className="mt-2 max-w-sm" value={(done / total) * 100} label="Progresso do primeiro período aquisitivo" />
      </Banner>
    );
  }
  return null;
}

export const VACATION_TABS = [
  { value: "periodos", label: "Meus períodos", icon: CalendarDays },
  { value: "calendario", label: "Calendário do time", icon: UsersRound },
  { value: "historico", label: "Histórico", icon: Clock3 },
] as const;
export type VacationTab = (typeof VACATION_TABS)[number]["value"];

/** Abas por URL (Meus períodos, Calendário do time, Histórico) e a ação principal à direita. */
export function VacationTabs({ current, action }: { current: VacationTab; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Seções das férias" className="min-w-0 max-w-full">
        <ul className="flex gap-2 overflow-x-auto p-0.5 [scrollbar-width:none]">
          {VACATION_TABS.map(({ value, label, icon: Icon }) => {
            const active = value === current;
            return (
              <li key={value} className="shrink-0">
                <Link
                  href={(value === "periodos" ? "/ferias" : `/ferias?aba=${value}`) as Route}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group inline-flex h-12 items-center gap-2.5 whitespace-nowrap rounded-xl border-2 px-5 text-body-sm font-semibold transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out-soft active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500",
                    active ? "border-purple-500 bg-purple-50 text-purple-700 shadow-sm" : "border-transparent bg-white/70 text-neutral-800 hover:-translate-y-0.5 hover:bg-white hover:text-purple-600 hover:shadow-md",
                  )}
                >
                  <Icon aria-hidden className={cn("size-5 transition-transform duration-300 ease-out-soft", active ? "scale-110" : "group-hover:-rotate-6 group-hover:scale-110")} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {action}
    </div>
  );
}

/** Linha do tempo do período: início, quando completa 12 meses (pode pedir) e o prazo para tirar. */
function PeriodTimeline({ period, today }: { period: AcquisitionPeriod; today: string }) {
  const steps = [
    { label: "Início", date: period.start, done: today >= period.start },
    { label: "Elegível", date: period.acquiredOn, note: "(12 meses)", done: today >= period.acquiredOn },
    { label: "Vencimento", date: period.concessionEnd, done: today > period.concessionEnd },
  ];
  const share = (from: string, to: string) => Math.max(0, Math.min(1, daysBetween(from, today) / Math.max(1, daysBetween(from, to))));
  const first = share(period.start, period.acquiredOn);
  const second = today >= period.acquiredOn ? share(period.acquiredOn, period.concessionEnd) : 0;
  return (
    <div className="mt-6">
      <div aria-hidden className="relative mx-[12%] h-6">
        <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-purple-100" />
        <span className="absolute left-0 top-1/2 -mt-0.5 h-1 origin-left animate-grow-x rounded-full bg-purple-500 [animation-delay:250ms] [animation-duration:900ms]" style={{ width: `${(first * 50 + second * 50).toFixed(2)}%` }} />
        {steps.map((s, i) => (
          <span
            key={s.label}
            className={cn(
              "absolute top-1/2 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-shadow duration-300 hover:ring-8",
              s.done ? "bg-purple-500 text-white ring-4 ring-purple-100" : "border-2 border-purple-200 bg-white ring-purple-50",
            )}
            style={{ left: `${i * 50}%` }}
          >
            {s.done ? <Check className="size-3.5 animate-pop-in [animation-fill-mode:backwards]" strokeWidth={3} style={{ animationDelay: `${300 + i * 300}ms` }} /> : null}
          </span>
        ))}
      </div>
      <ol className="mt-2 grid grid-cols-3 text-center">
        {steps.map((s) => (
          <li key={s.label} className="text-caption">
            <span className="block font-semibold text-neutral-900">{s.label}</span>
            <span className="block text-neutral-700">{brDate(s.date)}</span>
            {s.note ? <span className="block text-neutral-600">{s.note}</span> : null}
            <span className="sr-only">{s.done ? " (concluído)" : " (a seguir)"}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** "Período atual": de onde sai o próximo pedido, se já dá para pedir e a linha do tempo. */
export function CurrentPeriodCard({ period, today, message }: { period: AcquisitionPeriod; today: string; message: string }) {
  return (
    <section aria-labelledby="periodo-atual" className="card group relative overflow-hidden p-6 transition-shadow duration-300 hover:shadow-md">
      <div aria-hidden className="pointer-events-none absolute -right-8 -top-10 hidden h-36 sm:flex w-52 items-center justify-center pl-2 pt-6 rounded-[48%_52%_44%_56%/60%_40%_60%_40%] bg-green-50">
        <CalendarDays className="size-12 text-green-600 transition-transform duration-500 ease-out-soft group-hover:-rotate-6 group-hover:scale-110" strokeWidth={1.75} />
      </div>
      <div className="relative">
        <Badge tone="green">{period.status === "accruing" ? "Em aquisição" : "Período atual"}</Badge>
        <h2 id="periodo-atual" className="mt-3 text-h2 font-bold tracking-[-0.01em] text-neutral-900">
          {dateRange(period.start, period.end)}
        </h2>
        <p className="mt-1 max-w-[30rem] text-body-sm text-neutral-700">{message}</p>
      </div>
      <PeriodTimeline period={period} today={today} />
    </section>
  );
}

/** "Próximo período": quando começa e termina, com os 30 dias estimados. */
export function NextPeriodCard({ period }: { period: { start: string; end: string; acquiredOn: string } }) {
  return (
    <section aria-labelledby="proximo-periodo" className="card group p-4 transition-shadow duration-300 hover:shadow-md">
      <div className="h-full rounded-xl bg-purple-50 p-5 transition-colors duration-300 group-hover:bg-purple-100/70">
        <span aria-hidden className="flex size-12 items-center justify-center rounded-full bg-purple-100 text-purple-600 transition-transform duration-300 ease-out-soft group-hover:-rotate-6 group-hover:scale-110 group-hover:bg-white">
          <CalendarDays className="size-6" />
        </span>
        <h2 id="proximo-periodo" className="mt-4 text-h4 font-semibold text-neutral-900">
          Próximo período
        </h2>
        <p className="text-h2 font-bold tracking-[-0.01em] text-neutral-900">{dateRange(period.start, period.end)}</p>
        <p className="mt-3 flex items-center gap-2 text-body-sm text-neutral-700">
          {VACATION_RULES.entitlementDays} dias (estimativa)
          <Tooltip content={`Os ${VACATION_RULES.entitlementDays} dias são adquiridos em ${brDate(period.acquiredOn)}, quando o período completa 12 meses. Faltas injustificadas acima de 5 podem reduzir o direito (CLT, art. 130).`}>
            <button type="button" aria-label="Sobre a estimativa" className="rounded-full text-neutral-600 hover:text-purple-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500">
              <Info aria-hidden className="size-4" />
            </button>
          </Tooltip>
        </p>
      </div>
    </section>
  );
}
