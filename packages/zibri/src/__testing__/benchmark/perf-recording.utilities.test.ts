import { ChildProcess, execFileSync, fork, ForkOptions } from 'node:child_process';
import { closeSync, constants, existsSync, openSync, readFileSync } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { resolveTypeScriptForkOptions } from 'zibri-testing';

import { FsUtilities } from '../../utilities/fs.utilities';
import { UUIDUtilities } from '../../utilities/uuid.utilities';
import { testFileFolder } from '../constants';
import { PerfControl } from './perf-control.model';
import { PERF_CONTROL_ENV, PerfFork, PerfRecordingUtilities } from './perf-recording.utilities';

/**
 * Whether perf can be started here.
 * @returns Whether it can.
 */
function isPerfInstalled(): boolean {
    try {
        execFileSync('perf', ['--version'], { stdio: 'ignore' });
        return true;
    }
    catch {
        return false;
    }
}

// a perf_event_paranoid above it refuses to record even a process of one's own, as scripts/profile-benchmarks.mjs
// tells whoever runs it. Ubuntu, GitHub's runners among it, sets 4, which ci.yml lowers before the tests
const HIGHEST_PARANOID_LEVEL: number = 2;

/**
 * Whether the kernel lets perf record a process of one's own.
 * @returns Whether it does.
 */
function isRecordingAllowed(): boolean {
    return Number(readFileSync('/proc/sys/kernel/perf_event_paranoid', 'utf8').trim()) <= HIGHEST_PARANOID_LEVEL;
}

const perfRecords: boolean = process.platform === 'linux' && isPerfInstalled() && isRecordingAllowed();

/**
 * How long each wait of the recording may take: a third of the time of its test.
 */
const PART_OF_THE_TEST_IN_MS: number = 20_000;

/**
 * How many lines of what `perf report` printed a failed report names.
 */
const REPORT_LINES_NAMED: number = 30;

/**
 * Reports a recording by the process each sample is of, failing with how long it ran and the last of what perf said
 * while it ran: on CI it took more than 20 seconds once, where it takes a third of a second elsewhere.
 * @param file - The recording.
 * @returns The report.
 */
function resolveReport(file: string): string {
    const startedAt: number = performance.now();
    try {
        return execFileSync('perf', ['report', '-v', '-i', file, '--stdio', '--sort', 'comm'], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: PART_OF_THE_TEST_IN_MS,
            // eslint-disable-next-line cspell/spellchecker
            // without debuginfod: a perf built with it downloads the debug info of every binary a sample is in, which
            // a report by process name needs none of
            // eslint-disable-next-line cspell/spellchecker
            env: { ...process.env, DEBUGINFOD_URLS: '' }
        });
    }
    catch (error) {
        const said: unknown = typeof error === 'object' && error != undefined && 'stderr' in error ? error.stderr : undefined;
        // eslint-disable-next-line typescript/no-base-to-string
        const lines: string[] = String(said ?? '').trim()
            .split('\n')
            .slice(-REPORT_LINES_NAMED);
        throw new Error(
            `perf report failed after ${Math.round(performance.now() - startedAt)} ms: ${String(error)}\nThe last it said:\n${lines.join('\n')}`,
            { cause: error }
        );
    }
}

/**
 * Waits for a process started under perf, failing with what it waited for once that took too long, and with how it
 * ended when it ended before.
 * @param child - The process.
 * @param what - What is waited for, as the failure names it.
 * @param listen - Listens for it.
 * @param failsOnExit - Whether the process ending first fails the wait.
 * @returns What it resolved with.
 */
async function waitForChild(child: ChildProcess, what: string, listen: (resolve: (value: unknown) => void) => void, failsOnExit: boolean): Promise<unknown> {
    let timer: NodeJS.Timeout | undefined;
    try {
        return await new Promise((resolve, reject) => {
            listen(resolve);
            if (failsOnExit) {
                child.once('exit', code => reject(new Error(`perf ended with ${code} before ${what}`)));
            }
            timer = setTimeout(() => {
                child.kill();
                reject(new Error(`waited ${PART_OF_THE_TEST_IN_MS} ms for ${what}, and it did not happen`));
            }, PART_OF_THE_TEST_IN_MS);
        });
    }
    finally {
        clearTimeout(timer);
    }
}

