"use client";

import { CalendarCheck, Check, History, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/design-system/components/button";
import { DatePicker } from "@/design-system/components/date-picker";
import { Modal } from "@/design-system/components/dialog";
import { Alert } from "@/design-system/components/feedback";
import { Field, Input, Textarea } from "@/design-system/components/field";
import { Select } from "@/design-system/components/select";
import { useToast } from "@/design-system/components/toast";
import { api, ApiError } from "@/lib/api-client";
import { addDays, endDateOf, exceedsDeadline, splitDraft, validateVacation, VACATION_RULES, weekday, type AcquisitionPeriod, type VacationEntry } from "@/lib/vacations";
import { brDate, dateRange, plural, weekdayName } from "./labels";

/** Envia, fecha, atualiza a página e confirma com toast (mesmo fluxo dos demais formulários). */
function useSubmit(onDone: () => void) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function submit<T>(fn: () => Promise<T>, success: string | ((result: T) => string)) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await fn();
        onDone();
        router.refresh();
        toast({ tone: "success", title: typeof success === "string" ? success : success(result) });
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Não foi possível salvar. Tente novamente.");
      }
    });
  }
  return { error, setError, pending, submit };
}

function Footer({ pending, onCancel, label, disabled, tone = "primary" }: { pending: boolean; onCancel: () => void; label: string; disabled?: boolean; tone?: "primary" | "destructive" }) {
  return (
    <div className="flex justify-end gap-3 pt-2">
      <Button type="button" variant="ghost" onClick={onCancel}>
        Voltar
      </Button>
      <Button type="submit" variant={tone} loading={pending} disabled={disabled}>
        {label}
      </Button>
    </div>
  );
}

const toInt = (value: string) => (value === "" ? 0 : Math.trunc(Number(value)));

/** Campos comuns: início, dias, abono e mensagem — com a validação ao vivo das mesmas regras do servidor. */
/** "na segunda-feira", mas "no sábado" e "no domingo". */
const onDay = (iso: string) => `${weekday(iso) === 0 || weekday(iso) === 6 ? "no" : "na"} ${weekdayName(iso)}`;
const periodLabel = (p: AcquisitionPeriod) => `${brDate(p.start).slice(6)}–${brDate(p.end).slice(6)}`;

