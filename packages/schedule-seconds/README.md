# Schedule (Seconds) piece for Activepieces

Runs flows on intervals shorter than a minute on an unmodified Activepieces server (0.82.0 or later).

## Setup

1. Use **Every X Seconds** or **Cron Expression with Seconds** as the trigger.
2. Add **Wait for Scheduled Second** as the first step and leave **Scheduled At** as `{{trigger['scheduled_at']}}`.
3. Put the actual work after it.

## How it works

Activepieces rejects schedules shorter than a minute, so the trigger is polled once a minute and creates one run per tick of that minute. The wait step pauses each run until its second.

## Limits

- Without the wait step, all runs of a minute start together.
- Runs start at their second or slightly later, depending on how busy the workers are. `late_by_ms` in the wait step's output shows the delay.
- Every tick is a full run. Every 10 seconds is 8,640 runs a day; below 5 seconds, delays are likely.
- Runs can overlap when the flow takes longer than the interval.
- After you turn the flow off, runs already created for the current minute can still finish.
- If a poll starts late, only the latest missed tick runs.
