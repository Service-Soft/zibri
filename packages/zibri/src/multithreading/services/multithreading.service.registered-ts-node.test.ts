import { ChildProcess, fork, ForkOptions } from 'node:child_process';

import { expect, it } from '@jest/globals';
import { resolveTypeScriptForkOptions } from 'zibri-testing';

import { FsUtilities } from '../../utilities/fs.utilities';

// a process that loads TypeScript through ts-node of its own, as a cluster instance does, compiles the TypeScript worker
// files of its thread jobs with that one. A second registration of ts-node on top of it compiled every file the thread
// loaded twice, the second time without the cache of the first, which took seconds for the first job of each thread
it('runs a TypeScript worker file through the ts-node the process registered, rather than one of its own on top', async () => {
    const { execArgv, env }: Required<Pick<ForkOptions, 'execArgv' | 'env'>> = resolveTypeScriptForkOptions('A test of thread jobs');
    // in __testing__ as every fixture is, which the published package leaves out: beside this test it shipped as a
    // source the build compiles nothing of
    const child: ChildProcess = fork(FsUtilities.getPath(__dirname, '..', '..', '__testing__', 'multithreading.service.forked.fixture.ts'), [], {
        execArgv,
        env,
        stdio: ['ignore', 'ignore', 'inherit', 'ipc']
    });
    const answered: unknown = await new Promise((resolve, reject) => {
        child.once('message', resolve);
        child.once('exit', code => reject(new Error(`the forked process ended with ${code} before it answered`)));
    });
    await new Promise(resolve => child.exitCode == undefined ? child.once('exit', resolve) : resolve(undefined));

    expect(answered).toEqual({ status: 'COMPLETED', result: 'the one the process registered' });
}, 60_000);