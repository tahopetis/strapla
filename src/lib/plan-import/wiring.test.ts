import { describe, expect, it } from 'vitest';
import {
  PlanImportWiringError,
  decodePlanImportSelection,
  matchIntendedParent,
} from './wiring';

/**
 * The wizard's third step posts the file again plus a selection and the parent
 * of every ticked line (#129). The server never trusts either field: this module
 * is the one place that reads them, so a malformed payload is refused as a
 * whole instead of reaching the planner with a half-understood shape.
 */

describe('decodePlanImportSelection', () => {
  it('reads ticked lines and the wiring map', () => {
    const selection = decodePlanImportSelection(
      '[2,5]',
      '{"2":"si-1","5":"si-2"}',
    );

    expect([...selection.lines]).toEqual([2, 5]);
    expect(selection.parents.get(2)).toBe('si-1');
    expect(selection.parents.get(5)).toBe('si-2');
  });

  it('treats a missing payload as an empty selection', () => {
    const none = decodePlanImportSelection(null, undefined);
    expect(none.lines.size).toBe(0);
    expect(none.parents.size).toBe(0);

    const blank = decodePlanImportSelection('', '');
    expect(blank.lines.size).toBe(0);
    expect(blank.parents.size).toBe(0);
  });

  it('deduplicates a repeated line', () => {
    const selection = decodePlanImportSelection('[2,2,5]', '{}');
    expect([...selection.lines]).toEqual([2, 5]);
  });

  it('refuses a selection that is not a list of physical lines', () => {
    for (const payload of ['{"2":true}', '[0]', '[-1]', '[1.5]', '["2"]', '[null]', 'nope']) {
      expect(() => decodePlanImportSelection(payload, '{}'), payload).toThrow(
        PlanImportWiringError,
      );
    }
  });

  it('refuses a wiring map that is not line → id', () => {
    for (const payload of ['[]', '{"2":""}', '{"two":"si-1"}', '{"0":"si-1"}', 'nope', '{"2":7}']) {
      expect(() => decodePlanImportSelection('[2]', payload), payload).toThrow(
        PlanImportWiringError,
      );
    }
  });

  it('keeps the error message the wizard shows', () => {
    expect(() => decodePlanImportSelection('nope', '{}')).toThrow(
      'The import selection could not be read. Validate the file again.',
    );
    expect(() => decodePlanImportSelection('[]', 'nope')).toThrow(
      'The import wiring could not be read. Validate the file again.',
    );
  });
});

describe('matchIntendedParent', () => {
  const options = [
    { value: 'si-1', code: 'SI-01', label: 'SI-01 · Digital Workplace' },
    { value: 'si-2', code: 'SI-02', label: 'SI-02 · Core Network' },
  ];

  it('matches the hint case-insensitively and ignores surrounding space', () => {
    expect(matchIntendedParent(' si-02 ', options)).toBe('si-2');
    expect(matchIntendedParent('SI-01', options)).toBe('si-1');
  });

  it('returns null when the hint is absent or does not name an option', () => {
    expect(matchIntendedParent(null, options)).toBeNull();
    expect(matchIntendedParent('  ', options)).toBeNull();
    expect(matchIntendedParent('SI-99', options)).toBeNull();
  });

  it('never validates the hint, so an unknown code simply selects nothing', () => {
    // #129: the hint only pre-selects; the wizard still requires a real choice
    // and the server re-validates the posted parent id.
    expect(matchIntendedParent('not a code', options)).toBeNull();
  });
});
