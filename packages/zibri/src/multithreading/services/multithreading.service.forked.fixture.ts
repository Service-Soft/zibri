// Fixture: a process forked to run TypeScript, as a cluster instance is, that runs one thread job and sends what the
// job answered to its parent.
import { createInMemoryDataSource, defaultClusterProviders, defaultClusterTestEntities, StartedTestServer, startTestServer } from 'zibri-testing';

import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { inject } from '../../di/inject.function';
import { FsUtilities } from '../../utilities/fs.utilities';
import { BaseThreadJobWorkerData } from '../models/base-thread-job-worker-data.model';
import { ThreadJobEntity } from '../models/thread-job-entity.model';

// eslint-disable-next-line jsdoc/require-jsdoc
async function runOneThreadJob(): Promise<void> {
    const server: StartedTestServer = await startTestServer({
        providers: defaultClusterProviders,
        dataSources: [createInMemoryDataSource({ entities: defaultClusterTestEntities, allowOrphan: true })]
    });
    await server.start();
    try {
        const id: string = await inject(ZIBRI_DI_TOKENS.MULTITHREADING_SERVICE).queueThreadJob({
            workerData: { filePath: FsUtilities.getPath(__dirname, 'multithreading.service.registered-ts-node.test.worker.ts') }
        });
        const job: ThreadJobEntity<BaseThreadJobWorkerData, string> = await inject(
            ZIBRI_DI_TOKENS.MULTITHREADING_SERVICE
        ).waitForThreadJob<string>(id);
        process.send?.({ status: job.status, result: job.result });
    }
    finally {
        await server.shutdown();
    }
}

void runOneThreadJob();