import { MarkdownVariant, Property, Store } from '@activepieces/pieces-framework';
import { tickUtils } from './ticks';

const LAST_TICK_KEY = 'lastTick';

export const setupNote = () =>
  Property.MarkDown({
    variant: MarkdownVariant.INFO,
    value:
      'Add **Wait for Scheduled Second** (from this same piece) as the **first step** of the flow. All runs of a minute are created at the start of that minute, and that step holds each one until its second.',
  });

export async function emitTicks(store: Store, ticksOf: (minute: number) => number[]) {
  const now = Date.now();
  const lastTick = (await store.get<number>(LAST_TICK_KEY)) ?? 0;
  const ticks = tickUtils.due({ ticks: ticksOf(tickUtils.minuteStart(now)), now, lastTick });
  if (ticks.length > 0) {
    await store.put(LAST_TICK_KEY, ticks[ticks.length - 1]);
  }
  return ticks.map(tickUtils.toEvent);
}

export const sampleTick = {
  scheduled_at: '2026-12-27T20:40:10.000Z',
  second: 10,
  epoch_ms: 1798404010000,
};
