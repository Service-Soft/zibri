import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { version } from '../../../package.json';
import { GENERATED_PROJECT_TEST_TIMEOUT_IN_MS } from '../../__testing__/constants';
import { emptyWorkDirectory } from '../../__testing__/empty-work-directory.function';
import { EVERY_FEATURE } from '../../__testing__/generated-file-paths';
import { mockExitGracefully, ProcessExitError } from '../../__testing__/mock-exit-gracefully.function';
import { quietly } from '../../__testing__/quietly.function';
import { CPUtilities, FsUtilities, GitUtilities, InquirerUtilities, ProcessResult } from '../../encapsulation';
import { SCAFFOLD_FEATURES, SCAFFOLD_MANIFEST_FILE, ScaffoldManifest, ScaffoldUtilities } from '../../scaffold';
import { Path } from '../../utilities';
import { NewCommand } from '../new/new.command';
import { UpgradeCommand } from './upgrade.command';

/**
 * How a project gets from one release of the generator to the next.
 *
 * Every case starts from a project `zi new` generated and committed, then makes one of its files
 * look like an older generator wrote it: the file, its id in the manifest and the commit all say
 * so. That is the whole difference an older release makes to a project, and it lets the generator
 * that runs here stand in for the newer one.
 */

const BUILD_STAGE: string = 'FROM node:24-slim AS build';

/**
 * What an earlier release generated of `src/providers.ts` where this one reads a variable through `env`, as
 * `[now, then]`: each read named the variable by a string.
 */
const PROVIDER_READS_BY_NAME: [string, string][] = [
    ['import { env } from \'./env\';', 'import { optionalEnv, requireEnv, requirePortEnv, requireUrlEnv } from \'./env\';'],
    ['env.masterKey', 'requireEnv(\'MASTER_KEY\')'],
    ['env.jwt.accessSecret', 'requireEnv(\'JWT_ACCESS_SECRET\')'],
    ['env.jwt.refreshSecret', 'requireEnv(\'JWT_REFRESH_SECRET\')'],
    ['env.emailDefaultSender', 'optionalEnv(\'EMAIL_DEFAULT_SENDER\')'],
    ['env.smtp.host', 'requireEnv(\'SMTP_HOST\')'],
    ['env.smtp.port', 'requirePortEnv(\'SMTP_PORT\')'],
    ['env.smtp.user', 'optionalEnv(\'SMTP_USER\')'],
    ['env.smtp.password', 'optionalEnv(\'SMTP_PASSWORD\')'],
    ['env.confirmPasswordResetUrl', 'requireUrlEnv(\'CONFIRM_PASSWORD_RESET_URL\')']
];

let workDir: Path;
let appDir: Path;
// every test and the hook before it generates a project and runs git on it
jest.setTimeout(GENERATED_PROJECT_TEST_TIMEOUT_IN_MS);

let execSpy: jest.SpiedFunction<typeof CPUtilities.exec>;
let resultSpy: jest.SpiedFunction<typeof CPUtilities.resolveResult>;

// git still runs: only npx, which would fetch an older release from the registry, is answered here
const resolveResult: typeof CPUtilities.resolveResult = CPUtilities.resolveResult.bind(CPUtilities);
const NPX_UNAVAILABLE: ProcessResult = { status: undefined, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) };

/**
 * Runs git in the generated project, with an identity of its own so no machine's configuration is needed.
 * @param args - The git command and its arguments.
 * @returns What it printed.
 */
