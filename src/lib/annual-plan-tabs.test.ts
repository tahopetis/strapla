import { describe, expect, it } from 'vitest';
import {
  safeAnnualPlanReturnTo,
  annualPlanReturnToHref,
  annualPlanTabHref,
  resolveAnnualPlanTab,
} from './annual-plan-tabs';

const PLAN_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_PLAN_ID = '22222222-2222-4222-8222-222222222222';

describe('resolveAnnualPlanTab (#173)', () => {
  it('accepts the three tab values', () => {
    expect(resolveAnnualPlanTab('overview')).toBe('overview');
    expect(resolveAnnualPlanTab('programs')).toBe('programs');
    expect(resolveAnnualPlanTab('recurring-ops')).toBe('recurring-ops');
  });

  it('falls back to overview when missing or unknown', () => {
    expect(resolveAnnualPlanTab(undefined)).toBe('overview');
    expect(resolveAnnualPlanTab('')).toBe('overview');
    expect(resolveAnnualPlanTab('budget')).toBe('overview');
    expect(resolveAnnualPlanTab(['nope', 'programs'])).toBe('overview');
  });

  it('uses the first value when the query parameter repeats', () => {
    expect(resolveAnnualPlanTab(['programs', 'overview'])).toBe('programs');
    expect(resolveAnnualPlanTab(['unknown', 'programs'])).toBe('overview');
  });
});

describe('annualPlanTabHref (#173)', () => {
  it('sets the requested tab on a clean annual plan path', () => {
    expect(annualPlanTabHref(PLAN_ID, 'programs')).toBe(
      `/plan/annual/${PLAN_ID}?tab=programs`,
    );
    expect(annualPlanTabHref(PLAN_ID, 'overview')).toBe(
      `/plan/annual/${PLAN_ID}?tab=overview`,
    );
  });

  it('keeps every other query parameter and replaces only tab', () => {
    const href = annualPlanTabHref(PLAN_ID, 'recurring-ops', {
      tab: 'programs',
      'programs.q': 'workplace',
      'programs.page': '2',
      message: 'Saved.',
    });
    const url = new URL(href, 'http://strapla.test');
    expect(url.pathname).toBe(`/plan/annual/${PLAN_ID}`);
    expect(url.searchParams.get('tab')).toBe('recurring-ops');
    expect(url.searchParams.get('programs.q')).toBe('workplace');
    expect(url.searchParams.get('programs.page')).toBe('2');
    expect(url.searchParams.get('message')).toBe('Saved.');
    expect(url.searchParams.getAll('tab')).toEqual(['recurring-ops']);
  });

  it('keeps repeated query parameters', () => {
    const href = annualPlanTabHref(PLAN_ID, 'programs', { cf: ['a', 'b'] });
    const url = new URL(href, 'http://strapla.test');
    expect(url.searchParams.getAll('cf')).toEqual(['a', 'b']);
  });
});

describe('annualPlanReturnToHref (#173)', () => {
  it('builds the current page URL with the active tab and without old flash text', () => {
    const href = annualPlanReturnToHref(PLAN_ID, 'programs', {
      tab: 'programs',
      'programs.q': 'workplace',
      'programs.page': '3',
      message: 'Old message',
      error: 'Old error',
    });
    const url = new URL(href, 'http://strapla.test');
    expect(url.pathname).toBe(`/plan/annual/${PLAN_ID}`);
    expect(url.searchParams.get('tab')).toBe('programs');
    expect(url.searchParams.get('programs.q')).toBe('workplace');
    expect(url.searchParams.get('programs.page')).toBe('3');
    expect(url.searchParams.has('message')).toBe(false);
    expect(url.searchParams.has('error')).toBe(false);
  });

  it('puts tab first so the reader sees the active view in the URL', () => {
    expect(
      annualPlanReturnToHref(PLAN_ID, 'overview', { 'x.y': '1' }),
    ).toBe(`/plan/annual/${PLAN_ID}?tab=overview&x.y=1`);
  });
});

describe('safeAnnualPlanReturnTo (#173)', () => {
  it('returns the same plan tab, filters and page when the hidden value is valid', () => {
    expect(
      safeAnnualPlanReturnTo(
        `/plan/annual/${PLAN_ID}?tab=programs&programs.q=workplace&programs.page=2`,
        PLAN_ID,
        'overview',
      ),
    ).toBe(
      `/plan/annual/${PLAN_ID}?tab=programs&programs.q=workplace&programs.page=2`,
    );
  });

  it('honours a valid tab and strips old flash parameters', () => {
    expect(
      safeAnnualPlanReturnTo(
        `/plan/annual/${PLAN_ID}?tab=recurring-ops&message=old&error=old`,
        PLAN_ID,
        'programs',
      ),
    ).toBe(`/plan/annual/${PLAN_ID}?tab=recurring-ops`);
  });

  it('uses the fallback tab when the hidden value is missing, invalid or another plan', () => {
    const expected = `/plan/annual/${PLAN_ID}?tab=programs`;
    expect(safeAnnualPlanReturnTo(null, PLAN_ID, 'programs')).toBe(expected);
    expect(safeAnnualPlanReturnTo('', PLAN_ID, 'programs')).toBe(expected);
    expect(safeAnnualPlanReturnTo('/plan/projects', PLAN_ID, 'programs')).toBe(expected);
    expect(safeAnnualPlanReturnTo(`/plan/annual/${OTHER_PLAN_ID}?tab=programs`, PLAN_ID, 'programs')).toBe(
      expected,
    );
    expect(safeAnnualPlanReturnTo(`https://evil.test/plan/annual/${PLAN_ID}`, PLAN_ID, 'programs')).toBe(
      expected,
    );
    expect(safeAnnualPlanReturnTo(`//evil.test/plan/annual/${PLAN_ID}?tab=programs`, PLAN_ID, 'recurring-ops')).toBe(
      `/plan/annual/${PLAN_ID}?tab=recurring-ops`,
    );
  });

  it('falls back to the fallback tab when the query carries an unknown or missing tab', () => {
    expect(
      safeAnnualPlanReturnTo(`/plan/annual/${PLAN_ID}?programs.q=work`, PLAN_ID, 'programs'),
    ).toBe(`/plan/annual/${PLAN_ID}?tab=programs&programs.q=work`);
    expect(
      safeAnnualPlanReturnTo(`/plan/annual/${PLAN_ID}?tab=budget&programs.page=2`, PLAN_ID, 'programs'),
    ).toBe(`/plan/annual/${PLAN_ID}?tab=programs&programs.page=2`);
  });
});
