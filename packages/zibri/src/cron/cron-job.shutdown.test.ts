import { describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { inject } from '../di/inject.function';
import { defineProvider } from '../di/models/di-provider.model';
import { Ms } from '../utilities/ms';
import { CronExpression } from './cron-expression.utilities';
import { CronJobEntity } from './cron-job-entity.model';
import { CronJob, InitialCronConfig } from './cron-job.model';
import { CronService } from './cron.service';

// a run still going when the app shut down finished after the container was released: what it did
// afterwards injected into an empty container, and the error it logged for that threw again,
// out of the process (the esm application test on CI, through the 5 second metrics job)

/**
 * How long a run of the job takes: longer than a shutdown that does not wait for it.
 */
const RUN_IN_MS: number = 3 * Ms.SECOND;

/**
 * A job every second whose run takes {@link RUN_IN_MS}, and that reads the container once it is done.
 */
class SlowCronJob extends CronJob {
    readonly initialConfig: InitialCronConfig = {
        name: 'slow',
        cron: CronExpression.fromString('* * * * * *'),
        timezone: 'UTC',
        maxRandomDelayInMs: 0,
        // as the metrics job: a run of one instance waited for the lease it holds, this one for nothing
        runsOn: 'everyInstance',
        syncToDataSource: false
    };

    started: boolean = false;

    finished: boolean = false;

    override async onTick(): Promise<void> {
        this.started = true;
        await new Promise(resolve => setTimeout(resolve, RUN_IN_MS));
        inject(ZIBRI_DI_TOKENS.METRICS_SERVICE);
        this.finished = true;
    }
}

const dataSourceClass: ReturnType<typeof createInMemoryDataSource> = createInMemoryDataSource({
    entities: [...defaultTestServerEntities, CronJobEntity],
    repositories: defaultTestServerRepositories
});

describe('Shutting down while a cron job runs', () => {
    it('waits for the run to finish', async () => {
        const server: StartedTestServer = await startTestServer({
            dataSources: [dataSourceClass],
            cronJobs: [SlowCronJob],
            providers: [
                ...defaultTestServerProviders.filter(p => p.token !== ZIBRI_DI_TOKENS.CRON_SERVICE),
                defineProvider({ token: ZIBRI_DI_TOKENS.CRON_SERVICE, useClass: CronService })
            ]
        });
        await server.start();
        const job: SlowCronJob = inject(SlowCronJob);
        while (!job.started) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }

        await server.shutdown();

        expect(job.finished).toBe(true);
    }, TestTimeouts.inMemory.start + Ms.SECOND + RUN_IN_MS + TestTimeouts.inMemory.shutdown);
});