function git(...args: string[]): string {
    return execFileSync(
        'git',
        ['-c', 'user.name=zi', '-c', 'user.email=zi@example.com', ...args],
        { cwd: appDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
}

/**
 * Commits everything in the project.
 * @param message - The commit message.
 */
function commitAll(message: string): void {
    git('add', '--all');
    git('commit', '--quiet', '--allow-empty', '--message', message);
}

/**
 * The project's file, as text.
 * @param relativePath - The file, relative to the project.
 * @returns Its content.
 */
async function read(relativePath: string): Promise<string> {
    return FsUtilities.readFile(path.join(appDir, relativePath) as Path);
}

/**
 * Overwrites one of the project's files.
 * @param relativePath - The file, relative to the project.
 * @param content - What it holds afterwards.
 */
async function write(relativePath: string, content: string): Promise<void> {
    await FsUtilities.writeFileBuffer(path.join(appDir, relativePath) as Path, Buffer.from(content));
}

/**
 * The project's manifest.
 * @returns It.
 */
async function manifestOf(): Promise<ScaffoldManifest> {
    const manifest: ScaffoldManifest | undefined = await ScaffoldUtilities.findManifest(appDir);
    assert(manifest, `the project has no ${SCAFFOLD_MANIFEST_FILE}`);
    return manifest;
}

/**
 * Makes a file of the project what an older generator wrote: its content, and its id in the manifest.
 * @param relativePath - The file, relative to the project.
 * @param content - What the older generator wrote, or undefined for a file it did not write at all.
 */
async function writeAsGenerated(relativePath: string, content: string | undefined): Promise<void> {
    const manifest: ScaffoldManifest = await manifestOf();
    const files: Record<string, string> = Object.fromEntries(Object.entries(manifest.files).filter(([file]) => file !== relativePath));
    if (content == undefined) {
        await FsUtilities.rm(path.join(appDir, relativePath) as Path);
    }
    else {
        files[relativePath] = GitUtilities.resolveBlobHash(Buffer.from(content));
        await write(relativePath, content);
    }
    await ScaffoldUtilities.writeManifest(appDir, { ...manifest, files });
}

/**
 * Runs `zi upgrade` in the project.
 * @param args - What follows the command on the command line.
 */
async function upgrade(...args: string[]): Promise<void> {
    await quietly(async () => new UpgradeCommand().start(['u', ...args]));
}

/**
 * Has `npx zibri-cli@<release>` generate what an earlier release did: the files this release
 * generates from the project's answers, with some of them as that release wrote them.
 * @param release - The earlier release.
 * @param files - The files it wrote differently, by their path relative to the project.
 */
async function publishRelease(release: string, files: Record<string, string>): Promise<void> {
    const releaseDir: Path = path.join(workDir, release) as Path;
    await FsUtilities.mkdir(releaseDir, true, false);
    await new NewCommand(false).generateFiles(releaseDir, (await manifestOf()).answers);
    for (const [relativePath, content] of Object.entries(files)) {
        await FsUtilities.writeFileBuffer(path.join(releaseDir, relativePath) as Path, Buffer.from(content));
    }
    resultSpy.mockImplementation((file, args, cwd) => {
        if (file !== 'npx') {
            return resolveResult(file, args, cwd);
        }
        const [, spec, command, destination] = args;
        if (spec !== `zibri-cli@${release}` || command !== 'generate' || destination == undefined) {
            return NPX_UNAVAILABLE;
        }
        // stable since node 22.3, @types/node still marks it experimental; synchronous, as the spied call is
        // eslint-disable-next-line angular/no-experimental
        cpSync(releaseDir, destination, { recursive: true });
        return { status: 0, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) };
    });
}

/**
 * The arguments npx was run with, once per run.
 * @returns Them.
 */
function npxRuns(): string[][] {
    return resultSpy.mock.calls.filter(([file]) => file === 'npx').map(([, args]) => args);
}

describe('UpgradeCommand', () => {

    beforeEach(async () => {
        // the machine's own git configuration stays out of it: a conflict style or a hook set there
        // would change what a merge writes, for this suite and for the command it runs
        process.env['GIT_CONFIG_GLOBAL'] = '/dev/null';
        process.env['GIT_CONFIG_NOSYSTEM'] = '1';
        workDir = await emptyWorkDirectory('upgrade-command');
        CPUtilities['cwd'] = workDir;
        execSpy = jest.spyOn(CPUtilities, 'exec').mockResolvedValue(undefined);
        resultSpy = jest.spyOn(CPUtilities, 'resolveResult')
            .mockImplementation((file, args, cwd) => file === 'npx' ? NPX_UNAVAILABLE : resolveResult(file, args, cwd));
        await quietly(async () => new NewCommand().start(['n', 'api', 'none', 'isLoggedIn', EVERY_FEATURE]));

        appDir = path.join(workDir, 'api') as Path;
        CPUtilities['cwd'] = appDir;
        git('init', '--quiet');
        commitAll('zi new');
        execSpy.mockClear();
    });

    afterEach(async () => {
        CPUtilities['cwd'] = undefined;
        delete process.env['GIT_CONFIG_GLOBAL'];
        delete process.env['GIT_CONFIG_NOSYSTEM'];
        jest.restoreAllMocks();
        await FsUtilities.rm(workDir);
    });

    it('replaces a file the project never changed with what the generator writes now', async () => {
        const current: string = await read('Dockerfile');
        await writeAsGenerated('Dockerfile', current.replace(BUILD_STAGE, 'FROM node:22-slim AS build'));
        commitAll('zi new, an older one');

        await upgrade();

        expect(await read('Dockerfile')).toBe(current);
    });

    // git for windows checks text out with windows line endings unless the project says otherwise,
    // and a file that differs from what was recorded in every line was taken for one the project changed
    it('replaces a file the project never changed on a checkout that writes windows line endings', async () => {
        const current: string = await read('Dockerfile');
        await writeAsGenerated('Dockerfile', current.replace(BUILD_STAGE, 'FROM node:22-slim AS build'));
        commitAll('zi new, an older one');
        git('config', 'core.autocrlf', 'true');
        await FsUtilities.rm(path.join(appDir, 'Dockerfile') as Path);
        git('checkout', '--', 'Dockerfile');

        await upgrade();

        expect(await read('Dockerfile')).toBe(current);
    });

    it('merges what the generator changed into a file the project changed elsewhere', async () => {
        const current: string = await read('Dockerfile');
        await writeAsGenerated('Dockerfile', current.replace(BUILD_STAGE, 'FROM node:22-slim AS build'));
        commitAll('zi new, an older one');
        await write('Dockerfile', (await read('Dockerfile')).replace('EXPOSE 3000', 'EXPOSE 8080'));
        commitAll('listens elsewhere');

        await upgrade();

        expect(await read('Dockerfile')).toBe(current.replace('EXPOSE 3000', 'EXPOSE 8080'));
    });

    it('brings what an earlier release read by the name of each variable to env, in a file the project changed elsewhere too', async () => {
        const providers: string = await read('src/providers.ts');
        const index: string = await read('src/index.ts');
        await writeAsGenerated('src/providers.ts', PROVIDER_READS_BY_NAME.reduce((content, [now, then]) => content.replaceAll(now, then), providers));
        await writeAsGenerated('src/index.ts', index
            .replace('import { env } from \'./env\';', 'import { requirePortEnv } from \'./env\';')
            .replace('env.port', 'requirePortEnv(\'PORT\')'));
        commitAll('zi new, an older one');
        await write('src/providers.ts', (await read('src/providers.ts')).replace('Ms.DAY * 365', 'Ms.DAY * 30'));
        commitAll('a shorter audit trail');

        await upgrade();

        expect(await read('src/index.ts')).toBe(index);
        expect(await read('src/providers.ts')).toBe(providers.replace('Ms.DAY * 365', 'Ms.DAY * 30'));
    });

    it('marks both versions where the project and the generator changed the same lines', async () => {
        const current: string = await read('Dockerfile');
        await writeAsGenerated('Dockerfile', current.replace(BUILD_STAGE, 'FROM node:22-slim AS build'));
        commitAll('zi new, an older one');
        await write('Dockerfile', (await read('Dockerfile')).replace('FROM node:22-slim AS build', 'FROM node:20-slim AS build'));
        commitAll('an older node');

        await upgrade();

        // the way a git merge leaves a conflict, so resolving it is the same work as resolving one
        const merged: string = await read('Dockerfile');
        expect(merged).toMatch(/^<{7} .+\nFROM node:20-slim AS build\n={7}\nFROM node:24-slim AS build\n>{7} .+$/m);
    });

    it('writes the new version beside a changed file when the original is nowhere to be found', async () => {
        const current: string = await read('Dockerfile');
        // never committed, so the version the manifest names exists in no history to merge against
        await writeAsGenerated('Dockerfile', current.replace(BUILD_STAGE, 'FROM node:22-slim AS build'));
        const changed: string = (await read('Dockerfile')).replace('EXPOSE 3000', 'EXPOSE 8080');
        await write('Dockerfile', changed);

        await upgrade();

        expect(await read('Dockerfile')).toBe(changed);
        expect(await read(`Dockerfile${ScaffoldUtilities.BESIDE_SUFFIX}`)).toBe(current);
    });

    it('merges a file it merged once again, with what the release that merged it generates as the base', async () => {
        const current: string = await read('Dockerfile');
        const previous: string = current.replace(BUILD_STAGE, 'FROM node:22-slim AS build');
        await publishRelease('3.0.0-alpha.2', { Dockerfile: previous });
        // what an upgrade to alpha.2 left: the merge is committed, what alpha.2 generated is in no commit
        await writeAsGenerated('Dockerfile', previous);
        await write('Dockerfile', previous.replace('EXPOSE 3000', 'EXPOSE 8080'));
        await ScaffoldUtilities.writeManifest(appDir, { ...await manifestOf(), version: '3.0.0-alpha.2' });
        commitAll('zi upgrade to 3.0.0-alpha.2, merged');

        await upgrade();

        expect(await read('Dockerfile')).toBe(current.replace('EXPOSE 3000', 'EXPOSE 8080'));
        expect(await FsUtilities.exists(path.join(appDir, `Dockerfile${ScaffoldUtilities.BESIDE_SUFFIX}`) as Path)).toBe(false);
        expect(npxRuns()).toEqual([['--yes', 'zibri-cli@3.0.0-alpha.2', 'generate', expect.any(String), 'api', 'none', 'isLoggedIn', EVERY_FEATURE]]);
    });

    it('merges a file it merged once at this release again, generating what the manifest records', async () => {
        const current: string = await read('src/application-options.base.ts');
        const changed: string = current.replace('env.baseUrl', 'env.publicUrl');
        await write('src/application-options.base.ts', changed);
        commitAll('another variable');
        await upgrade('none', 'public');
        commitAll('zi upgrade none public');

        await upgrade('none', 'isLoggedIn');

        expect(await read('src/application-options.base.ts')).toBe(changed);
        expect(npxRuns()).toEqual([]);
    });

    it('writes the new version beside a changed file when the release that generated it cannot be run', async () => {
        const current: string = await read('Dockerfile');
        const previous: string = current.replace(BUILD_STAGE, 'FROM node:22-slim AS build');
        await writeAsGenerated('Dockerfile', previous);
        const merged: string = previous.replace('EXPOSE 3000', 'EXPOSE 8080');
        await write('Dockerfile', merged);
        await ScaffoldUtilities.writeManifest(appDir, { ...await manifestOf(), version: '3.0.0-alpha.2' });
        commitAll('zi upgrade to 3.0.0-alpha.2, merged');

        await upgrade();

        expect(await read('Dockerfile')).toBe(merged);
        expect(await read(`Dockerfile${ScaffoldUtilities.BESIDE_SUFFIX}`)).toBe(current);
    });

    it('keeps a file the project deleted deleted', async () => {
        await FsUtilities.rm(path.join(appDir, 'src', 'cron', 'index.ts') as Path);
        commitAll('no cron jobs');

        await upgrade();

        expect(await FsUtilities.exists(path.join(appDir, 'src', 'cron', 'index.ts') as Path)).toBe(false);
    });

    it('adds a file the generator writes now and did not then', async () => {
        const current: string = await read('src/tsx.d.ts');
        await writeAsGenerated('src/tsx.d.ts', undefined);
        commitAll('zi new, an older one');

        await upgrade();

        expect(await read('src/tsx.d.ts')).toBe(current);
    });

    // package.json is the project's own once written, so only a script still as an earlier release wrote it is replaced
    it('runs the tests through the script that finds jest inside an npm workspace, unless the project changed the script', async () => {
        const current: string = await read('package.json');
        const asGenerated: string = '"test": "node --experimental-vm-modules node_modules/jest/bin/jest.js"';
        await write('package.json', current.replace('"test": "node scripts/test.mjs"', asGenerated));
        await writeAsGenerated('scripts/test.mjs', undefined);
        commitAll('zi new, an older one');

        await upgrade();

        expect(await read('package.json')).toBe(current);
        expect(await FsUtilities.exists(path.join(appDir, 'scripts', 'test.mjs') as Path)).toBe(true);

        const changed: string = current.replace('"test": "node scripts/test.mjs"', '"test": "jest --runInBand"');
        await write('package.json', changed);
        commitAll('a test script of its own');

        await upgrade();

        expect(await read('package.json')).toBe(changed);
    });

    it('removes a file the generator no longer writes, unless the project changed it', async () => {
        await writeAsGenerated('src/obsolete.ts', 'export const obsolete: boolean = true;\n');
        await writeAsGenerated('src/also-obsolete.ts', 'export const obsolete: boolean = true;\n');
        commitAll('zi new, an older one');
        await write('src/also-obsolete.ts', 'export const obsolete: boolean = false;\n');
        commitAll('still in use');

        await upgrade();

        expect(await FsUtilities.exists(path.join(appDir, 'src', 'obsolete.ts') as Path)).toBe(false);
        expect(await read('src/also-obsolete.ts')).toBe('export const obsolete: boolean = false;\n');
    });

    it('records what it generated as the base of the next upgrade, which then has nothing to do', async () => {
        const current: string = await read('Dockerfile');
        await writeAsGenerated('Dockerfile', current.replace(BUILD_STAGE, 'FROM node:22-slim AS build'));
        await ScaffoldUtilities.writeManifest(appDir, { ...await manifestOf(), version: '3.0.0-older' });
        commitAll('zi new, an older one');

        await upgrade();
        const manifest: ScaffoldManifest = await manifestOf();
        commitAll('zi upgrade');
        await upgrade();

        expect(manifest.version).toBe(version);
        expect(manifest.files['Dockerfile']).toBe(GitUtilities.resolveBlobHash(Buffer.from(current)));
        expect(git('status', '--porcelain')).toBe('');
    });

    it('installs the framework at its own version, and what the generator now installs that the project lacks', async () => {
        const packageJson: { name: string, dependencies: Record<string, string>, devDependencies: Record<string, string> } = {
            name: 'api',
            dependencies: { zibri: '3.0.0', 'chart.js': '^4.5.1', 'ts-node': '^10.9.2' },
            devDependencies: { 'zibri-testing': '3.0.0', webpack: '^5.105.3', jest: '^30.4.2' }
        };
        await write('package.json', `${JSON.stringify(packageJson, undefined, 4)}\n`);
        commitAll('installed');

        await upgrade();

        const [dependencies, devDependencies]: string[] = execSpy.mock.calls.map(([command]) => command);
        // quoted, so a project in a folder whose path holds a space is found. Compared as text, because
        // the backslashes of a windows path are escapes in a pattern
        expect(dependencies).toContain(`cd "${appDir}" && npm i zibri@${version} `);
        expect(devDependencies).toContain(`cd "${appDir}" && npm i -D zibri-testing@${version} `);
        // the compiler of the templates, which a 3.0 project had inside zibri-tsx
        expect(devDependencies).toContain(` zibri-tsx-compiler@${version} `);
        // what the project has stays at the version it has, and what it lacks is what a new project gets
        expect(dependencies).toContain(' pg-query-stream@^4.10.3');
        expect(dependencies).not.toContain('chart.js');
        expect(dependencies).not.toContain('ts-node');
        expect(devDependencies).toContain(' ts-jest@^29.4.11');
        expect(devDependencies).not.toContain(' webpack@');
        expect(devDependencies).not.toContain(' jest@');
    });

    // the stylesheet, the PostCSS configuration and the templates are moved by Tailwind's own tool, while the project
    // is still all on Tailwind 3: it reads the configuration of 3 that the merge removes, and writes what this
    // release generates, so the merge after it finds both sides alike
    it('moves a project on Tailwind 3 to Tailwind 4 with Tailwind\'s own tool, before anything else', async () => {
        await write('package.json', `${JSON.stringify({ name: 'api', devDependencies: { tailwindcss: '^3.4.19' } }, undefined, 4)}\n`);
        commitAll('on tailwind 3');

        await upgrade();

        const [first, ...rest]: string[] = execSpy.mock.calls.map(([command]) => command);
        expect(first).toBe(`cd "${appDir}" && npx --yes @tailwindcss/upgrade@4 --force`);
        expect(rest.some(command => command.includes('@tailwindcss/upgrade'))).toBe(false);
    });

    it.each([
        ['on Tailwind 4', { devDependencies: { tailwindcss: '^4.3.5' } }],
        ['without Tailwind', { devDependencies: {} }]
    ])('leaves Tailwind to a project %s', async (_how, dependencies) => {
        await write('package.json', `${JSON.stringify({ name: 'api', ...dependencies }, undefined, 4)}\n`);
        commitAll('installed');

        await upgrade();

        expect(execSpy.mock.calls.some(([command]) => command.includes('@tailwindcss/upgrade'))).toBe(false);
    });

    it('takes a manifest that records no features as one of a project with every feature', async () => {
        // what every cli before the features wrote, and every project it generated had all of them
        const { features, ...answers } = (await manifestOf()).answers;
        await FsUtilities.writeFileBuffer(
            path.join(appDir, SCAFFOLD_MANIFEST_FILE) as Path,
            Buffer.from(JSON.stringify({ ...await manifestOf(), answers }))
        );
        commitAll('zi new, before the features');

        await upgrade();

        expect((await manifestOf()).answers.features).toEqual(features);
        expect(git('status', '--porcelain')).toBe(` M ${SCAFFOLD_MANIFEST_FILE}\n`);
    });

    it('refuses a project a newer generator wrote, before changing anything', async () => {
        await ScaffoldUtilities.writeManifest(appDir, { ...await manifestOf(), version: '99.0.0' });
        commitAll('zi new, from the future');
        mockExitGracefully();

        await expect(upgrade()).rejects.toThrow(ProcessExitError);
        expect(execSpy).not.toHaveBeenCalled();
        expect(git('status', '--porcelain')).toBe('');
    });

    it('takes on a project without a manifest, asking what "zi new" would have, and merges nothing it cannot', async () => {
        const current: string = await read('Dockerfile');
        await FsUtilities.rm(path.join(appDir, SCAFFOLD_MANIFEST_FILE) as Path);
        await write('Dockerfile', current.replace('EXPOSE 3000', 'EXPOSE 8080'));
        commitAll('a project from before "zi upgrade"');
        const promptSpy: jest.SpiedFunction<typeof InquirerUtilities.prompt> = jest.spyOn(InquirerUtilities, 'prompt')
            .mockResolvedValueOnce({ ci: 'none' })
            .mockResolvedValueOnce({ defaultAuth: 'isLoggedIn' })
            .mockResolvedValueOnce({ features: SCAFFOLD_FEATURES });

        await upgrade();

        // the name is the package's, and the rest is what only the developer knows
        expect(promptSpy.mock.calls.map(([questions]) => Object.keys(questions))).toStrictEqual([['ci'], ['defaultAuth'], ['features']]);
        const manifest: ScaffoldManifest = await manifestOf();
        expect(manifest.answers).toEqual({ name: 'api', ci: 'none', defaultAuth: 'isLoggedIn', features: SCAFFOLD_FEATURES });
        // no record of what was generated, so a file that differs is the project's until somebody looks
        expect(await read('Dockerfile')).toBe(current.replace('EXPOSE 3000', 'EXPOSE 8080'));
        expect(await read(`Dockerfile${ScaffoldUtilities.BESIDE_SUFFIX}`)).toBe(current);
        expect(await FsUtilities.exists(path.join(appDir, `webpack.config.js${ScaffoldUtilities.BESIDE_SUFFIX}`) as Path)).toBe(false);
    });
});