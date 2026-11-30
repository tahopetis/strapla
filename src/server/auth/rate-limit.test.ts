import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAttempts, isRateLimited, recordFailedAttempt } from './rate-limit';

/**
 * The login rate limiter (ADR-0002): ten failed attempts for one key within
 * fifteen minutes, then the key is refused until the window resets. The map is
 * process-local, so the tests use a distinct key per case and drive the clock
 * instead of sleeping.
 */
describe('login rate limiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T08:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows a key that has never failed', () => {
    expect(isRateLimited('fresh@example.test')).toBe(false);
  });

  it('allows the first ten failures and refuses the eleventh', () => {
    const key = 'ten-attempts@example.test';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(isRateLimited(key)).toBe(false);
      recordFailedAttempt(key);
    }

    expect(isRateLimited(key)).toBe(true);
  });

  it('keeps the refusal inside the fifteen-minute window', () => {
    const key = 'window@example.test';
    for (let attempt = 0; attempt < 10; attempt += 1) recordFailedAttempt(key);

    vi.advanceTimersByTime(14 * 60 * 1000);
    expect(isRateLimited(key)).toBe(true);

    vi.advanceTimersByTime(60 * 1000 + 1);
    expect(isRateLimited(key)).toBe(false);
  });

  it('starts a fresh window after an expired one', () => {
    const key = 'restart@example.test';
    for (let attempt = 0; attempt < 10; attempt += 1) recordFailedAttempt(key);
    expect(isRateLimited(key)).toBe(true);

    vi.advanceTimersByTime(15 * 60 * 1000 + 1);
    recordFailedAttempt(key);
    expect(isRateLimited(key)).toBe(false);

    for (let attempt = 1; attempt < 10; attempt += 1) recordFailedAttempt(key);
    expect(isRateLimited(key)).toBe(true);
  });

  it('forgets a key on a successful sign-in', () => {
    const key = 'cleared@example.test';
    for (let attempt = 0; attempt < 9; attempt += 1) recordFailedAttempt(key);
    clearAttempts(key);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(isRateLimited(key)).toBe(false);
      recordFailedAttempt(key);
    }
    expect(isRateLimited(key)).toBe(true);
  });

  it('isolates keys from each other', () => {
    const limited = 'one@example.test';
    const other = 'two@example.test';
    for (let attempt = 0; attempt < 10; attempt += 1) recordFailedAttempt(limited);

    expect(isRateLimited(limited)).toBe(true);
    expect(isRateLimited(other)).toBe(false);
  });
});
