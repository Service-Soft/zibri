import cron, { ParsedFields, ScheduledTask } from 'node-cron';

import { getZonedDate } from '../localization/get-zoned-date.function';
import { Timezone } from '../localization/models/timezone.model';
import { ZonedDate } from '../localization/models/zoned-date.model';
import { resolveZoneOffset } from '../localization/resolve-zone-offset.function';
import { Ms } from '../utilities/ms';

/**
 * How many days ahead the next slot is looked for, as far as node-cron looks: a schedule naming the 29th of February on
 * a Monday has one every 28 years, one naming the 30th of February none.
 */
const MAX_DAYS_AHEAD: number = 366 * 100;

/**
 * Where on a day it is asked whether the schedule names the day: noon, which no zone skips or goes through twice.
 */
const NOON_IN_MS: number = 12 * Ms.HOUR;

/**
 * How far the wall clock of a zone is ahead of UTC over a day, in milliseconds: the same twice, or the two offsets of a
 * day its clocks change on.
 */
type DayOffsets = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    lowest: number,
    // eslint-disable-next-line jsdoc/require-jsdoc
    highest: number
};

/**
 * A slot found on a day: when it is, and the time on the wall clock it is named by.
 */
type FoundSlot = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    instant: number,
    // eslint-disable-next-line jsdoc/require-jsdoc
    wall: number
};

/**
 * The slots of a cron expression on the wall clock of a zone, found from the expression a day at a time.
 *
 * Each day the expression names has a slot at each time of day it names, and only one: a time the clocks go through
 * twice is a slot the first time, and a time the clocks skip is one where it would have been, later by as much as the
 * clocks moved. So a job at 02:30 runs once every day in a zone that changes its clocks at 02:00, as `Temporal` reads
 * such a time by default. What a day of the month, a month and a weekday mean is node-cron's.
 */
export class CronSchedule {
    private readonly hoursLatestFirst: number[];
    private readonly minutesLatestFirst: number[];
    private readonly secondsLatestFirst: number[];
    private readonly hoursEarliestFirst: number[];
    private readonly minutesEarliestFirst: number[];
    private readonly secondsEarliestFirst: number[];

    /**
     * Which days the expression names: its day of the month, month and weekday at every time of day, never started.
     */
    private readonly days: ScheduledTask;

    constructor(expression: string, readonly timezone: Timezone) {
        const fields: ParsedFields = cron.parse(expression);
        this.hoursEarliestFirst = [...fields.hour].sort((a, b) => a - b);
        this.minutesEarliestFirst = [...fields.minute].sort((a, b) => a - b);
        this.secondsEarliestFirst = [...fields.second].sort((a, b) => a - b);
        this.hoursLatestFirst = [...this.hoursEarliestFirst].reverse();
        this.minutesLatestFirst = [...this.minutesEarliestFirst].reverse();
        this.secondsLatestFirst = [...this.secondsEarliestFirst].reverse();
        const calendarFields: string[] = expression.trim().split(/\s+/)
            .slice(-3);
        this.days = cron.createTask(`* * * ${calendarFields.join(' ')}`, () => undefined, { timezone });
    }

    /**
     * Whether a moment is a slot of the schedule.
     * @param date - The moment, of which the whole second counts.
     * @returns True for a slot.
     */
    isSlot(date: Date): boolean {
        const second: number = Math.floor(date.getTime() / Ms.SECOND) * Ms.SECOND;
        return this.findLatestSlot(new Date(second), second - 1)?.getTime() === second;
    }

    /**
     * Finds the latest slot at or before a moment, and after another.
     * @param from - The moment the slot is at or before.
     * @param afterInMs - The moment the slot is after, which bounds how many days are looked at.
     * @returns The slot, or undefined when there is none in between.
     */
    // eslint-disable-next-line sonar/cognitive-complexity
    findLatestSlot(from: Date, afterInMs: number): Date | undefined {
        const fromInMs: number = Math.floor(from.getTime() / Ms.SECOND) * Ms.SECOND;
        for (let day: number = this.resolveDayOf(fromInMs); ; day -= Ms.DAY) {
            const offsets: DayOffsets = this.resolveDayOffsets(day);
            // every slot of the day is at or before where the search ends
            if (day + Ms.DAY - offsets.lowest <= afterInMs) {
                return undefined;
            }
            if (!this.isSlotDay(day, offsets)) {
                continue;
            }
            // a later time on the wall can be an earlier slot by as much as the clocks moved that day, and no more
            const moved: number = offsets.highest - offsets.lowest;
            let found: FoundSlot | undefined;
            for (const wall of this.findWallTimes(day, afterInMs + offsets.lowest, fromInMs + offsets.highest, 'latestFirst')) {
                if (found != undefined && wall < found.wall - moved) {
                    break;
                }
                const instant: number = this.resolveSlotInstant(wall, offsets);
                if (instant <= fromInMs && instant > afterInMs && (found == undefined || instant > found.instant)) {
                    found = { instant, wall };
                }
            }
            if (found != undefined) {
                return new Date(found.instant);
            }
        }
    }

