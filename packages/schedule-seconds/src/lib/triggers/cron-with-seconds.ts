import { createTrigger, Property, TriggerStrategy } from '@activepieces/pieces-framework';
import { emitTicks, sampleTick, setupNote } from '../common/emit';
import { tickUtils } from '../common/ticks';

export const cronWithSecondsTrigger = createTrigger({
  name: 'cron_with_seconds',
  classification: 'READ',
  displayName: 'Cron Expression with Seconds',
  description: 'Runs the flow on a six-field cron expression that starts with seconds.',
  aiMetadata: {
    description:
      'Fires on a six-field cron expression (second, minute, hour, day of month, month, weekday) in a chosen timezone, e.g. every 10 seconds on weekdays from 9 to 17. The runs of each minute are created together at the start of that minute, so the first step of the flow must be Wait for Scheduled Second.',
  },
  type: TriggerStrategy.POLLING,
  sampleData: sampleTick,
  props: {
    note: setupNote(),
    cron_expression: Property.ShortText({
      displayName: 'Cron Expression',
      description: 'Second, minute, hour, day of month, month, weekday (0-6). Example: */10 * 9-17 * * 1-5 runs every 10 seconds on weekdays from 9:00 to 17:59.',
      required: true,
      defaultValue: '*/10 * * * * *',
    }),
    timezone: Property.ShortText({
      displayName: 'Timezone',
      description: 'IANA timezone name, e.g. Europe/Sofia or UTC.',
      required: true,
      defaultValue: 'UTC',
    }),
  },
  async onEnable(context) {
    const { minuteCron } = tickUtils.parseCron(context.propsValue.cron_expression);
    const timezone = context.propsValue.timezone.trim();
    assertTimezone(timezone);
    context.setSchedule({ cronExpression: minuteCron, timezone });
  },
  async onDisable() {
    return;
  },
  async run(context) {
    const { seconds } = tickUtils.parseCron(context.propsValue.cron_expression);
    return await emitTicks(context.store, (minute) => tickUtils.forSeconds(seconds, minute));
  },
  async test(context) {
    const { seconds } = tickUtils.parseCron(context.propsValue.cron_expression);
    return tickUtils.forSeconds(seconds, tickUtils.minuteStart(Date.now())).slice(0, 5).map(tickUtils.toEvent);
  },
});

function assertTimezone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch {
    throw new Error(`Unknown timezone "${timeZone}". Use an IANA name such as Europe/Sofia.`);
  }
}