function DraftFields({
  period,
  following = [],
  entries,
  today,
  mode,
  startDate,
  setStartDate,
  days,
  setDays,
  abono,
  setAbono,
  note,
  setNote,
  noteLabel,
}: {
  period: AcquisitionPeriod;
  /** Pedido: períodos seguintes para onde o pedido continua se passar do primeiro. */
  following?: AcquisitionPeriod[];
  entries: VacationEntry[];
  today: string;
  mode: "request" | "record";
  startDate: string | null;
  setStartDate: (v: string | null) => void;
  days: string;
  setDays: (v: string) => void;
  abono: number;
  setAbono: (v: number) => void;
  note: string;
  setNote: (v: string) => void;
  noteLabel: string;
}) {
  const draft = startDate ? { startDate, days: toInt(days), abonoDays: abono } : null;
  const next = mode === "request" ? following : [];
  const pool = [period, ...next];
  const capacity = pool.reduce((sum, p) => sum + p.availableDays, 0);
  const problem = draft ? validateVacation(draft, { period, following: next, personEntries: entries, today, mode }) : null;
  const end = draft && draft.days > 0 ? endDateOf(draft.startDate, draft.days) : null;
  const slices = draft && !problem ? splitDraft(draft, pool) : [];
  const abonoUsed = period.abonoParts > 0;
  const maxAbono = abonoUsed ? 0 : Math.max(0, Math.min(VACATION_RULES.maxAbonoDays, period.availableDays, capacity - Math.max(1, toInt(days))));
  const balanceHint = next.length
    ? `Saldo: ${plural(capacity, "dia", "dias")} (${pool.map((p) => `${p.availableDays} de ${periodLabel(p)}`).join(" + ")}).`
    : `Saldo: ${plural(period.availableDays, "dia", "dias")}.`;
  const minStart = mode === "request" ? addDays(today, VACATION_RULES.minAdvanceDays) : period.start;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Primeiro dia" hint={mode === "request" ? "De segunda a quinta-feira." : undefined}>
          {({ id, describedBy }) => <DatePicker id={id} aria-describedby={describedBy} value={startDate} onChange={setStartDate} min={minStart} />}
        </Field>
        <Field label="Dias de descanso" hint={balanceHint}>
          {({ id, describedBy }) => (
            <Input id={id} aria-describedby={describedBy} type="number" inputMode="numeric" min={1} max={capacity} value={days} onChange={(e) => setDays(e.target.value)} required />
          )}
        </Field>
      </div>
      <Field label="Abono pecuniário (vender dias)" hint={abonoUsed ? "O abono deste período já foi pedido." : `Até ${VACATION_RULES.maxAbonoDays} dias, numa única parte do período.`}>
        {({ id, describedBy }) => (
          <Select id={id} aria-describedby={describedBy} value={String(abono)} onChange={(e) => setAbono(Number(e.target.value))} disabled={maxAbono === 0}>
            <option value="0">Não vender dias</option>
            {Array.from({ length: maxAbono }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                Vender {plural(n, "dia", "dias")}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={noteLabel}>{({ id }) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} emoji={false} />}</Field>
      {draft && end && !problem ? (
        <div role="status" className="rounded-lg bg-purple-50 px-4 py-3 text-body-sm text-neutral-800">
          <p className="font-semibold">
            {dateRange(draft.startDate, end)} · {plural(draft.days, "dia", "dias")}
            {draft.abonoDays ? ` + ${plural(draft.abonoDays, "dia vendido", "dias vendidos")}` : ""}
          </p>
          <p className="mt-0.5 text-neutral-600">
            Retorno {onDay(addDays(end, 1))}, {brDate(addDays(end, 1))}. Saldo depois: {plural(capacity - draft.days - draft.abonoDays, "dia", "dias")}.
          </p>
          {slices.length > 1 ? (
            <p className="mt-0.5 text-neutral-600">Debita {slices.map((x) => `${plural(x.days, "dia", "dias")} do período ${periodLabel(x.period)}`).join(" e ")}.</p>
          ) : null}
        </div>
      ) : null}
      {problem ? <Alert tone="warning" title={problem} /> : null}
      {draft && !problem && exceedsDeadline(draft, period, next) ? (
        <Alert tone="warning" title="Estas férias terminam depois do prazo do período">
          {slices.length > 1
            ? "Parte dos dias cai depois do prazo do período deles: a empresa paga esses dias em dobro."
            : `O prazo vai até ${brDate(period.concessionEnd)}. Depois disso a empresa paga os dias em dobro.`}
        </Alert>
      ) : null}
    </>
  );
}

/** Quem aprova um pedido novo (overview.approvalPath). */
export type ApprovalPath = { auto: boolean; approvers: { name: string; position: string | null }[] };

/** Resposta do pedido e da decisão: situação e com quem o pedido está agora. */
type DecisionResult = { status: "pending" | "approved" | "rejected"; awaiting: string | null };

function approvalText(path: ApprovalPath) {
  if (path.auto) return "Como Head, Diretoria ou C-level, suas férias são aprovadas na hora, sem etapa de aprovação.";
  if (!path.approvers.length) return "Como você não tem gestão cadastrada, o time de Gente & Gestão recebe o pedido para aprovar.";
  const [first, ...rest] = path.approvers;
  return rest.length ? `${first!.name} aprova primeiro; depois, ${rest.map((a) => a.name).join(" e depois ")}.` : `${first!.name} recebe o pedido para aprovar.`;
}

/** "Solicitar férias": a própria pessoa, com 12 meses de casa e saldo. Sobe pela gestão até a Gerência ou acima. */
export function RequestVacationButton({
  period,
  following = [],
  entries,
  today,
  approval,
  size,
}: {
  period: AcquisitionPeriod;
  /** Períodos seguintes já adquiridos com saldo: o pedido continua neles se passar do primeiro. */
  following?: AcquisitionPeriod[];
  entries: VacationEntry[];
  today: string;
  approval: ApprovalPath;
  size?: "md" | "lg";
}) {
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState<string | null>(null);
  const [days, setDays] = useState(String(Math.min(period.availableDays, VACATION_RULES.entitlementDays)));
  const capacity = [period, ...following].reduce((sum, p) => sum + p.availableDays, 0);
  const [abono, setAbono] = useState(0);
  const [note, setNote] = useState("");
  const { error, pending, submit } = useSubmit(() => {
    setOpen(false);
    setStartDate(null);
    setNote("");
    setAbono(0);
  });
  const valid = useMemo(
    () =>
      startDate !== null &&
      validateVacation({ startDate, days: toInt(days), abonoDays: abono }, { period, following, personEntries: entries, today, mode: "request" }) === null,
    [startDate, days, abono, period, following, entries, today],
  );
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Solicitar férias"
      description={
        <>
          {following.length
            ? `Debita primeiro o saldo do período de ${dateRange(period.start, period.end)} (${plural(period.availableDays, "dia", "dias")}) e continua no seguinte: até ${plural(capacity, "dia", "dias")} num pedido só.`
            : `Debita o período aquisitivo de ${dateRange(period.start, period.end)}.`}{" "}
          {approvalText(approval)}
        </>
      }
      trigger={
        <Button size={size} className="group hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0">
          <Plus aria-hidden className="transition-transform duration-300 ease-out-soft group-hover:rotate-90" /> Solicitar férias
        </Button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || !startDate) return;
          submit(
            () => api<DecisionResult>("/api/v1/vacations", { method: "POST", body: { startDate, days: toInt(days), abonoDays: abono, note: note.trim() || null } }),
            (r) => (r.status === "approved" ? "Férias aprovadas! Já estão no seu calendário." : `Pedido enviado para ${r.awaiting ?? "o time de Gente & Gestão"}!`),
          );
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <DraftFields
          period={period}
          entries={entries}
          today={today}
          mode="request"
          following={following}
          startDate={startDate}
          setStartDate={setStartDate}
          days={days}
          setDays={setDays}
          abono={abono}
          setAbono={setAbono}
          note={note}
          setNote={setNote}
          noteLabel={approval.auto ? "Observação (opcional)" : "Mensagem para a gestão (opcional)"}
        />
        <Footer pending={pending} onCancel={() => setOpen(false)} label={approval.auto ? "Registrar férias" : "Enviar pedido"} disabled={!valid} />
      </form>
    </Modal>
  );
}

/** "Lançar férias" (gestão direta ou G&G): histórico da planilha ou férias acertadas fora da plataforma. Nasce aprovado. */
export function RecordVacationButton({ userId, personName, periods, entries, today }: { userId: string; personName: string; periods: AcquisitionPeriod[]; entries: VacationEntry[]; today: string }) {
  const choices = periods.filter((p) => p.status !== "accruing" && p.availableDays > 0);
  const [open, setOpen] = useState(false);
  const [periodStart, setPeriodStart] = useState(choices[0]?.start ?? "");
  const [startDate, setStartDate] = useState<string | null>(null);
  const [days, setDays] = useState("30");
  const [abono, setAbono] = useState(0);
  const [note, setNote] = useState("");
  const { error, pending, submit } = useSubmit(() => {
    setOpen(false);
    setStartDate(null);
    setNote("");
  });
  const period = choices.find((p) => p.start === periodStart);
  if (choices.length === 0) return null;
  const valid =
    period !== undefined &&
    startDate !== null &&
    validateVacation({ startDate, days: toInt(days), abonoDays: abono }, { period, personEntries: entries, today, mode: "record" }) === null;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title={`Lançar férias de ${personName}`}
      description="Para o histórico ou férias já acertadas fora da plataforma. O lançamento entra como aprovado, em seu nome."
      trigger={
        <Button variant="secondary">
          <History aria-hidden /> Lançar férias
        </Button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || !startDate || !period) return;
          submit(
            () => api("/api/v1/vacations/records", { method: "POST", body: { userId, acquisitionStart: period.start, startDate, days: toInt(days), abonoDays: abono, note: note.trim() || null } }),
            "Férias lançadas!",
          );
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <Field label="Período aquisitivo">
          {({ id }) => (
            <Select id={id} value={periodStart} onChange={(e) => setPeriodStart(e.target.value)}>
              {choices.map((p) => (
                <option key={p.start} value={p.start}>
                  {dateRange(p.start, p.end)} — saldo de {plural(p.availableDays, "dia", "dias")}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {period ? (
          <DraftFields
            period={period}
            entries={entries}
            today={today}
            mode="record"
            startDate={startDate}
            setStartDate={setStartDate}
            days={days}
            setDays={setDays}
            abono={abono}
            setAbono={setAbono}
            note={note}
            setNote={setNote}
            noteLabel="Observação (opcional)"
          />
        ) : null}
        <Footer pending={pending} onCancel={() => setOpen(false)} label="Lançar" disabled={!valid} />
      </form>
    </Modal>
  );
}

type RequestSummary = { id: string; name?: string; startDate: string; endDate: string; days: number; /** Quem recebe o pedido depois desta etapa (nulo: a etapa encerra). */ nextAfterApproval?: string | null };

function describe(r: RequestSummary) {
  return `${r.name ? `${r.name}: ` : ""}${dateRange(r.startDate, r.endDate)} (${plural(r.days, "dia", "dias")})`;
}

/** Aprovar ou recusar a etapa da vez de um pedido em análise (a gestão da vez ou o G&G cobrindo). */
export function DecisionButtons({ request, size = "sm" }: { request: RequestSummary; size?: "sm" | "md" }) {
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const { error, setError, pending, submit } = useSubmit(() => {
    setMode(null);
    setNote("");
  });
  const approve = mode === "approve";
  return (
    <div className="flex flex-wrap gap-2">
      <Button size={size} onClick={() => setMode("approve")} aria-label={`Aprovar férias ${describe(request)}`}>
        <Check aria-hidden /> Aprovar
      </Button>
      <Button size={size} variant="destructive" onClick={() => setMode("reject")} aria-label={`Recusar férias ${describe(request)}`}>
        <X aria-hidden /> Recusar
      </Button>
      <Modal
        open={mode !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMode(null);
            setError(null);
          }
        }}
        title={approve ? (request.nextAfterApproval ? "Aprovar etapa" : "Aprovar férias") : "Recusar férias"}
        description={
          <>
            {describe(request)}
            {approve && request.nextAfterApproval ? <span className="mt-1 block">Depois da sua aprovação, o pedido segue para {request.nextAfterApproval}.</span> : null}
            {!approve ? <span className="mt-1 block">A recusa encerra o pedido, em qualquer etapa.</span> : null}
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit(
              () => api<DecisionResult>(`/api/v1/vacations/${request.id}/decision`, { method: "POST", body: { decision: mode, note: note.trim() || null } }),
              (r) => (r.status === "rejected" ? "Pedido recusado." : r.status === "pending" ? `Etapa aprovada! Agora segue para ${r.awaiting}.` : "Férias aprovadas!"),
            );
          }}
        >
          {error ? <Alert tone="error" title={error} /> : null}
          <Field label={approve ? "Mensagem (opcional)" : "Motivo (recomendado)"} hint={approve ? undefined : "A pessoa vê este motivo no histórico."}>
            {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} emoji={false} />}
          </Field>
          <Footer pending={pending} onCancel={() => setMode(null)} label={approve ? "Aprovar" : "Recusar"} tone={approve ? "primary" : "destructive"} />
        </form>
      </Modal>
    </div>
  );
}

/** Cancelar um pedido (a pessoa, em análise) ou férias aprovadas (gestão antes do início; G&G). */
export function CancelVacationButton({ request, label = "Cancelar" }: { request: RequestSummary; label?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const { error, pending, submit } = useSubmit(() => setOpen(false));
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Cancelar férias"
      description={describe(request)}
      trigger={
        <Button size="sm" variant="ghost" aria-label={`Cancelar férias ${describe(request)}`}>
          {label}
        </Button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(() => api(`/api/v1/vacations/${request.id}/cancel`, { method: "POST", body: { note: note.trim() || null } }), "Férias canceladas.");
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <p className="text-body-sm text-neutral-600">Os dias voltam para o saldo. O cancelamento fica no histórico.</p>
        <Field label="Motivo (opcional)">{({ id }) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} emoji={false} />}</Field>
        <Footer pending={pending} onCancel={() => setOpen(false)} label="Cancelar férias" tone="destructive" />
      </form>
    </Modal>
  );
}

/** Data de admissão (gestão direta quando em branco; G&G corrige): base dos períodos aquisitivos. */
export function HireDateButton({ userId, personName, value, today }: { userId: string; personName: string; value: string | null; today: string }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState<string | null>(value);
  const { error, pending, submit } = useSubmit(() => setOpen(false));
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title={value ? "Corrigir data de admissão" : "Informar data de admissão"}
      description={`A data em que ${personName} começou na empresa. Ela define os períodos aquisitivos, o saldo e os prazos de férias. Depois de informada, só o time de Gente & Gestão corrige.`}
      trigger={
        <Button variant={value ? "ghost" : "primary"} size={value ? "sm" : "md"}>
          <CalendarCheck aria-hidden /> {value ? "Corrigir admissão" : "Informar data de admissão"}
        </Button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!date) return;
          submit(() => api(`/api/v1/vacations/people/${userId}`, { method: "PATCH", body: { hireDate: date } }), "Data de admissão salva.");
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <Field label="Data de admissão">{({ id }) => <DatePicker id={id} value={date} onChange={setDate} max={today} />}</Field>
        <Footer pending={pending} onCancel={() => setOpen(false)} label="Salvar" disabled={!date} />
      </form>
    </Modal>
  );
}

/** "Solicitar férias" para quem ainda não pode pedir: o botão continua lá e explica o motivo e o próximo passo. */
export function RequestUnavailableButton({ reason, size }: { reason: string; size?: "md" | "lg" }) {
  const [open, setOpen] = useState(false);
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Ainda não dá para pedir férias"
      description={reason}
      trigger={
        <Button size={size} className="group hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0">
          <Plus aria-hidden className="transition-transform duration-300 ease-out-soft group-hover:rotate-90" /> Solicitar férias
        </Button>
      }
    >
      <div className="flex justify-end">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Entendi
        </Button>
      </div>
    </Modal>
  );
}