    /**
     * Finds the earliest slot after a moment.
     * @param afterInMs - The moment the slot is after.
     * @returns The slot, or undefined for a schedule naming no day in the next hundred years.
     */
    findNextSlot(afterInMs: number): Date | undefined {
        const first: number = this.resolveDayOf(afterInMs);
        for (let day: number = first; day < first + (MAX_DAYS_AHEAD * Ms.DAY); day += Ms.DAY) {
            const offsets: DayOffsets = this.resolveDayOffsets(day);
            if (!this.isSlotDay(day, offsets)) {
                continue;
            }
            const moved: number = offsets.highest - offsets.lowest;
            let found: FoundSlot | undefined;
            for (const wall of this.findWallTimes(day, afterInMs + offsets.lowest, Number.POSITIVE_INFINITY, 'earliestFirst')) {
                if (found != undefined && wall > found.wall + moved) {
                    break;
                }
                const instant: number = this.resolveSlotInstant(wall, offsets);
                if (instant > afterInMs && (found == undefined || instant < found.instant)) {
                    found = { instant, wall };
                }
            }
            if (found != undefined) {
                return new Date(found.instant);
            }
        }
        return undefined;
    }

    /**
     * Finds the next slots after a moment.
     * @param count - How many.
     * @param after - The moment they are after.
     * @returns The slots, the next one first.
     */
    findNextSlots(count: number, after: Date): Date[] {
        const slots: Date[] = [];
        let afterInMs: number = after.getTime();
        while (slots.length < count) {
            const next: Date | undefined = this.findNextSlot(afterInMs);
            if (next == undefined) {
                break;
            }
            slots.push(next);
            afterInMs = next.getTime();
        }
        return slots;
    }

    /**
     * Lets go of the task node-cron keeps of the days, which it lists among every task it was given.
     */
    async destroy(): Promise<void> {
        await this.days.destroy();
    }

    /**
     * Resolves the day of the zone a moment falls on.
     * @param instant - The moment.
     * @returns The day, as the instant its date has in UTC, to which a time on the wall clock is added.
     */
    private resolveDayOf(instant: number): number {
        const zoned: ZonedDate = getZonedDate(new Date(instant), this.timezone);
        return Date.UTC(zoned.year, zoned.month, zoned.day);
    }

    /**
     * Resolves the offsets of the zone over a day: one, or two on a day its clocks change.
     * @param day - The day, as the instant its date has in UTC.
     * @returns The lowest and the highest offset.
     */
    private resolveDayOffsets(day: number): DayOffsets {
        // read beyond either end of the day, as no offset is more than 14 hours, and a zone changes its clocks once a day
        // at most
        const before: number = resolveZoneOffset(day - (14 * Ms.HOUR), this.timezone);
        const after: number = resolveZoneOffset(day + Ms.DAY + (14 * Ms.HOUR), this.timezone);
        return { lowest: Math.min(before, after), highest: Math.max(before, after) };
    }

    /**
     * Resolves when a time on the wall clock is a slot: the first moment it is, or for a time the clocks skip, the
     * moment it would have been with the offset before they moved, which is later by as much as they moved.
     * @param wall - The time, as the instant its date and time have in UTC.
     * @param offsets - The offsets of the zone over its day.
     * @returns The moment.
     */
    private resolveSlotInstant(wall: number, offsets: DayOffsets): number {
        // the higher offset is the earlier moment: of a time gone through twice, the time before the clocks went back
        const earlier: number = wall - offsets.highest;
        // eslint-disable-next-line unicorn/prefer-ternary
        if (earlier + resolveZoneOffset(earlier, this.timezone) === wall) {
            return earlier;
        }
        // the only moment the time is, or for a time skipped, the one it would have been: clocks skip moving ahead, so
        // the offset before is the lower one
        return wall - offsets.lowest;
    }

    /**
     * Whether the schedule names a day: its day of the month, month and weekday, asked at noon of the day.
     * @param day - The day, as the instant its date has in UTC.
     * @param offsets - The offsets of the zone over the day.
     * @returns True for a day with slots.
     */
    private isSlotDay(day: number, offsets: DayOffsets): boolean {
        return this.days.match(new Date(this.resolveSlotInstant(day + NOON_IN_MS, offsets)));
    }

    /**
     * Finds the times of a day the expression names between two times on the wall clock, leaving out each hour and
     * minute outside them.
     * @param day - The day, as the instant its date has in UTC.
     * @param afterWall - The time the times are after.
     * @param untilWall - The time the times are at or before.
     * @param order - Which come first.
     * @yields The times, as the instants their date and time have in UTC.
     */
    // eslint-disable-next-line sonar/cognitive-complexity
    private* findWallTimes(day: number, afterWall: number, untilWall: number, order: 'latestFirst' | 'earliestFirst'): Generator<number> {
        const earliestFirst: boolean = order === 'earliestFirst';
        const hours: number[] = earliestFirst ? this.hoursEarliestFirst : this.hoursLatestFirst;
        const minutes: number[] = earliestFirst ? this.minutesEarliestFirst : this.minutesLatestFirst;
        const seconds: number[] = earliestFirst ? this.secondsEarliestFirst : this.secondsLatestFirst;
        // a span before the times wanted is skipped going ahead and ends the search going back, and one after them the
        // other way around
        for (const hour of hours) {
            const hourStart: number = day + (hour * Ms.HOUR);
            if (hourStart + Ms.HOUR <= afterWall || hourStart > untilWall) {
                if (earliestFirst === (hourStart + Ms.HOUR <= afterWall)) {
                    continue;
                }
                return;
            }
            for (const minute of minutes) {
                const minuteStart: number = hourStart + (minute * Ms.MINUTE);
                if (minuteStart + Ms.MINUTE <= afterWall || minuteStart > untilWall) {
                    if (earliestFirst === (minuteStart + Ms.MINUTE <= afterWall)) {
                        continue;
                    }
                    break;
                }
                for (const second of seconds) {
                    const wall: number = minuteStart + (second * Ms.SECOND);
                    if (wall <= afterWall || wall > untilWall) {
                        if (earliestFirst === (wall <= afterWall)) {
                            continue;
                        }
                        break;
                    }
                    yield wall;
                }
            }
        }
    }
}