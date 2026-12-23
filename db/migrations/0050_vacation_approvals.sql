CREATE TABLE "vacation_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"step" smallint NOT NULL,
	"step_owner_id" uuid,
	"approved_by" uuid NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vacation_approvals_step_range" CHECK ("vacation_approvals"."step" between 1 and 10),
	CONSTRAINT "vacation_approvals_note_length" CHECK (char_length("vacation_approvals"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "vacation_requests" DROP CONSTRAINT "vacation_requests_decided";--> statement-breakpoint
ALTER TABLE "vacation_requests" ADD COLUMN "auto_approved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "vacation_approvals" ADD CONSTRAINT "vacation_approvals_request_fk" FOREIGN KEY ("tenant_id","request_id") REFERENCES "public"."vacation_requests"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_approvals" ADD CONSTRAINT "vacation_approvals_step_owner_fk" FOREIGN KEY ("tenant_id","step_owner_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_approvals" ADD CONSTRAINT "vacation_approvals_approved_by_fk" FOREIGN KEY ("tenant_id","approved_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vacation_approvals_request_step_key" ON "vacation_approvals" USING btree ("tenant_id","request_id","step");--> statement-breakpoint
ALTER TABLE "vacation_requests" ADD CONSTRAINT "vacation_requests_auto_approved" CHECK (not "vacation_requests"."auto_approved" or ("vacation_requests"."source" = 'request' and "vacation_requests"."decided_by" is null and "vacation_requests"."status" in ('approved', 'cancelled')));--> statement-breakpoint
ALTER TABLE "vacation_requests" ADD CONSTRAINT "vacation_requests_decided" CHECK ("vacation_requests"."status" not in ('approved', 'rejected') or ("vacation_requests"."decided_at" is not null and ("vacation_requests"."decided_by" is not null or ("vacation_requests"."auto_approved" and "vacation_requests"."status" = 'approved'))));