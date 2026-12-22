"use client";

import { CalendarCheck, CalendarPlus, Check, History, Settings2, X } from "lucide-react";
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
import { addDays, endDateOf, exceedsDeadline, validateVacation, VACATION_RULES, type AcquisitionPeriod, type VacationEntry } from "@/lib/vacations";
import { brDate, dateRange, plural, weekdayName } from "./labels";

/** Envia, fecha, atualiza a página e confirma com toast (mesmo fluxo dos demais formulários). */
function useSubmit(onDone: () => void) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function submit(fn: () => Promise<unknown>, success: string) {
    setError(null);
    startTransition(async () => {
      try {
        await fn();
        onDone();
        router.refresh();
        toast({ tone: "success", title: success });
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
function DraftFields({
  period,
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
  const problem = draft
    ? validateVacation(draft, { period, periodEntries: entries.filter((e) => e.acquisitionStart === period.start), personEntries: entries, today, mode })
    : null;
  const end = draft && draft.days > 0 ? endDateOf(draft.startDate, draft.days) : null;
  const abonoUsed = entries.some((e) => e.acquisitionStart === period.start && e.abonoDays > 0);
  const maxAbono = abonoUsed ? 0 : Math.min(VACATION_RULES.maxAbonoDays, Math.max(0, period.availableDays - Math.max(1, toInt(days))));
  const minStart = mode === "request" ? addDays(today, VACATION_RULES.minAdvanceDays) : period.start;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Primeiro dia" hint={mode === "request" ? "De segunda a quinta-feira." : undefined}>
          {({ id, describedBy }) => <DatePicker id={id} aria-describedby={describedBy} value={startDate} onChange={setStartDate} min={minStart} />}
        </Field>
        <Field label="Dias de descanso" hint={`Saldo: ${plural(period.availableDays, "dia", "dias")}.`}>
          {({ id, describedBy }) => (
            <Input id={id} aria-describedby={describedBy} type="number" inputMode="numeric" min={1} max={period.availableDays} value={days} onChange={(e) => setDays(e.target.value)} required />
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
            Retorno na {weekdayName(addDays(end, 1))}, {brDate(addDays(end, 1))}. Saldo depois: {plural(period.availableDays - draft.days - draft.abonoDays, "dia", "dias")}.
          </p>
        </div>
      ) : null}
      {problem ? <Alert tone="warning" title={problem} /> : null}
      {draft && !problem && exceedsDeadline(draft, period) ? (
        <Alert tone="warning" title="Estas férias terminam depois do prazo do período">
          O prazo vai até {brDate(period.concessionEnd)}. Depois disso a empresa paga os dias em dobro.
        </Alert>
      ) : null}
    </>
  );
}

/** "Solicitar férias": a própria pessoa, com 12 meses de casa e saldo. A gestão direta decide. */
export function RequestVacationButton({ period, entries, today, managerName }: { period: AcquisitionPeriod; entries: VacationEntry[]; today: string; managerName: string | null }) {
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState<string | null>(null);
  const [days, setDays] = useState(String(Math.min(period.availableDays, VACATION_RULES.entitlementDays)));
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
      validateVacation({ startDate, days: toInt(days), abonoDays: abono }, { period, periodEntries: entries.filter((e) => e.acquisitionStart === period.start), personEntries: entries, today, mode: "request" }) === null,
    [startDate, days, abono, period, entries, today],
  );
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Solicitar férias"
      description={
        <>
          Debita o período aquisitivo de {dateRange(period.start, period.end)}. {managerName ? `${managerName} recebe o pedido para aprovar.` : "Sua gestão direta recebe o pedido para aprovar."}
        </>
      }
      trigger={
        <Button>
          <CalendarPlus aria-hidden /> Solicitar férias
        </Button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || !startDate) return;
          submit(() => api("/api/v1/vacations", { method: "POST", body: { startDate, days: toInt(days), abonoDays: abono, note: note.trim() || null } }), "Pedido enviado para aprovação!");
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <DraftFields
          period={period}
          entries={entries}
          today={today}
          mode="request"
          startDate={startDate}
          setStartDate={setStartDate}
          days={days}
          setDays={setDays}
          abono={abono}
          setAbono={setAbono}
          note={note}
          setNote={setNote}
          noteLabel="Mensagem para a gestão (opcional)"
        />
        <Footer pending={pending} onCancel={() => setOpen(false)} label="Enviar pedido" disabled={!valid} />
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
    validateVacation({ startDate, days: toInt(days), abonoDays: abono }, { period, periodEntries: entries.filter((e) => e.acquisitionStart === period.start), personEntries: entries, today, mode: "record" }) === null;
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

type RequestSummary = { id: string; name?: string; startDate: string; endDate: string; days: number };

function describe(r: RequestSummary) {
  return `${r.name ? `${r.name}: ` : ""}${dateRange(r.startDate, r.endDate)} (${plural(r.days, "dia", "dias")})`;
}

/** Aprovar ou recusar um pedido em análise (gestão direta ou G&G). */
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
        title={approve ? "Aprovar férias" : "Recusar férias"}
        description={describe(request)}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit(
              () => api(`/api/v1/vacations/${request.id}/decision`, { method: "POST", body: { decision: mode, note: note.trim() || null } }),
              approve ? "Férias aprovadas!" : "Pedido recusado.",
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

/** Início do controle (G&G/Administrador): períodos encerrados antes dele não contam como vencidos. */
export function TrackingSinceButton({ value, today }: { value: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState<string | null>(value);
  const { error, pending, submit } = useSubmit(() => setOpen(false));
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Início do controle de férias"
      description="Desde quando a empresa controla as férias na plataforma. Períodos cujo prazo terminou antes desta data e não têm lançamentos não aparecem como vencidos."
      trigger={
        <Button variant="ghost" size="sm">
          <Settings2 aria-hidden /> Controle desde {brDate(value)}
        </Button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!date) return;
          submit(() => api("/api/v1/vacations/settings", { method: "PATCH", body: { trackingSince: date } }), "Início do controle atualizado.");
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <Field label="Controle desde">{({ id }) => <DatePicker id={id} value={date} onChange={setDate} max={today} />}</Field>
        <Footer pending={pending} onCancel={() => setOpen(false)} label="Salvar" disabled={!date} />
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
