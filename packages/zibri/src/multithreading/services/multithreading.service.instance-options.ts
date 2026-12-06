import { CLUSTER_INSTANCE_ID_ENV, defaultClusterProviders, StartTestServerOptions } from 'zibri-testing';

import { Repository } from '../../data-source/repository/repository';
import { InjectRepository } from '../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { inject } from '../../di/inject.function';
import { Controller } from '../../routing/decorators/controller.decorator';
import { Get } from '../../routing/decorators/get.decorator';
import { Param } from '../../routing/decorators/param.decorator';
import { Post } from '../../routing/decorators/post.decorator';
import { FsUtilities, type FsPath } from '../../utilities/fs.utilities';
import { BaseThreadJobWorkerData } from '../models/base-thread-job-worker-data.model';
import { ThreadJobEntity } from '../models/thread-job-entity.model';
import { type MultithreadingServiceInterface } from './multithreading-service.interface';

/**
 * What every instance of the thread job cluster boots with.
 *
 * Every replica runs identical code and has the same one worker, which is what makes the queue's
 * behavior visible: a replica that is busy cannot run what it queues, so whether the work happens at
 * all is a question about the other replica.
 *
 * Like every instance options module this is imported by the parent as well, so nothing at the top
 * level may assume it is running inside an instance.
 */

/**
 * The worker file every job in this cluster runs.
 *
 * It reports the id of the instance it ran on, taken from that process's environment - so the
 * result of a job names the replica that did the work rather than the one that asked for it.
 */
const workerFilePath: FsPath = FsUtilities.getPath(__dirname, 'multithreading.service.instance-id.test.worker.ts');

/**
 * The worker file that reports which file the shared packages resolve to inside a worker thread.
 */
const modulePathWorkerFilePath: FsPath = FsUtilities.getPath(__dirname, 'multithreading.service.module-path.test.worker.ts');

/**
 * The data the fixture is given.
 */
type ThreadJobClusterWorkerData = BaseThreadJobWorkerData & {
    /**
     * How long the job stays busy for, in milliseconds.
     */
    durationInMs: number
};

/**
 * Queues jobs and reports what became of them.
 */
@Controller('/cluster-jobs')
class ClusterThreadJobController {
    constructor(
        @InjectRepository(ThreadJobEntity)
        private readonly threadJobRepository: Repository<ThreadJobEntity<ThreadJobClusterWorkerData, string>>
    ) {}

    /**
     * Queues a job that stays busy for the given time.
     * @param durationInMs - How long the job should take.
     * @returns The id of the queued job.
     */
    @Post('/queue/:durationInMs')
    async queue(
        @Param.path('durationInMs', { type: 'number' })
        durationInMs: number
    ): Promise<string> {
        const multithreadingService: MultithreadingServiceInterface = inject(ZIBRI_DI_TOKENS.MULTITHREADING_SERVICE);
        return await multithreadingService.queueThreadJob<ThreadJobClusterWorkerData>({
            workerData: { filePath: workerFilePath, durationInMs }
        });
    }

    /**
     * Queues a job that reports which file `zibri-testing` resolves to in its worker thread.
     * @returns The id of the queued job.
     */
    @Post('/queue-module-path')
    async queueModulePath(): Promise<string> {
        const multithreadingService: MultithreadingServiceInterface = inject(ZIBRI_DI_TOKENS.MULTITHREADING_SERVICE);
        return await multithreadingService.queueThreadJob({ workerData: { filePath: modulePathWorkerFilePath } });
    }

    /**
     * Answers with the file `zibri-testing` resolves to in this instance's main thread.
     * @returns The resolved path.
     */
    @Get('/module-path')
    readModulePath(): string {
        return require.resolve('zibri-testing');
    }

    /**
     * Waits for a job to end, wherever it runs.
     * @param id - The job to wait for.
     * @returns Its status, the id of the instance that ran it, and how many milliseconds after it
     * stopped this instance heard of it, as `status:result:lag`.
     */
    @Get('/wait/:id')
    async wait(
        @Param.path('id')
        id: string
    ): Promise<string> {
        const multithreadingService: MultithreadingServiceInterface = inject(ZIBRI_DI_TOKENS.MULTITHREADING_SERVICE);
        const job: ThreadJobEntity<ThreadJobClusterWorkerData, string> = await multithreadingService
            .waitForThreadJob<string, ThreadJobClusterWorkerData>(id);
        return `${job.status}:${job.result ?? ''}:${Date.now() - (job.stoppedAtMs ?? Date.now())}`;
    }

    /**
     * Reads what a job's row currently says.
     * @param id - The job to read.
     * @returns Its status and, once it has one, the id of the instance that ran it - or why it failed.
     */
    @Get('/:id')
    async read(
        @Param.path('id')
        id: string
    ): Promise<string> {
        const job: ThreadJobEntity<ThreadJobClusterWorkerData, string> = await this.threadJobRepository.findById(id);
        if (job.stoppedAtMs == undefined) {
            // where a job that never ends got to, so the timeout message says which replica holds it and since when
            const startedAgo: string = job.startedAtMs == undefined ? 'not started' : `started ${Date.now() - job.startedAtMs} ms ago`;
            // the row holds zibri's instance id, which the test cannot map to a replica - so a claim of
            // this instance's own is named by the id the cluster gave it
            const claimedBy: string | null | undefined = job.instanceId === inject(ZIBRI_DI_TOKENS.INSTANCE_ID)
                ? process.env[CLUSTER_INSTANCE_ID_ENV]
                : job.instanceId;
            // eslint-disable-next-line stylistic/max-len
            return `${job.status}:claimed by ${claimedBy ?? 'nobody'} on thread ${job.threadId ?? 'none'}, ${startedAgo}, queued ${Date.now() - job.queuedAtMs} ms ago`;
        }
        // the error as well, so a job that failed says why in the timeout message rather than only
        // that it did - the instance logs nothing for a job that fails inside its worker
        return `${job.status}:${job.result ?? job.error?.paragraphs.join(' ') ?? ''}`;
    }
}

const options: StartTestServerOptions = {
    controllers: [ClusterThreadJobController],
    providers: defaultClusterProviders
};

export default options;