import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from '@/db/client';
import {
  annualPlans,
  annualPrograms,
  projects,
  recurringOpsItems,
  strategicInitiatives,
} from '@/db/schema';
import { normaliseOwnerSuggestions } from '@/domain/owner';

/**
 * Shared Owner suggestions (issue #165).
 *
 * Every Owner input offers the distinct Owner values already used in the
 * current strategic plan across the four record types — strategic initiatives,
 * annual programs, projects and recurring ops items. Only live records count:
 * voided initiatives/programs/items and cancelled projects are excluded. The
 * values are trimmed, deduplicated case-insensitively and sorted
 * deterministically by `normaliseOwnerSuggestions`; free text stays allowed, so
 * this is a suggestion list only, never a validation rule.
 */
export async function listOwnerSuggestions(planId: string): Promise<string[]> {
  const db = getDb();
  const [initiativeRows, programRows, projectRows, recurringRows] = await Promise.all([
    db
      .select({ owner: strategicInitiatives.owner })
      .from(strategicInitiatives)
      .where(
        and(
          eq(strategicInitiatives.planId, planId),
          isNull(strategicInitiatives.voidedAt),
        ),
      ),
    db
      .select({ owner: annualPrograms.owner })
      .from(annualPrograms)
      .innerJoin(annualPlans, eq(annualPrograms.annualPlanId, annualPlans.id))
      .where(and(eq(annualPlans.planId, planId), isNull(annualPrograms.voidedAt))),
    db
      .select({ owner: projects.owner })
      .from(projects)
      .innerJoin(annualPrograms, eq(projects.originatingProgramId, annualPrograms.id))
      .innerJoin(annualPlans, eq(annualPrograms.annualPlanId, annualPlans.id))
      .where(
        and(
          eq(annualPlans.planId, planId),
          eq(projects.status, 'active'),
          isNull(annualPrograms.voidedAt),
        ),
      ),
    db
      .select({ owner: recurringOpsItems.owner })
      .from(recurringOpsItems)
      .innerJoin(annualPlans, eq(recurringOpsItems.annualPlanId, annualPlans.id))
      .where(and(eq(annualPlans.planId, planId), isNull(recurringOpsItems.voidedAt))),
  ]);

  return normaliseOwnerSuggestions([
    ...initiativeRows.map((row) => row.owner),
    ...programRows.map((row) => row.owner),
    ...projectRows.map((row) => row.owner),
    ...recurringRows.map((row) => row.owner),
  ]);
}
