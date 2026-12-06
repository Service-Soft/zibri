---
keywords: [recurring, repeating, schedule, every month, weekdays, working days, holidays, due date]
---

# Recurrences
A recurrence says on which days something repeats, such as a task due every July 31 or an invoice billed on the first
of each month. It counts its periods from the day it starts on, and resolves the days it falls on up to any day you
name. The recurring tasks of the [projects plugin](../plugins/projects-plugin.md#repeating-a-task) and the recurring
invoices of the [invoicing plugin](../plugins/invoicing-plugin.md#recurring-invoices) are recurrences, and a model of
your own uses one the same way.

## Key exports
| Export | Kind | Purpose |
|---|---|---|
| `Recurrence` | class | When something recurs: its unit, how many units lie between two periods, the days it falls on and when it ends. A property of your model through `@Property.object` |
| `RecurrenceUtilities` | class | Resolves the days of a recurrence, moves a day off a day that is not a working day, resolves the day of a moment in a time zone, and validates a recurrence and a day |
| `RECURRENCE_UNITS`, `RecurrenceUnit`, `RECURRENCE_UNIT_VALUES` | constant, type, constant | `day`, `week`, `month` and `year`: the units of a recurrence |
| `NON_WORKING_DAY_RULES`, `NonWorkingDayRule`, `NON_WORKING_DAY_RULE_VALUES` | constant, type, constant | `keep`, `previous` and `next`: what happens to a day that is not a working day |

`zibri-contract` has `RecurrenceModel`, the units and the rules of non-working days for your frontend.

## Adding a recurrence to a model
A recurrence is a property of your model, beside the day it starts on and the time zone that says which day it is:

```ts
// src/models/project-review.model.ts
import { Property, Recurrence, Timezone } from 'zibri';

export class ProjectReview {
    @Property.object({ cls: () => Recurrence })
    recurrence!: Recurrence;

    @Property.date()
    startsOn!: Date;

    @Property.string()
    timezone!: Timezone;
}
```

A day is a `Date` at its midnight UTC, such as `2027-01-01`, so it is the same day in every time zone. The periods of a
recurrence are counted from `startsOn`, which is the first day it may fall on:

| Option | What it is |
|---|---|
| `every` | How many units lie between two periods, such as 3 for every quarter with `month`. Required |
| `unit` | `day`, `week`, `month` or `year`. Required |
| `weekdays` | With `week`: the weekdays of each week, 0 for Sunday to 6 for Saturday. A week starts on a Monday. The weekday of `startsOn` by default |
| `dayOfMonth` | With `month` and `year`: the day of the month, 1 to 31, or -1 for the last day. A month without the day takes its last day, so the 31st falls on April 30 and the 29th of February on the 28th in a year that is no leap year. The day of `startsOn` by default |
| `month` | With `year`: the month, 1 for January to 12. The month of `startsOn` by default |
| `until` | The last day an occurrence may fall on. None by default |
| `count` | The most occurrences, counted from `startsOn`. None by default |

## Validating a recurrence
The decorators of `Recurrence` validate each value on its own. `validateRecurrence` of `RecurrenceUtilities` validates
them together with `startsOn`, and throws a `BadRequestError` when they do not fit: `weekdays` without the unit `week`,
`dayOfMonth` with `day` or `week`, `month` without `year`, an `until` before `startsOn`, or a `startsOn` or `until` with
a time. Call it where your model is created and changed. `validateDay` validates that a single date is a day.

## Resolving the days it falls on
`resolveOccurrences` returns the days a recurrence falls on, in their order, from `startsOn` to the day you pass, or to
the `until` of the recurrence when that is earlier, and at most `count` of them. `resolveDay` returns the day a moment
falls on in a time zone:

```ts
// src/services/find-upcoming-reviews.function.ts
import { Ms, RecurrenceUtilities } from 'zibri';

import { ProjectReview } from '../models/project-review.model';

export function findUpcomingReviews(review: ProjectReview, now: Date): Date[] {
    const today: Date = RecurrenceUtilities.resolveDay(now, review.timezone);
    const inNinetyDays: Date = new Date(today.getTime() + (90 * Ms.DAY));
    return RecurrenceUtilities.resolveOccurrences(review.recurrence, review.startsOn, inNinetyDays)
        .filter(day => day.getTime() >= today.getTime());
}
```

## Keeping days to working days
`resolveWorkingDay` keeps a day that is not a working day, or moves it to the previous or the next working day, as the
rule says. Which days are working days is yours to answer:

```ts
// src/services/resolve-review-day.function.ts
import { type NonWorkingDayRule, RecurrenceUtilities } from 'zibri';

// your own holidays
const holidays: Set<number> = new Set([Date.UTC(2027, 0, 1), Date.UTC(2027, 11, 25), Date.UTC(2027, 11, 26)]);

export function resolveReviewDay(day: Date, rule: NonWorkingDayRule): Date {
    return RecurrenceUtilities.resolveWorkingDay(day, rule, candidate => candidate.getUTCDay() !== 0
        && candidate.getUTCDay() !== 6
        && !holidays.has(candidate.getTime()));
}
```

A day without a working day within a year of it is kept.

## See also
- [Projects plugin](../plugins/projects-plugin.md#repeating-a-task) — recurring tasks, kept to the working days of a project
- [Invoicing plugin](../plugins/invoicing-plugin.md#recurring-invoices) — recurring invoices
- [Models](./models.md) — the properties of a model
- [Cron](../background-work/cron.md) — running work on a schedule
