import { z } from "zod";
import { VACATION_RULES } from "@/lib/vacations";
import { VACATION_NOTE_MAX } from "@/server/db/schema/vacations";

const isoDate = z.iso.date();
const note = z.string().trim().max(VACATION_NOTE_MAX, `Use no máximo ${VACATION_NOTE_MAX} caracteres.`).nullable().optional();

const draft = {
  startDate: isoDate,
  days: z.number().int().min(1).max(VACATION_RULES.entitlementDays),
  abonoDays: z.number().int().min(0).max(VACATION_RULES.maxAbonoDays).default(0),
  note,
};

/** Pedido da própria pessoa (debita o período mais antigo com saldo). */
export const vacationRequestSchema = z.strictObject(draft);
export type VacationRequestInput = z.infer<typeof vacationRequestSchema>;

/** Lançamento da gestão direta ou do G&G para outra pessoa: histórico ou férias acertadas fora da plataforma. Nasce aprovado. */
export const vacationRecordSchema = z.strictObject({
  ...draft,
  userId: z.uuid(),
  /** Período aquisitivo debitado (início). Sem ele, o mais antigo com saldo. */
  acquisitionStart: isoDate.optional(),
});
export type VacationRecordInput = z.infer<typeof vacationRecordSchema>;

export const vacationDecisionSchema = z.strictObject({
  decision: z.enum(["approve", "reject"]),
  note,
});
export type VacationDecisionInput = z.infer<typeof vacationDecisionSchema>;

export const vacationCancelSchema = z.strictObject({ note });
export type VacationCancelInput = z.infer<typeof vacationCancelSchema>;

/** Início do controle de férias na plataforma (configuração da empresa). */
export const vacationSettingsSchema = z.strictObject({ trackingSince: isoDate });
export type VacationSettingsInput = z.infer<typeof vacationSettingsSchema>;

/** Data de admissão informada pela gestão direta (quando em branco) ou pelo G&G. */
export const vacationHireDateSchema = z.strictObject({ hireDate: isoDate });
export type VacationHireDateInput = z.infer<typeof vacationHireDateSchema>;

export const vacationParamsSchema = z.strictObject({ requestId: z.uuid() });
export const vacationPersonParamsSchema = z.strictObject({ userId: z.uuid() });
