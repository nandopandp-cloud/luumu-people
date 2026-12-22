import { sql } from "drizzle-orm";
import { check, date, foreignKey, index, pgTable, smallint, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { id, tenantId, timestamps } from "./_columns";
import { users } from "./auth";

/**
 * Controle de férias. Cada linha é uma PARTE de férias (um gozo contínuo) que
 * debita um período aquisitivo da pessoa, identificado pela data de início
 * (`acquisition_start`). Os períodos aquisitivo e concessivo, o saldo, "a vencer"
 * e "vencidas" são DERIVADOS da data de admissão na leitura (src/lib/vacations.ts),
 * nunca gravados.
 *
 * Origem: `request` = pedido da própria pessoa (nasce pendente, a gestão direta
 * decide); `record` = lançamento do G&G (histórico ou férias já acertadas), que
 * nasce aprovado. Ninguém decide as próprias férias (CHECK).
 */

export const VACATION_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type VacationStatus = (typeof VACATION_STATUSES)[number];
export const VACATION_SOURCES = ["request", "record"] as const;
export const VACATION_NOTE_MAX = 500;

export const vacationRequests = pgTable(
  "vacation_requests",
  {
    id: id(),
    tenantId: tenantId(),
    userId: uuid("user_id").notNull(),
    /** Início do período aquisitivo debitado (aniversário de admissão). */
    acquisitionStart: date("acquisition_start", { mode: "string" }).notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    /** Dias corridos de descanso (fim = início + dias - 1). */
    days: smallint("days").notNull(),
    /** Abono pecuniário: dias "vendidos" junto com esta parte (até 1/3 do período). */
    abonoDays: smallint("abono_days").notNull().default(0),
    status: text("status", { enum: VACATION_STATUSES }).notNull().default("pending"),
    source: text("source", { enum: VACATION_SOURCES }).notNull().default("request"),
    /** Mensagem de quem pediu ou lançou. */
    note: text("note"),
    /** Comentário de quem aprovou ou recusou. */
    decisionNote: text("decision_note"),
    requestedBy: uuid("requested_by").notNull(),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "date" }),
    cancelledBy: uuid("cancelled_by"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: "date" }),
    ...timestamps(),
  },
  (t) => [
    unique("vacation_requests_tenant_id_id_key").on(t.tenantId, t.id),
    foreignKey({ name: "vacation_requests_user_fk", columns: [t.tenantId, t.userId], foreignColumns: [users.tenantId, users.id] }).onDelete("cascade"),
    foreignKey({ name: "vacation_requests_requested_by_fk", columns: [t.tenantId, t.requestedBy], foreignColumns: [users.tenantId, users.id] }),
    foreignKey({ name: "vacation_requests_decided_by_fk", columns: [t.tenantId, t.decidedBy], foreignColumns: [users.tenantId, users.id] }),
    foreignKey({ name: "vacation_requests_cancelled_by_fk", columns: [t.tenantId, t.cancelledBy], foreignColumns: [users.tenantId, users.id] }),
    index("vacation_requests_user_idx").on(t.tenantId, t.userId, t.startDate),
    index("vacation_requests_status_idx").on(t.tenantId, t.status),
    check("vacation_requests_days_range", sql`${t.days} between 1 and 30`),
    check("vacation_requests_abono_range", sql`${t.abonoDays} between 0 and 10`),
    check("vacation_requests_end_date", sql`${t.endDate} = ${t.startDate} + (${t.days} - 1)`),
    check("vacation_requests_after_acquisition", sql`${t.startDate} >= ${t.acquisitionStart}`),
    check("vacation_requests_not_self_decision", sql`${t.decidedBy} is null or ${t.decidedBy} <> ${t.userId}`),
    check("vacation_requests_pending_undecided", sql`${t.status} <> 'pending' or (${t.decidedBy} is null and ${t.decidedAt} is null)`),
    check("vacation_requests_decided", sql`${t.status} not in ('approved', 'rejected') or (${t.decidedBy} is not null and ${t.decidedAt} is not null)`),
    check("vacation_requests_cancelled", sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null and ${t.cancelledBy} is not null)`),
    check("vacation_requests_record_approved", sql`${t.source} = 'request' or ${t.status} in ('approved', 'cancelled')`),
    check("vacation_requests_note_length", sql`char_length(${t.note}) <= ${sql.raw(String(VACATION_NOTE_MAX))}`),
    check("vacation_requests_decision_note_length", sql`char_length(${t.decisionNote}) <= ${sql.raw(String(VACATION_NOTE_MAX))}`),
  ],
);
