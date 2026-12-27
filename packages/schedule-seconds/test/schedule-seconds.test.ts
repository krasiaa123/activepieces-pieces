import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { scheduleSeconds: piece } = await import(process.env['PIECE_ENTRY'] ?? '../src/index');

const T = Date.parse('2026-12-27T20:40:00.000Z');
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T + 300); });
afterEach(() => vi.useRealTimers());

function context(propsValue: any) {
  const data = new Map<string, any>();
  const schedules: any[] = [];
  return {
    propsValue, schedules, setSchedule: (s: any) => schedules.push(s),
    store: { get: async (k: string) => data.get(k) ?? null, put: async (k: string, v: any) => data.set(k, v) },
  } as any;
}
const trigger = (name: string) => piece.getTrigger(name);
const times = (events: any[]) => events.map((e) => e.scheduled_at.slice(14, 19));

describe('Every X Seconds', () => {
  it('asks the server for a schedule it accepts', async () => {
    const ctx = context({ seconds: 10 });
    await trigger('every_x_seconds').onEnable(ctx);
    expect(ctx.schedules).toEqual([{ cronExpression: '* * * * *', timezone: 'UTC' }]);
  });
  it('emits every tick of the minute once', async () => {
    const ctx = context({ seconds: 10 });
    expect(times(await trigger('every_x_seconds').run(ctx))).toEqual(['40:00', '40:10', '40:20', '40:30', '40:40', '40:50']);
    vi.setSystemTime(T + 5000);
    expect(await trigger('every_x_seconds').run(ctx)).toEqual([]);
  });
  it.each([1, 7, 10, 45, 59])('keeps %s s evenly spaced over an hour, even with jittery polls', async (seconds) => {
    const ctx = context({ seconds });
    const all: number[] = [];
    for (let m = 0; m < 60; m++) {
      vi.setSystemTime(T + m * 60_000 + (m % 3 === 0 ? -500 : 0));
      all.push(...(await trigger('every_x_seconds').run(ctx)).map((e: any) => e.epoch_ms));
    }
    expect(all.length).toBeGreaterThanOrEqual(Math.floor(3600 / seconds) - 1);
    expect(all.slice(1).every((t, i) => t - all[i] === seconds * 1000)).toBe(true);
  });
  it('does not burst after a late poll', async () => {
    vi.setSystemTime(T + 35_000);
    expect(times(await trigger('every_x_seconds').run(context({ seconds: 10 })))).toEqual(['40:30', '40:40', '40:50']);
  });
  it.each([0, 60, 1.5, 'x'])('rejects %s', async (seconds) => {
    await expect(trigger('every_x_seconds').onEnable(context({ seconds }))).rejects.toThrow('1 to 59');
  });
});

describe('Cron with seconds', () => {
  const enable = async (cron_expression: string, timezone = 'Europe/Sofia') => {
    const ctx = context({ cron_expression, timezone });
    await trigger('cron_with_seconds').onEnable(ctx);
    return ctx;
  };
  it.each([
    ['*/20 * 9-17 * * 1-5', ['40:00', '40:20', '40:40']], ['0,30 * 9-17 * * 1-5', ['40:00', '40:30']],
    ['5-7 * 9-17 * * 1-5', ['40:05', '40:06', '40:07']], ['50/5 * 9-17 * * 1-5', ['40:50', '40:55']], ['15 * 9-17 * * 1-5', ['40:15']],
  ])('%s', async (expression, expected) => {
    const ctx = await enable(expression);
    expect(ctx.schedules).toEqual([{ cronExpression: '* 9-17 * * 1-5', timezone: 'Europe/Sofia' }]);
    expect(times(await trigger('cron_with_seconds').run(ctx))).toEqual(expected);
  });
  it('explains mistakes', async () => {
    await expect(enable('*/5 * * * *')).rejects.toThrow('6 are needed');
    for (const bad of ['60', 'a', '*/0', '30-10', '1-70']) await expect(enable(`${bad} * * * * *`)).rejects.toThrow('Invalid seconds');
    await expect(enable('0 * * * * *', 'Sofia')).rejects.toThrow('Unknown timezone');
  });
});

describe('Wait for Scheduled Second', () => {
  const run = (offset: number, executionType = 'BEGIN') => {
    const hooks = { createWaitpoint: vi.fn(async () => ({ id: 'w' })), waitForWaitpoint: vi.fn() };
    const result = piece.getAction('wait_for_second').run({ propsValue: { scheduled_at: new Date(Date.now() + offset).toISOString() }, executionType, run: hooks });
    return { hooks, result };
  };
  it('pauses the run for longer waits', async () => {
    const { hooks, result } = run(20_000);
    await result;
    expect(hooks.createWaitpoint).toHaveBeenCalledWith({ type: 'DELAY', resumeDateTime: '2026-12-27T20:40:20.300Z' });
    expect(hooks.waitForWaitpoint).toHaveBeenCalledWith('w');
  });
  it('sleeps briefly, and passes when resumed or late', async () => {
    const short = run(1500);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await short.result).toMatchObject({ late_by_ms: 0 });
    expect(short.hooks.createWaitpoint).not.toHaveBeenCalled();
    expect(await run(-800).result).toMatchObject({ late_by_ms: 800 });
    expect(await run(-100, 'RESUME').result).toMatchObject({ late_by_ms: 100 });
  });
});
