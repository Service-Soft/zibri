import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { runApplicationClockAhead } from '../__testing__/run-application-clock-ahead.function';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { waitUntil } from '../__testing__/wait-until.function';
import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { inject } from '../di/inject.function';
import { defineProvider } from '../di/models/di-provider.model';
import { LoggerInterface } from '../logging/logger.interface';
import { Ms } from '../utilities/ms';
import { CronExpression } from './cron-expression.utilities';
import { CronJobEntity } from './cron-job-entity.model';
import { CronJob, InitialCronConfig } from './cron-job.model';
import { CronService } from './cron.service';

// a clock that steps, as on a machine waking up, a virtual machine resumed or an NTP correction, while the timers
// keep real time

/**
 * How far the clock steps ahead: a week, which holds more than 300000 slots of a job every two seconds.
 */
const STEP_AHEAD_IN_MS: number = 7 * Ms.DAY;

/**
 * How long the event loop may stand still while a job reacts to the step: what a few slots take, not a week of them.
 */
const MAX_BLOCKED_IN_MS: number = 500;

/**
 * A job every two seconds, as frequent as the most frequent ones every application registers, recording the slots it
 * ran.
 */
class EveryTwoSecondsCronJob extends CronJob {
    readonly initialConfig: InitialCronConfig = {
        name: 'every-two-seconds',
        cron: CronExpression.fromString('*/2 * * * * *'),
        timezone: 'UTC',
        maxRandomDelayInMs: 0,
        syncToDataSource: false
    };

    /**
     * The slots it ran, by when they were on the schedule.
     */
    readonly slots: string[] = [];

    override async runOnTick(scheduledAt?: Date): Promise<void> {
        if (scheduledAt != undefined) {
            this.slots.push(scheduledAt.toISOString());
        }
        await super.runOnTick(scheduledAt);
    }

    override onTick(): void {
        // nothing to do: the slots are what the cases look at
    }
}

/**
 * A job once a day that makes up for a week of missed runs, as the recurring tasks of the projects plugin do.
 */
class DailyCatchingUpCronJob extends CronJob {
    readonly initialConfig: InitialCronConfig = {
        name: 'daily-catching-up',
        cron: CronExpression.fromString('0 30 0 * * *'),
        timezone: 'UTC',
        catchUpWithinInMs: Ms.WEEK,
        syncToDataSource: false
    };

    override onTick(): void {
        // never reached: the cases only ask for its slots
    }
}

const dataSourceClass: ReturnType<typeof createInMemoryDataSource> = createInMemoryDataSource({
    entities: [...defaultTestServerEntities, CronJobEntity],
    repositories: defaultTestServerRepositories
});

/**
 * The longest the event loop stood still while some work ran, measured by a timer that should fire every few
 * milliseconds.
 * @param work - The work.
 * @returns How long, at most, the timer fired late.
 */
async function resolveLongestBlockInMs(work: () => Promise<void>): Promise<number> {
    let longest: number = 0;
    let last: number = performance.now();
    const interval: NodeJS.Timeout = setInterval(() => {
        const now: number = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
    }, 10);
    try {
        await work();
    }
    finally {
        clearInterval(interval);
    }
    return longest;
}

describe('A cron job whose clock steps while the process runs', () => {
    let server: StartedTestServer;
    let job: EveryTwoSecondsCronJob;

    beforeAll(async () => {
        server = await startTestServer({
            dataSources: [dataSourceClass],
            cronJobs: [EveryTwoSecondsCronJob, DailyCatchingUpCronJob],
            providers: [
                ...defaultTestServerProviders.filter(p => p.token !== ZIBRI_DI_TOKENS.CRON_SERVICE),
                defineProvider({ token: ZIBRI_DI_TOKENS.CRON_SERVICE, useClass: CronService })
            ]
        });
        await server.start();
        job = inject(EveryTwoSecondsCronJob);
    }, TestTimeouts.inMemory.start);

    afterEach(() => {
        jest.useRealTimers();
    });

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    it('takes one decision when the clock steps ahead, rather than one per slot it stepped over, and runs on', async () => {
        const warn: jest.SpiedFunction<LoggerInterface['warn']> = jest.spyOn(inject<LoggerInterface>(ZIBRI_DI_TOKENS.LOGGER), 'warn');
        await waitUntil(() => job.slots.length > 0);
        const ranBefore: number = job.slots.length;

        const longestBlockInMs: number = await resolveLongestBlockInMs(async () => {
            runApplicationClockAhead(STEP_AHEAD_IN_MS);
            // the slot it waited for, which it reaches a week late, and the next ones after the step
            await waitUntil(() => job.slots.length >= ranBefore + 2, 10 * Ms.SECOND);
        });

        expect(longestBlockInMs).toBeLessThan(MAX_BLOCKED_IN_MS);
        const missed: string[] = warn.mock.calls.map(call => String(call[0])).filter(message => message.includes('every-two-seconds'));
        expect(missed).toHaveLength(1);
        const ranAfter: string[] = job.slots.slice(ranBefore);
        expect(ranAfter.every(slot => new Date(slot).getTime() > Date.now() - Ms.MINUTE)).toBe(true);
        warn.mockRestore();
    }, 30 * Ms.SECOND);

    // what a job reaching its slot after the clock stepped ahead, and a start after a run was missed, search back
    // through: searched a second at a time, a week of them blocked an archive test for 5 seconds on CI
    it('finds the latest slot of a job that catches up on a week without blocking the event loop', async () => {
        const daily: DailyCatchingUpCronJob = inject(DailyCatchingUpCronJob);
        const nextSlot: Date = new Date(Date.UTC(2036, 0, 2, 0, 30));
        // a second before the slot of a day, so that the latest one is a whole day back
        const from: Date = new Date(nextSlot.getTime() - Ms.SECOND);
        let found: Date | undefined;

        const longestBlockInMs: number = await resolveLongestBlockInMs(async () => {
            // after a beat of the timer, so that the search is measured as the block it is
            await new Promise(resolve => setTimeout(resolve, 20));
            found = daily.findLatestSlot(from, from.getTime() - Ms.WEEK);
            await new Promise(resolve => setTimeout(resolve, 20));
        });

        expect(found?.toISOString()).toBe(new Date(nextSlot.getTime() - Ms.DAY).toISOString());
        expect(longestBlockInMs).toBeLessThan(MAX_BLOCKED_IN_MS);
    });

    it('runs no slot twice when the clock steps back', async () => {
        await waitUntil(() => job.slots.length > 0);
        const ranBefore: number = job.slots.length;

        runApplicationClockAhead(-Ms.MINUTE);
        // the slots of the minute it stepped back over came up once already
        await new Promise(resolve => setTimeout(resolve, 5 * Ms.SECOND));

        expect(new Set(job.slots).size).toBe(job.slots.length);
        expect(job.slots.length).toBe(ranBefore);
    }, 30 * Ms.SECOND);
});