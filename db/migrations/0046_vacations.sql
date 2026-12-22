CREATE TABLE "vacation_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"acquisition_start" date NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"days" smallint NOT NULL,
	"abono_days" smallint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"source" text DEFAULT 'request' NOT NULL,
	"note" text,
	"decision_note" text,
	"requested_by" uuid NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vacation_requests_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "vacation_requests_days_range" CHECK ("vacation_requests"."days" between 1 and 30),
	CONSTRAINT "vacation_requests_abono_range" CHECK ("vacation_requests"."abono_days" between 0 and 10),
	CONSTRAINT "vacation_requests_end_date" CHECK ("vacation_requests"."end_date" = "vacation_requests"."start_date" + ("vacation_requests"."days" - 1)),
	CONSTRAINT "vacation_requests_after_acquisition" CHECK ("vacation_requests"."start_date" >= "vacation_requests"."acquisition_start"),
	CONSTRAINT "vacation_requests_not_self_decision" CHECK ("vacation_requests"."decided_by" is null or "vacation_requests"."decided_by" <> "vacation_requests"."user_id"),
	CONSTRAINT "vacation_requests_pending_undecided" CHECK ("vacation_requests"."status" <> 'pending' or ("vacation_requests"."decided_by" is null and "vacation_requests"."decided_at" is null)),
	CONSTRAINT "vacation_requests_decided" CHECK ("vacation_requests"."status" not in ('approved', 'rejected') or ("vacation_requests"."decided_by" is not null and "vacation_requests"."decided_at" is not null)),
	CONSTRAINT "vacation_requests_cancelled" CHECK (("vacation_requests"."status" = 'cancelled') = ("vacation_requests"."cancelled_at" is not null and "vacation_requests"."cancelled_by" is not null)),
	CONSTRAINT "vacation_requests_record_approved" CHECK ("vacation_requests"."source" = 'request' or "vacation_requests"."status" in ('approved', 'cancelled')),
	CONSTRAINT "vacation_requests_note_length" CHECK (char_length("vacation_requests"."note") <= 500),
	CONSTRAINT "vacation_requests_decision_note_length" CHECK (char_length("vacation_requests"."decision_note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "vacation_requests" ADD CONSTRAINT "vacation_requests_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_requests" ADD CONSTRAINT "vacation_requests_requested_by_fk" FOREIGN KEY ("tenant_id","requested_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_requests" ADD CONSTRAINT "vacation_requests_decided_by_fk" FOREIGN KEY ("tenant_id","decided_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_requests" ADD CONSTRAINT "vacation_requests_cancelled_by_fk" FOREIGN KEY ("tenant_id","cancelled_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vacation_requests_user_idx" ON "vacation_requests" USING btree ("tenant_id","user_id","start_date");--> statement-breakpoint
CREATE INDEX "vacation_requests_status_idx" ON "vacation_requests" USING btree ("tenant_id","status");