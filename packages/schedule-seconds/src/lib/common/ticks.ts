const MINUTE_MS = 60_000;
// A poll meant for hh:mm:00 can start marginally early when server clocks differ.
const EARLY_START_TOLERANCE_MS = 2_000;

/** The minute a poll belongs to, as epoch milliseconds. */
function minuteStart(now: number): number {
  return Math.floor((now + EARLY_START_TOLERANCE_MS) / MINUTE_MS) * MINUTE_MS;
}

/** Aligned to the epoch, so intervals that do not divide 60 (45 s) stay evenly spaced across minutes. */
function forInterval(seconds: number, minute: number): number[] {
  const step = seconds * 1000;
  const ticks: number[] = [];
  for (let tick = Math.ceil(minute / step) * step; tick < minute + MINUTE_MS; tick += step) {
    ticks.push(tick);
  }
  return ticks;
}

function forSeconds(seconds: number[], minute: number): number[] {
  return seconds.map((second) => minute + second * 1000);
}

/**
 * Removes ticks that were already emitted. When a poll starts late, only the latest missed
 * tick is kept, because running all of them at once would be a burst rather than a schedule.
 */
function due({ ticks, now, lastTick }: { ticks: number[]; now: number; lastTick: number }): number[] {
  const fresh = ticks.filter((tick) => tick > lastTick);
  const missed = fresh.filter((tick) => tick <= now);
  return [...missed.slice(-1), ...fresh.filter((tick) => tick > now)];
}

function toEvent(tick: number) {
  const date = new Date(tick);
  return { scheduled_at: date.toISOString(), second: date.getUTCSeconds(), epoch_ms: tick };
}

function parseInterval(input: unknown): number {
  const seconds = Number(input);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 59) {
    throw new Error(`Seconds must be a whole number from 1 to 59, but received "${input}".`);
  }
  return seconds;
}

/** Splits a six-field expression: the server schedules the minutes, this piece adds the seconds. */
function parseCron(expression: string): { seconds: number[]; minuteCron: string } {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 6) {
    throw new Error(
      `"${expression}" has ${fields.length} fields, but 6 are needed: second, minute, hour, day of month, month, weekday. Example: */10 * * * * *`,
    );
  }
  const [secondField, ...rest] = fields;
  return { seconds: parseSecondField(secondField), minuteCron: rest.join(' ') };
}

function parseSecondField(field: string): number[] {
  const seconds = new Set<number>();
  for (const part of field.split(',')) {
    const match = /^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    const step = Number(match?.[4] ?? 1);
    const start = match?.[1] ? 0 : Number(match?.[2]);
    // "5/10" means "from 5 onwards", while a plain "5" is just that second.
    const openEnded = match?.[1] !== undefined || (match?.[4] !== undefined && match?.[3] === undefined);
    const end = openEnded ? 59 : Number(match?.[3] ?? start);
    if (!match || step < 1 || end > 59 || start > end) {
      throw new Error(`Invalid seconds field "${field}". Use values from 0 to 59, e.g. 0, */10, 5-20 or 0,30.`);
    }
    for (let second = start; second <= end; second += step) seconds.add(second);
  }
  return [...seconds].sort((a, b) => a - b);
}

export const tickUtils = { minuteStart, forInterval, forSeconds, due, toEvent, parseInterval, parseCron };
