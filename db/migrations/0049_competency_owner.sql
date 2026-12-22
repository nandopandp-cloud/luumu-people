DROP INDEX "competencies_tenant_name_key";--> statement-breakpoint
ALTER TABLE "competencies" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "competencies" ADD CONSTRAINT "competencies_created_by_fk" FOREIGN KEY ("tenant_id","created_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "competencies_tenant_name_key" ON "competencies" USING btree ("tenant_id","name") WHERE "competencies"."archived_at" is null;--> statement-breakpoint
-- Autoria das competências já criadas pela tela (o catálogo base fica sem autor: só G&G/Admin mexem nele).
UPDATE "competencies" c SET "created_by" = a."actor_user_id"
FROM "audit_logs" a
WHERE a."tenant_id" = c."tenant_id" AND a."resource_type" = 'competency' AND a."resource_id" = c."id"::text
  AND a."metadata"->>'what' = 'competency_created' AND a."actor_user_id" IS NOT NULL;
