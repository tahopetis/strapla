/**
 * The wizard's wiring payload (#129).
 *
 * Step three of the popup wizard posts the file again together with the lines
 * the user ticked and the parent record id of every ticked line. This module is
 * the single place that reads those two JSON fields; the server action and the
 * index page share it. A malformed payload is refused as a whole: a half-read
 * wiring map must never reach the planner.
 *
 * The hint matcher is deliberately lenient: the template's intended-parent
 * column is free text, only ever used to pre-select a dropdown, and never
 * validated.
 */

export class PlanImportWiringError extends Error {}

/** A parent choice the wizard offers in step three. */
export interface PlanImportParentOption {
  /** The record id the form posts. */
  value: string;
  /** The record code, matched against the file's intended-parent hint. */
  code: string;
  /** Display label, for example `SI-01 · Digital Workplace`. */
  label: string;
}

export interface PlanImportSelection {
  /** The lines the user ticked, as a set. */
  lines: ReadonlySet<number>;
  /** The parent record id by physical line. */
  parents: ReadonlyMap<number, string>;
}

function readJson(payload: string | null | undefined, message: string): unknown {
  if (payload === null || payload === undefined || payload.trim() === '') return undefined;
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    throw new PlanImportWiringError(message);
  }
}

function isPhysicalLine(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

/**
 * Reads `selectedLines` and `wiring`. Missing fields mean an empty selection,
 * which a load refuses per row instead of failing the whole request; a present
 * field must be well-formed.
 */
export function decodePlanImportSelection(
  selectedLinesJson: string | null | undefined,
  wiringJson: string | null | undefined,
): PlanImportSelection {
  const lines = new Set<number>();
  const rawLines = readJson(
    selectedLinesJson,
    'The import selection could not be read. Validate the file again.',
  );
  if (rawLines !== undefined) {
    if (!Array.isArray(rawLines) || !rawLines.every(isPhysicalLine)) {
      throw new PlanImportWiringError(
        'The import selection could not be read. Validate the file again.',
      );
    }
    for (const line of rawLines) lines.add(line);
  }

  const parents = new Map<number, string>();
  const rawWiring = readJson(
    wiringJson,
    'The import wiring could not be read. Validate the file again.',
  );
  if (rawWiring !== undefined) {
    if (typeof rawWiring !== 'object' || rawWiring === null || Array.isArray(rawWiring)) {
      throw new PlanImportWiringError(
        'The import wiring could not be read. Validate the file again.',
      );
    }
    for (const [rawLine, rawId] of Object.entries(rawWiring as Record<string, unknown>)) {
      const line = Number(rawLine);
      if (!isPhysicalLine(line) || typeof rawId !== 'string' || rawId.trim() === '') {
        throw new PlanImportWiringError(
          'The import wiring could not be read. Validate the file again.',
        );
      }
      parents.set(line, rawId.trim());
    }
  }

  return { lines, parents };
}

/**
 * The dropdown pre-selection for one row: a case-insensitive code match against
 * the offered options, or null when the hint is absent or names nothing. The
 * hint is never validated and never posted as a parent itself.
 */
export function matchIntendedParent(
  hint: string | null | undefined,
  options: readonly PlanImportParentOption[],
): string | null {
  const wanted = hint?.trim().toLowerCase();
  if (!wanted) return null;
  return options.find((option) => option.code.trim().toLowerCase() === wanted)?.value ?? null;
}