describe('PerfRecordingUtilities', () => {
    const folder: string = FsUtilities.getPath(testFileFolder, `perf-recording-${UUIDUtilities.generate()}`);

    beforeAll(async () => {
        await mkdir(folder, { recursive: true });
    });

    afterAll(async () => {
        await rm(folder, { recursive: true, force: true });
    });

    it('refuses to set a recording up on a system other than Linux', () => {
        expect(() => PerfRecordingUtilities.createControl(`${folder}/darwin.perf.data`, 'darwin')).toThrow('Linux only');
    });

    // what a suite wraps around what it measures, which every run but one of scripts/profile-benchmarks.mjs runs
    it('runs the work as it is in a process nothing records', async () => {
        expect(process.env[PERF_CONTROL_ENV]).toBeUndefined();

        expect(await PerfRecordingUtilities.recordIfAsked(async () => await Promise.resolve(42))).toBe(42);
    });

    // perf slow to answer under the load of a full run: the read of its answer outlived the timeout, and closing the
    // FIFO waited for that read, so the process never reported and the test ran into its timeout without saying why
    (process.platform === 'linux' ? it : it.skip)('fails a recording perf does not answer, rather than waiting for it', async () => {
        const control: PerfControl = PerfRecordingUtilities.createControl(`${folder}/silent.perf.data`);
        // a perf that holds both FIFOs open and never answers
        const commands: number = openSync(control.commands, constants.O_RDONLY | constants.O_NONBLOCK);
        const answers: number = openSync(control.answers, constants.O_RDWR);
        try {
            await expect(PerfRecordingUtilities.record(control, async () => await Promise.resolve(42), 200))
                .rejects.toThrow('perf did not answer "enable" within 200 ms.');
        }
        finally {
            closeSync(commands);
            closeSync(answers);
        }
    }, 5000);

    it('forks node as it is without a recording', () => {
        expect(PerfRecordingUtilities.resolveFork(undefined, ['--expose-gc'])).toEqual({ execPath: process.execPath, execArgv: ['--expose-gc'] });
    });

    // the way a measured process is started: under perf, which records only while the process says so
    (perfRecords ? it : it.skip)('records a process started under perf while it says so, and keeps its channel to its parent', async () => {
        const control: PerfControl = PerfRecordingUtilities.createControl(`${folder}/fixture.perf.data`);
        const { execArgv, env }: Required<Pick<ForkOptions, 'execArgv' | 'env'>> = resolveTypeScriptForkOptions('The perf fixture');
        const forked: PerfFork = PerfRecordingUtilities.resolveFork(control, execArgv);
        const child: ChildProcess = fork(FsUtilities.getPath(__dirname, 'perf-recording.fixture.ts'), [], {
            ...forked,
            stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
            env: { ...env, [PERF_CONTROL_ENV]: JSON.stringify(control) }
        });
        // each wait within a part of the time of the test, so that one running long names itself
        const message: unknown = await waitForChild(child, 'the fixture reported', resolve => child.once('message', resolve), true);
        const code: unknown = child.exitCode ?? await waitForChild(child, 'perf exited', resolve => child.once('exit', resolve), false);

        expect(message).toEqual({ returned: 42 });
        expect(code).toBe(0);
        expect(existsSync(control.file)).toBe(true);
        expect(resolveReport(control.file)).toMatch(/\d+\.\d+%/);
        // the names of the functions V8 compiled and its log, beside the recording rather than where the process ran
        const beside: string[] = await readdir(folder);
        expect(beside.some(name => /^perf-\d+\.map$/.test(name))).toBe(true);
        expect(beside).toContain('fixture.perf.data.v8.log');
        expect((await readdir(process.cwd())).filter(name => /^isolate-.*-v8\.log$/.test(name))).toEqual([]);
    }, 60_000);
});