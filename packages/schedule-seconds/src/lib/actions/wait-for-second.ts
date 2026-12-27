import { createAction, ExecutionType, Property } from '@activepieces/pieces-framework';

// Short waits stay in the process. Longer ones pause the run, which frees the worker:
// sleeping runs would otherwise occupy every worker slot (5 by default).
const MAX_IN_PROCESS_WAIT_MS = 2_000;

export const waitForSecondAction = createAction({
  name: 'wait_for_second',
  classification: 'READ',
  displayName: 'Wait for Scheduled Second',
  description: 'Holds the run until the second it was scheduled for. Use it as the first step.',
  audience: 'both',
  aiMetadata: {
    description:
      'Hold a run until its scheduled second. Use only as the first step after Every X Seconds or Cron Expression with Seconds, with the scheduled_at value of the trigger. A time in the past continues immediately.',
    idempotent: true,
  },
  requireAuth: false,
  props: {
    scheduled_at: Property.ShortText({
      displayName: 'Scheduled At',
      description: 'The "scheduled_at" value from the trigger. It is filled in for you; if it is empty, pick it from the trigger data.',
      required: true,
      defaultValue: "{{trigger['scheduled_at']}}",
    }),
  },
  errorHandlingOptions: {
    continueOnFailure: { hide: true },
    retryOnFailure: { hide: true },
  },
  async run(context) {
    const target = parseTime(context.propsValue.scheduled_at);
    const wait = target - Date.now();
    if (context.executionType !== ExecutionType.RESUME && wait > MAX_IN_PROCESS_WAIT_MS) {
      const waitpoint = await context.run.createWaitpoint({
        type: 'DELAY',
        resumeDateTime: new Date(target).toISOString(),
      });
      context.run.waitForWaitpoint(waitpoint.id);
      return {};
    }
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait, MAX_IN_PROCESS_WAIT_MS)));
    }
    return result(target);
  },
  async test(context) {
    return result(parseTime(context.propsValue.scheduled_at));
  },
});

function parseTime(value: string): number {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) {
    throw new Error(`"${value}" is not a valid time. Map the scheduled_at value from the trigger.`);
  }
  return time;
}

function result(target: number) {
  const now = Date.now();
  return {
    scheduled_at: new Date(target).toISOString(),
    started_at: new Date(now).toISOString(),
    late_by_ms: Math.max(0, now - target),
  };
}
