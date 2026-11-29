import { afterAll, describe, expect, it } from '@jest/globals';

import { Timezone } from '../localization/models/timezone.model';
import { Ms } from '../utilities/ms';
import { CronSchedule } from './cron-schedule.model';

// the slots a job waits for, and those a job reaching its slot late or a start after a missed run look back for: found
// from the expression a day at a time, once on every day the expression names, also when the clocks change

const schedules: CronSchedule[] = [];

function scheduleOf(expression: string, timezone: Timezone = 'UTC'): CronSchedule {
    const schedule: CronSchedule = new CronSchedule(expression, timezone);
    schedules.push(schedule);
    return schedule;
}

afterAll(async () => {
    await Promise.all(schedules.map(async schedule => await schedule.destroy()));
});

const everyTwoSeconds: CronSchedule = scheduleOf('*/2 * * * * *');
const mondayMornings: CronSchedule = scheduleOf('0 0 8 * * 1');
const monthly: CronSchedule = scheduleOf('0 0 6 15 * *');
const yearly: CronSchedule = scheduleOf('0 0 0 1 1 *');
const afterMidnight: CronSchedule = scheduleOf('0 30 0 * * *');
const morningsInKathmandu: CronSchedule = scheduleOf('0 0 9 * * *', 'Asia/Katmandu');
// the clocks of Berlin skip from 02:00 to 03:00 on 29 March 2026, and go through 02:00 to 03:00 twice on 25 October
const nightlyInBerlin: CronSchedule = scheduleOf('0 30 2 * * *', 'Europe/Berlin');
const twiceNightlyInBerlin: CronSchedule = scheduleOf('0 30 2,3 * * *', 'Europe/Berlin');

function findLatest(schedule: CronSchedule, from: string, backInMs: number): string | undefined {
    const fromDate: Date = new Date(from);
    return schedule.findLatestSlot(fromDate, fromDate.getTime() - backInMs)?.toISOString();
}

function findNext(schedule: CronSchedule, after: string, count: number = 1): string[] {
    return schedule.findNextSlots(count, new Date(after)).map(slot => slot.toISOString());
}

describe('the latest slot of a schedule', () => {
    it('is the last one the schedule names before the moment, however often it fires', () => {
        expect(findLatest(everyTwoSeconds, '2036-01-01T00:00:05.500Z', Ms.MINUTE)).toBe('2036-01-01T00:00:04.000Z');
        expect(findLatest(mondayMornings, '2036-01-01T12:00:00.000Z', Ms.WEEK)).toBe('2035-12-31T08:00:00.000Z');
        expect(findLatest(monthly, '2036-03-01T00:00:00.000Z', 60 * Ms.DAY)).toBe('2036-02-15T06:00:00.000Z');
    });

    it('is the moment itself when it is a slot, and none when the slot is where the search ends', () => {
        expect(findLatest(afterMidnight, '2036-01-01T00:30:00.000Z', Ms.DAY)).toBe('2036-01-01T00:30:00.000Z');
        expect(findLatest(afterMidnight, '2036-01-02T00:29:59.000Z', Ms.DAY - Ms.SECOND)).toBeUndefined();
    });

    it('is none when the schedule names no moment in between', () => {
        expect(findLatest(afterMidnight, '2036-01-01T12:00:00.000Z', Ms.HOUR)).toBeUndefined();
    });

    it('reads the schedule on the wall clock of its zone, also one whose offset is not whole hours', () => {
        expect(findLatest(morningsInKathmandu, '2036-01-02T03:00:00.000Z', Ms.WEEK)).toBe('2036-01-01T03:15:00.000Z');
    });

    it('is a time the clocks skip where it would have been, and a time they go through twice the first time', () => {
        // 03:30 of summer time, where 02:30 would have been
        expect(findLatest(nightlyInBerlin, '2026-03-29T10:00:00.000Z', Ms.WEEK)).toBe('2026-03-29T01:30:00.000Z');
        // 02:30 of summer time, before the clocks went back, and not again an hour later
        expect(findLatest(nightlyInBerlin, '2026-10-25T01:45:00.000Z', Ms.WEEK)).toBe('2026-10-25T00:30:00.000Z');
    });

    it('is found a year back as quickly as a day back', () => {
        const startedAt: number = performance.now();
        expect(findLatest(yearly, '2036-12-31T23:59:59.000Z', 366 * Ms.DAY)).toBe('2036-01-01T00:00:00.000Z');
        // a question or two for each of 366 days, where a second at a time took seconds for one of them
        expect(performance.now() - startedAt).toBeLessThan(500);
    });
});

describe('the next slots of a schedule', () => {
    it('are the ones the schedule names after the moment, however often it fires', () => {
        expect(findNext(everyTwoSeconds, '2036-01-01T00:00:04.000Z', 2)).toEqual(['2036-01-01T00:00:06.000Z', '2036-01-01T00:00:08.000Z']);
        expect(findNext(mondayMornings, '2036-01-01T12:00:00.000Z')).toEqual(['2036-01-07T08:00:00.000Z']);
        expect(findNext(monthly, '2036-02-15T06:00:00.000Z')).toEqual(['2036-03-15T06:00:00.000Z']);
        expect(findNext(morningsInKathmandu, '2036-01-01T03:15:00.000Z')).toEqual(['2036-01-02T03:15:00.000Z']);
    });

    it('come once every day the clocks change on, a time they skip where it would have been', () => {
        expect(findNext(nightlyInBerlin, '2026-03-28T12:00:00.000Z', 2)).toEqual(['2026-03-29T01:30:00.000Z', '2026-03-30T00:30:00.000Z']);
        expect(findNext(nightlyInBerlin, '2026-10-24T12:00:00.000Z', 2)).toEqual(['2026-10-25T00:30:00.000Z', '2026-10-26T01:30:00.000Z']);
        // 02:30 skipped is where 03:30 is, which is one slot
        expect(findNext(twiceNightlyInBerlin, '2026-03-29T00:00:00.000Z', 2)).toEqual(['2026-03-29T01:30:00.000Z', '2026-03-30T00:30:00.000Z']);
    });
});

describe('a moment of a schedule', () => {
    it('is a slot where the schedule waits for one, and no other', () => {
        expect(nightlyInBerlin.isSlot(new Date('2026-03-29T01:30:00.000Z'))).toBe(true);
        expect(nightlyInBerlin.isSlot(new Date('2026-10-25T00:30:00.000Z'))).toBe(true);
        expect(nightlyInBerlin.isSlot(new Date('2026-10-25T01:30:00.000Z'))).toBe(false);
        expect(everyTwoSeconds.isSlot(new Date('2036-01-01T00:00:03.000Z'))).toBe(false);
    });
});