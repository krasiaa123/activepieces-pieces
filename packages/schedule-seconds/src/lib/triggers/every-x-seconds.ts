import { createTrigger, Property, TriggerStrategy } from '@activepieces/pieces-framework';
import { emitTicks, sampleTick, setupNote } from '../common/emit';
import { tickUtils } from '../common/ticks';

export const everyXSecondsTrigger = createTrigger({
  name: 'every_x_seconds',
  classification: 'READ',
  displayName: 'Every X Seconds',
  description: 'Runs the flow on a fixed interval shorter than a minute.',
  aiMetadata: {
    description:
      'Fires on a fixed interval of 1 to 59 seconds. The runs of each minute are created together at the start of that minute, so the first step of the flow must be Wait for Scheduled Second. For a minute or longer, use the Schedule piece.',
  },
  type: TriggerStrategy.POLLING,
  sampleData: sampleTick,
  props: {
    note: setupNote(),
    seconds: Property.Number({
      displayName: 'Seconds',
      description: 'Whole number from 1 to 59. Every tick is a full flow run: 10 seconds means 8,640 runs a day. Below 5 seconds, runs are likely to start late.',
      required: true,
      defaultValue: 10,
    }),
  },
  async onEnable(context) {
    tickUtils.parseInterval(context.propsValue.seconds);
    context.setSchedule({ cronExpression: '* * * * *', timezone: 'UTC' });
  },
  async onDisable() {
    return;
  },
  async run(context) {
    const seconds = tickUtils.parseInterval(context.propsValue.seconds);
    return await emitTicks(context.store, (minute) => tickUtils.forInterval(seconds, minute));
  },
  async test(context) {
    const seconds = tickUtils.parseInterval(context.propsValue.seconds);
    return tickUtils.forInterval(seconds, tickUtils.minuteStart(Date.now())).slice(0, 5).map(tickUtils.toEvent);
  },
});
