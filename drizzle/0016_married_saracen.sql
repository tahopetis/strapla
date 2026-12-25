-- Every recurring ops item gets a stable code, unique within its annual plan
-- (voided rows keep their code, like annual programs). Existing rows are
-- backfilled deterministically in creation order as RO-<FY>-<NNN>.
ALTER TABLE "recurring_ops_items" ADD COLUMN "code" text;--> statement-breakpoint
UPDATE "recurring_ops_items" AS r
SET "code" = 'RO-' || p."fiscal_year" || '-' || lpad(seq.n::text, 3, '0')
FROM (
	SELECT
		"id",
		"annual_plan_id",
		row_number() OVER (
			PARTITION BY "annual_plan_id" ORDER BY "created_at", "id"
		) AS n
	FROM "recurring_ops_items"
) AS seq
JOIN "annual_plans" AS p ON p."id" = seq."annual_plan_id"
WHERE r."id" = seq."id";--> statement-breakpoint
ALTER TABLE "recurring_ops_items" ALTER COLUMN "code" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "recurring_ops_plan_code_idx" ON "recurring_ops_items" USING btree ("annual_plan_id","code");
