import { readdir, readFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { afterAll, describe, expect, it } from '@jest/globals';
import { StartedTestCluster, startTestCluster } from 'zibri-testing';

import { testFileFolder, TestTimeouts } from '../__testing__/constants';
import { FsPath, FsUtilities } from '../utilities/fs.utilities';
import { UUIDUtilities } from '../utilities/uuid.utilities';

/**
 * What V8 writes for a process with NODE_V8_COVERAGE set, of what a test reads.
 */
type V8CoverageFile = {
    result: { url: string }[],
    'source-map-cache'?: Record<string, unknown>
};

const COVERAGE_ENV: string = 'ZIBRI_CLUSTER_INSTANCE_COVERAGE';

const coverageFolder: FsPath = FsUtilities.getPath(testFileFolder, `cluster-instance-coverage-${UUIDUtilities.generate()}`);

afterAll(async () => {
    await rm(coverageFolder, { recursive: true, force: true });
});

describe('a test cluster asked for the coverage of its instances', () => {
    it('has each instance write it as it exits, with the source maps that lead back to the TypeScript', async () => {
        const before: string | undefined = process.env[COVERAGE_ENV];
        process.env[COVERAGE_ENV] = coverageFolder;
        let cluster: StartedTestCluster | undefined;
        try {
            cluster = await startTestCluster({
                instanceOptions: FsUtilities.getPath(__dirname, 'test-cluster.instance-options.ts'),
                instances: 1
            });
        }
        finally {
            // the variable for this cluster only, whatever a run of every suite set it to
            if (before == undefined) {
                // eslint-disable-next-line typescript/no-dynamic-delete
                delete process.env[COVERAGE_ENV];
            }
            else {
                process.env[COVERAGE_ENV] = before;
            }
            await cluster?.shutdown();
        }

        // eslint-disable-next-line typescript/no-unsafe-assignment
        const files: V8CoverageFile[] = await Promise.all((await readdir(coverageFolder))
            .filter(name => name.endsWith('.json'))
            // eslint-disable-next-line typescript/no-unsafe-return
            .map(async name => JSON.parse(await readFile(FsUtilities.getPath(coverageFolder, name), 'utf8'))));
        const application: string = pathToFileURL(FsUtilities.getPath(__dirname, 'application.ts')).href;
        const covering: V8CoverageFile[] = files.filter(file => file.result.some(script => script.url === application));
        expect(covering).not.toHaveLength(0);
        expect(covering.every(file => file['source-map-cache']?.[application] != undefined)).toBe(true);
    }, TestTimeouts.resolveCluster(1, 'postgres').start + TestTimeouts.resolveCluster(1, 'postgres').shutdown);
});