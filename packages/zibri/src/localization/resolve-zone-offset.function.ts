import { getZonedDate } from './get-zoned-date.function';
import { Timezone } from './models/timezone.model';
import { ZonedDate } from './models/zoned-date.model';

/**
 * Resolves how far the wall clock of a time zone is ahead of UTC at an instant.
 * @param instant - The instant, in milliseconds.
 * @param timezone - The time zone.
 * @returns The offset, in milliseconds.
 */
export function resolveZoneOffset(instant: number, timezone: Timezone): number {
    const zoned: ZonedDate = getZonedDate(new Date(instant), timezone);
    const wholeSeconds: number = Math.floor(instant / 1000) * 1000;
    return Date.UTC(zoned.year, zoned.month, zoned.day, zoned.hours, zoned.minutes, zoned.seconds) - wholeSeconds;
}