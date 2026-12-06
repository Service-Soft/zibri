import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from '@jest/globals';

import { testFileFolder } from '../__testing__/constants';
import { DOCS_DIR } from '../__testing__/docs-pages.utilities';
import { JsonUtilities } from '../utilities/json.utilities';

/**
 * What CI runs, checked against what the packages promise.
 *
 * A workflow file is the one part of the repository that nothing else can contradict: it is not
 * imported, not compiled and not linted, so a version it names drifts away from `engines` silently
 * and the only symptom is a runtime the framework claims to support and has never once executed.
 * That had already happened here - `engines` said `>=22` while CI ran 22 and nothing else.
 *
 * The matrix is derived from node's release schedule rather than written down, so most of what is
 * asserted below is that the derivation is still in place. The one thing worth testing directly is
 * the derivation itself, which is why it lives in a module of its own instead of inside a `run:`.
 */

const repoRoot: string = path.resolve(__dirname, '..', '..', '..', '..');
const packagesDir: string = path.join(repoRoot, 'packages');
const workflowsDir: string = path.join(repoRoot, '.github', 'workflows');
const resolverPath: string = path.join(repoRoot, '.github', 'scripts', 'supported-node-majors.mjs');
const releaseVersionPath: string = path.join(repoRoot, '.github', 'scripts', 'release-version.mjs');
const releaseNotesPath: string = path.join(repoRoot, '.github', 'scripts', 'release-notes.mjs');
const bumpVersionPath: string = path.join(repoRoot, '.github', 'scripts', 'bump-version.mjs');
const consumerTreePath: string = path.join(repoRoot, '.github', 'scripts', 'check-consumer-tree.mjs');

/**
 * Reads one of the repository's workflow definitions.
 * @param name - The file name inside `.github/workflows`.
 * @returns The file's contents.
 */
function workflow(name: string): string {
    return readFileSync(path.join(workflowsDir, name), 'utf8');
}

/**
 * The jobs of a workflow, each as written.
 * @param content - A workflow definition.
 * @returns The definition of each job, by the job's name.
 */
function jobsOf(content: string): Record<string, string> {
    const jobs: Record<string, string> = {};
    let current: string | undefined;
    for (const line of content.slice(content.indexOf('\njobs:\n')).split('\n')) {
        const started: string | undefined = /^ {4}([\w-]+):$/.exec(line)?.[1];
        if (started != undefined) {
            current = started;
            jobs[current] = '';
            continue;
        }
        if (current != undefined) {
            jobs[current] += `${line}\n`;
        }
    }
    return jobs;
}

/**
 * The steps of a job that run one of the framework's npm scripts, with what they append to it.
 * @param job - The job, as written.
 * @returns One entry per step: the script, and what the step passes on to it after `--`.
 */
function frameworkScriptsRunBy(job: string): { script: string, args: string }[] {
    return [...job.matchAll(/npm run (\S+) -w zibri(?: -- (.*))?$/gm)]
        .flatMap(m => m[1] == undefined ? [] : [{ script: m[1], args: m[2] ?? '' }]);
}

/**
 * Every node major a workflow names outright, as opposed to resolving.
 * @param content - A workflow definition.
 * @returns The majors, ascending.
 */
function literalNodeMajorsIn(content: string): number[] {
    const found: number[] = [...content.matchAll(/node-version: *'(\d+)/g)].map(m => Number(m[1]));
    return [...new Set(found)].sort((a, b) => a - b);
}

/**
 * The lowest node version each published package declares it runs on.
 * @returns The floor major, by package directory name.
 */
function declaredNodeFloors(): Record<string, number> {
    const result: Record<string, number> = {};
    for (const dir of readdirSync(packagesDir, { withFileTypes: true })) {
        const manifestPath: string = path.join(packagesDir, dir.name, 'package.json');
        if (!dir.isDirectory() || !existsSync(manifestPath)) {
            continue;
        }
        const manifest: { engines?: { node?: string } } = JsonUtilities.parse(
            readFileSync(manifestPath, 'utf8')
        );
        const range: string | undefined = manifest.engines?.node;
        if (range == undefined) {
            continue;
        }
        result[dir.name] = Number(/>=\s*(\d+)/.exec(range)?.[1]);
    }
    return result;
}

/**
 * The parts of a workspace's `package.json` the manifest checks read.
 */
type WorkspaceManifest = {
    /**
     * The name the package goes out under.
     */
    name: string,
    /**
     * What it needs at runtime.
     */
    dependencies?: Record<string, string>,
    /**
     * What it is built, linted and tested with.
     */
    devDependencies?: Record<string, string>,
    /**
     * What a consumer brings.
     */
    peerDependencies?: Record<string, string>,
    /**
     * The npm scripts it is built and tested with.
     */
    scripts?: Record<string, string>,
    /**
     * How it is published.
     */
    publishConfig?: { access?: string }
};

/**
 * Every workspace's manifest.
 * @returns The manifests, by package directory name.
 */
function workspaceManifests(): Record<string, WorkspaceManifest> {
    const result: Record<string, WorkspaceManifest> = {};
    for (const dir of readdirSync(packagesDir, { withFileTypes: true })) {
        const manifestPath: string = path.join(packagesDir, dir.name, 'package.json');
        if (dir.isDirectory() && existsSync(manifestPath)) {
            result[dir.name] = JsonUtilities.parse(readFileSync(manifestPath, 'utf8'));
        }
    }
    return result;
}

/**
 * The jest runs one of the framework's npm scripts ends in, following `npm run` through the scripts it calls.
 * @param script - The script's name in the framework's `package.json`.
 * @returns The `--testPathPatterns` of each jest run, or undefined for a run that takes every test file.
 */
function resolveJestPatternsRunBy(script: string): (RegExp | undefined)[] {
    const command: string | undefined = workspaceManifests()['zibri']?.scripts?.[script];
    assert(command != undefined, `the framework has no script "${script}"`);
    return command
        .split('&&')
        .map(part => part.trim())
        .flatMap(part => {
            // the comparison runs the script it is given, on this checkout and on the release. After the variables a
            // script sets for what it calls, as the coverage of the cluster's instances does
            const called: string | undefined = /^(?:[A-Z_]+=\S+\s+)*(?:npm run|node scripts\/compare-benchmarks\.mjs) ([\w:-]+)/.exec(part)?.[1];
            if (called != undefined) {
                return resolveJestPatternsRunBy(called);
            }
            if (!/^(?:jest|node --experimental-vm-modules \S+\/jest\.js)\b/.test(part)) {
                return [];
            }
            const pattern: string | undefined = /--testPathPatterns="([^"]*)"/.exec(part)?.[1];
            assert(pattern != undefined || !part.includes('--testPathPatterns'), `cannot read the pattern of "${part}"`);
            return [pattern == undefined ? undefined : new RegExp(pattern)];
        });
}

/**
 * Every test file of the framework, as jest finds them.
 * @param dir - The directory to look in, the framework's sources by default.
 * @returns Their absolute paths.
 */
function frameworkTestFiles(dir: string = path.join(packagesDir, 'zibri', 'src')): string[] {
    // not into the folder the suites write to: the ones running beside this one create and delete
    // directories there, and a walk that lists one before it is deleted fails reading it
    return readdirSync(dir, { withFileTypes: true })
        .map(entry => ({ entry, entryPath: path.join(dir, entry.name) }))
        .filter(({ entryPath }) => entryPath !== testFileFolder)
        .flatMap(({ entry, entryPath }) => {
            if (entry.isDirectory()) {
                return frameworkTestFiles(entryPath);
            }
            return entry.name.endsWith('.test.ts') ? [entryPath] : [];
        });
}

/**
 * The lowest version a range accepts, as `[major, minor, patch]`.
 * @param range - A range as a manifest writes it, such as `^5.9.2` or `>=24`.
 * @returns The lower bound, with missing parts as 0.
 */
function lowerBoundOf(range: string): [number, number, number] {
    const match: RegExpExecArray | null = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(range);
    return [Number(match?.[1] ?? 0), Number(match?.[2] ?? 0), Number(match?.[3] ?? 0)];
}

/**
 * Whether one version is at least another.
 * @param version - The version being checked.
 * @param floor - What it has to reach.
 * @returns True when `version` is the same as or later than `floor`.
 */
function isAtLeast(version: [number, number, number], floor: [number, number, number]): boolean {
    const [major, minor, patch]: [number, number, number] = version;
    const [floorMajor, floorMinor, floorPatch]: [number, number, number] = floor;
    if (major !== floorMajor) {
        return major > floorMajor;
    }
    return minor !== floorMinor ? minor > floorMinor : patch >= floorPatch;
}

/**
 * The part of `cd.yml` that publishes, without the docs job underneath it.
 * @returns The deploy job, as written.
 */
function deployJob(): string {
    const content: string = workflow('cd.yml');
    return content.slice(content.indexOf('    deploy:'), content.indexOf('    updateDocs:'));
}

/**
 * What the deploy job runs, in the order it runs it.
 * @returns One entry per line of the job.
 */
function deploySteps(): string[] {
    return deployJob().split('\n');
}

/**
 * Whether a line publishes for real, as opposed to rehearsing it.
 * @param line - One line of a job.
 * @returns True for a publish that reaches the registry.
 */
function isRealPublish(line: string): boolean {
    return line.includes('npm publish') && !line.includes('--dry-run');
}

/**
 * Where in a job the lines matching a predicate are.
 * @param lines - The job's lines.
 * @param matches - What to look for.
 * @returns Their indexes, ascending.
 */
function indexesMatching(lines: string[], matches: (line: string) => boolean): number[] {
    return lines.map((line, index) => matches(line) ? index : -1).filter(index => index !== -1);
}

/**
 * Runs one of the workflow's own scripts the way the workflow does, in a process of its own.
 *
 * Out of process because those scripts are es modules living outside this package - the same reason
 * `published-package.test.ts` reaches for a child. It also means what is exercised is the file CI
 * actually runs, not a copy of its logic.
 * @param script - The body of an es module to run, which must print one line of json.
 * @returns Whatever the script printed, parsed.
 */
function inResolverProcess<T>(script: string): T {
    const output: string = execFileSync(process.execPath, ['--input-type=module', '--eval', script], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
    });
    return JsonUtilities.parse(output);
}

let publishedPackageNames: string[] | undefined;

/**
 * The packages this repository releases, by the names they go out under.
 *
 * Read out of `release-version.mjs` rather than listed here, so that the workflow and the checks on
 * it can never disagree about which packages a release is made of.
 * @returns The package names.
 */
function publishedPackages(): string[] {
    publishedPackageNames ??= inResolverProcess<{ names: string[] }>(`
        const { declaredVersions } = await import('${pathToFileURL(releaseVersionPath).href}');
        console.log(JSON.stringify({ names: Object.keys(declaredVersions()) }));
    `).names;
    return publishedPackageNames;
}

describe('the ci workflows', () => {

    it('has every package declaring the same node floor', () => {
        const floors: Record<string, number> = declaredNodeFloors();

        // one repository, one runtime. Packages that disagree cannot all be covered by one matrix,
        // and a consumer installing `zibri` and `zibri-cli` together gets the stricter of the two
        // without either of them saying so.
        expect(Object.keys(floors).length).toBeGreaterThan(0);
        expect([...new Set(Object.values(floors))]).toHaveLength(1);
    });

    it('resolves the versions it tests instead of listing them', () => {
        const content: string = workflow('ci.yml');

        // what this guards is not "the matrix is wrong today" - it is that a matrix written
        // down by hand goes stale the moment `engines` promises a version that did not exist when
        // somebody last edited this file.
        expect(existsSync(resolverPath)).toBe(true);
        expect(content).toContain('supported-node-majors.mjs');
        expect(content).toContain('fromJSON(needs.node-versions.outputs.majors)');
    });

    it('names no node version below the floor, anywhere', () => {
        const [floor]: number[] = Object.values(declaredNodeFloors());
        assert(floor != undefined, 'no node floor is declared anywhere');

        // the resolver and the release job still name a version outright, and either of them
        // running on something a consumer may not use would test the wrong runtime.
        for (const major of [...literalNodeMajorsIn(workflow('ci.yml')), ...literalNodeMajorsIn(workflow('cd.yml'))]) {
            expect(major).toBeGreaterThanOrEqual(floor);
        }
    });

    it('picks up a node line the week it ships, and drops one that has ended', () => {
        const schedule: Record<string, { start: string, end: string }> = {
            v22: { start: '2024-04-24', end: '2027-04-30' },
            v24: { start: '2025-05-06', end: '2028-04-30' },
            v25: { start: '2025-10-21', end: '2026-06-01' },
            v26: { start: '2026-10-20', end: '2029-04-30' }
        };
        const res: { beforeNode26: number[], afterNode26: number[] } = inResolverProcess(`
            const { maintainedMajors } = await import('${pathToFileURL(resolverPath).href}');
            const schedule = ${JsonUtilities.stringify(schedule)};
            console.log(JSON.stringify({
                beforeNode26: maintainedMajors(schedule, 24, '2026-08-28'),
                afterNode26: maintainedMajors(schedule, 24, '2026-11-01')
            }));
        `);

        // 22 is below the floor and 25 has ended - a green build on an end-of-life runtime is not
        // coverage, it is a runtime nobody may deploy reporting that it works.
        expect(res.beforeNode26).toStrictEqual([24]);
        // and this is the whole point: nothing had to be edited for 26 to be tested.
        expect(res.afterNode26).toStrictEqual([24, 26]);
    });

    it('runs on every operating system the framework is developed on', () => {
        const content: string = workflow('ci.yml');

        // the framework writes files for a living - the cli scaffolds a project, the tsx compiler
        // emits one, uploads land in a temp folder - and path semantics are where the three
        // platforms differ. Linux only leaves every one of those unproven for the developer sitting
        // in front of the other two.
        expect(content).toContain('ubuntu-latest');
        expect(content).toContain('windows-latest');
        expect(content).toContain('macos-latest');
    });

    it('gates the dependency tree it installs on a consumer\'s behalf', () => {
        // a framework that ships nine peer dependencies and pulls a transitive tree behind them
        // owns that tree's advisories on the consumer's behalf. Nothing here looked at it.
        expect(workflow('ci.yml')).toContain('node .github/scripts/check-consumer-tree.mjs');
        expect(readdirSync(workflowsDir)).toContain('codeql.yml');
        // and a pull request is held to the same policy while it can still be turned down - releases
        // included, since every release is a pull request into `release`
        expect(workflow('dependency-review.yml')).toContain('pull_request:');
        expect(workflow('dependency-review.yml')).toContain('.github/license-policy.json');
        expect(workflow('dependency-review.yml')).toContain('.github/advisory-policy.json');
        // eslint-disable-next-line cspell/spellchecker
        expect(workflow('dependency-review.yml')).toContain('allow-ghsas: ${{ steps.policy.outputs.advisories }}');
    });

    // a major tag moves with every release of the action, so what runs with the repository's
    // token is whatever the action's owner pushed last. A commit does not move, and the comment says
    // which release it is
    it('pins every action it uses to a commit, with the release the commit is', () => {
        const unpinned: string[] = readdirSync(workflowsDir)
            .flatMap(name => [...workflow(name).matchAll(/uses: *(\S+)(.*)$/gm)].map(m => `${name}: ${m[1]}${m[2]}`))
            .filter(line => !/@[\da-f]{40} # v\d+\.\d+\.\d+$/.test(line));

        expect(unpinned).toStrictEqual([]);
    });

    it('installs npm at a version in the job that signs the release', () => {
        const installs: string[] = [...workflow('cd.yml').matchAll(/npm install -g npm@\S*/g)].map(m => m[0]);

        expect(installs.length).toBeGreaterThan(0);
        for (const install of installs) {
            expect(install).toMatch(/npm@\d+\.\d+\.\d+$/);
        }
    });

    // every other suite imports TypeScript through ts-jest and sees nothing of what is published:
    // the suite loading the built package only means something after a build
    it('builds the package the way it is published before running its suites', () => {
        const testing: [string, string][] = Object.entries(jobsOf(workflow('ci.yml')))
            .filter(([, job]) => frameworkScriptsRunBy(job).some(({ script }) => script.startsWith('test')));

        expect(testing.length).toBeGreaterThan(0);
        for (const [name, job] of testing) {
            const built: number = job.indexOf('npm run build:prod -w zibri');
            const tested: number = job.search(/npm run test\S* -w zibri/);
            expect({ name, builtBeforeTesting: built !== -1 && built < tested }).toEqual({ name, builtBeforeTesting: true });
        }
    });

    it('runs on pull requests, not only on pushes', () => {
        const trigger: string = workflow('ci.yml').slice(0, workflow('ci.yml').indexOf('permissions:'));

        expect(trigger).toContain('pull_request:');
    });

    it('runs every test file of the framework', () => {
        const patterns: (RegExp | undefined)[] = Object.values(jobsOf(workflow('ci.yml'))).flatMap(job => frameworkScriptsRunBy(job).flatMap(({ script, args }) => {
            // what a step appends narrows nothing: a shard takes its share of every file the
            // script names, and the matrix has to hand out every share, or the files of the
            // share it leaves out are never run and nothing says so
            expect(args).not.toContain('--testPathPatterns');
            const shards: string | undefined = /--shard=\$\{\{ matrix\.shard \}\}\/(\d+)/.exec(args)?.[1];
            if (shards != undefined) {
                const every: string = Array.from({ length: Number(shards) }, (_, i) => i + 1).join(', ');
                expect(job).toMatch(new RegExp(`^ +shard: \\[${every}\\]$`, 'm'));
            }
            return resolveJestPatternsRunBy(script);
        }));
        const notRun: string[] = frameworkTestFiles()
            .filter(file => !patterns.some(pattern => pattern == undefined || pattern.test(file)))
            .map(file => path.relative(packagesDir, file));

        // the cluster suites are where coordination across replicas, the schema lock and the lease fold
        // are held. A suite that only runs when somebody types its script lets a change that breaks one
        // of them through the build
        expect(patterns.length).toBeGreaterThan(0);
        expect(notRun).toStrictEqual([]);
    });

    // a timing says as much about the machine as about the change. The benchmarks are compared with the
    // release they would replace, run in turns on the same runner, and a recorded number - taken on
    // whichever machine recorded it - is never what a build is held to
    // the benchmark comparison checks this release out somewhere and runs jest there, with this
    // configuration: an ignore pattern matching that path leaves the release without suites, and a
    // bare word did, under the system's temp directory
    it('ignores no suite by a path it is checked out under', () => {
        const { patterns } = inResolverProcess<{ patterns: string[] }>(`
            const { default: config } = await import('${pathToFileURL(path.join(packagesDir, 'zibri', 'jest.config.mjs')).href}');
            console.log(JSON.stringify({ patterns: config.modulePathIgnorePatterns ?? [] }));
        `);
        const releaseSources: string = '/tmp/zibri-benchmark-release-abc123/packages/zibri/src';
        const releaseSuite: string = `${releaseSources}/__testing__/benchmark/framework-overhead.benchmark.test.ts`;

        const ignoring: string[] = patterns.filter(pattern => new RegExp(pattern.replaceAll('<rootDir>', releaseSources)).test(releaseSuite));
        expect(ignoring).toStrictEqual([]);
    });

    it('compares the benchmarks with the release, and commits no baseline', () => {
        const ci: string = workflow('ci.yml');
        const committed: string[] = execFileSync('git', ['ls-files', '*.baseline.json'], { cwd: repoRoot, encoding: 'utf8' })
            .split('\n')
            .filter(line => line !== '');

        expect(committed).toStrictEqual([]);
        expect(ci).toContain('git fetch --depth=1 origin +release:refs/remotes/origin/release');
        expect(ci).toMatch(/npm run test:benchmark:compare -w zibri -- \$\{\{ matrix\.group \}\}$/m);
        expect(ci.indexOf('origin +release')).toBeLessThan(ci.indexOf('npm run test:benchmark:compare'));
    });

    // a group the matrix leaves out is a share of the suites that is never compared, and nothing says
    // so: the matrix is every group the script names, the one of every suite in no other group included
    it('compares the benchmarks in every group the comparison names', () => {
        const jobs: Record<string, string> = jobsOf(workflow('ci.yml'));

        expect(jobs['benchmark-groups']).toContain('node packages/zibri/scripts/compare-benchmarks.mjs --groups >> "$GITHUB_OUTPUT"');
        expect(jobs['benchmark']).toMatch(/^ +group: \$\{\{ fromJSON\(needs\.benchmark-groups\.outputs\.groups\) \}\}$/m);
        expect(jobs['benchmark-summary']).toContain('node packages/zibri/scripts/compare-benchmarks.mjs --merge');
    });

    // the branch protection requires the `test` job alone, so a job it does not wait for can fail, a
    // benchmark that got slower included, and the change is merged all the same
    it('holds a merge up for every job, through the one the branch protection requires', () => {
        const jobs: Record<string, string> = jobsOf(workflow('ci.yml'));
        const gate: string = jobs['test'] ?? '';
        const needed: string[] = [...gate.matchAll(/^ {12}- ([\w-]+)$/gm)].map(m => m[1] ?? '');
        needed.sort();
        const others: string[] = Object.keys(jobs).filter(name => name !== 'test');
        others.sort();

        expect(needed).toStrictEqual(others);
        expect(gate).toContain('if: always()');
        expect(gate).toContain(
            'contains(needs.*.result, \'failure\') || contains(needs.*.result, \'cancelled\') || contains(needs.*.result, \'skipped\')'
        );
    });
});

describe('the tree a consumer installs', () => {

    /**
     * A lockfile holding one published package, one private one and the repository's own tools.
     */
    const lock: Record<string, Record<string, Record<string, unknown>>> = {
        packages: {
            'packages/zibri': { dependencies: { express: '^5.0.0' }, peerDependencies: { ssh2: '^1.0.0' }, devDependencies: { jest: '^30.0.0' } },
            'packages/sandbox': { dependencies: { leftpad: '^1.0.0' } },
            'node_modules/zibri': { resolved: 'packages/zibri', link: true },
            'node_modules/express': { version: '5.0.0', license: 'MIT', dependencies: { qs: '^6.0.0', zibri: '^3.0.0' } },
            'node_modules/express/node_modules/qs': { version: '6.0.0', license: 'BSD-3-Clause' },
            'node_modules/qs': { version: '5.0.0', license: 'GPL-3.0' },
            'node_modules/ssh2': { version: '1.17.0', license: 'MIT', dev: true, dependencies: { asn1: '^0.2.6' } },
            'node_modules/asn1': { version: '0.2.6', license: 'MIT', dev: true },
            'node_modules/jest': { version: '30.0.0', license: 'MIT', dev: true },
            'node_modules/leftpad': { version: '1.0.0', license: 'WTFPL' }
        }
    };

    it('is what the published packages install, optional peers included, and nothing only the repository uses', () => {
        const res: { tree: string[] } = inResolverProcess(`
            const { resolveConsumerTree } = await import('${pathToFileURL(consumerTreePath).href}');
            const tree = resolveConsumerTree(${JsonUtilities.stringify(lock)}, ['zibri']);
            console.log(JSON.stringify({ tree: tree.map(p => p.name + '@' + p.version).sort() }));
        `);

        // ssh2 is a devDependency of the repository, so its own dev flag says a consumer never gets
        // it - which is what let `npm audit --omit=dev` skip every optional peer. The copy of qs at the
        // top is not the one express resolves, and the private sandbox's packages are nobody's
        expect(res.tree).toStrictEqual(['asn1@0.2.6', 'express@5.0.0', 'qs@6.0.0', 'ssh2@1.17.0']);
    });

    it('reads a license expression the way SPDX does', () => {
        const expressions: string[] = ['MIT', '(MIT OR GPL-3.0)', 'Apache-2.0 AND MIT', 'MIT AND GPL-3.0', 'MIT WITH some-exception', 'MIT (http://example.com)'];
        const res: { allowed: boolean[] } = inResolverProcess(`
            const { isLicenseAllowed } = await import('${pathToFileURL(consumerTreePath).href}');
            const expressions = ${JsonUtilities.stringify(expressions)};
            console.log(JSON.stringify({ allowed: expressions.map(e => isLicenseAllowed(e, ['MIT', 'Apache-2.0'])) }));
        `);

        // a choice is allowed when one side is, a combination only when both are, and anything the
        // list cannot answer - an exception clause, prose - is not
        expect(res.allowed).toStrictEqual([true, true, true, false, false, false]);
    });

    it('reads a license declared in the shapes npm has deprecated', () => {
        const manifests: Record<string, unknown>[] = [
            { license: 'MIT' },
            { license: { type: 'ISC' } },
            { licenses: [{ type: 'MIT', url: 'https://example.com/LICENSE' }] },
            { licenses: [{ type: 'MIT' }, { type: 'GPL-3.0' }] },
            {}
        ];
        const res: { licenses: string[] } = inResolverProcess(`
            const { resolveManifestLicense } = await import('${pathToFileURL(consumerTreePath).href}');
            const manifests = ${JsonUtilities.stringify(manifests)};
            console.log(JSON.stringify({ licenses: manifests.map(m => resolveManifestLicense(m) ?? 'none') }));
        `);

        // the lockfile records only the string form, so ssh2 and its two helpers, which declare MIT in a
        // `licenses` list, read as unlicensed. Several entries are read as all of them applying, the
        // reading that cannot pass a package on a license it does not offer
        expect(res.licenses).toStrictEqual(['MIT', 'ISC', 'MIT', '(MIT AND GPL-3.0)', 'none']);
    });

    it('takes a license confirmed by hand for the one version it was confirmed for', () => {
        const policy: Record<string, unknown> = { allowed: ['MIT'], exceptions: { 'png-js@1.1.0': { license: 'MIT' } } };
        const tree: Record<string, string | undefined>[] = [
            { name: 'png-js', version: '1.1.0', license: undefined },
            { name: 'png-js', version: '1.2.0', license: undefined }
        ];
        const res: { violations: string[] } = inResolverProcess(`
            const { findLicenseViolations } = await import('${pathToFileURL(consumerTreePath).href}');
            console.log(JSON.stringify({ violations: findLicenseViolations(${JsonUtilities.stringify(tree)}, ${JsonUtilities.stringify(policy)}) }));
        `);

        expect(res.violations).toStrictEqual(['png-js@1.2.0 (no license declared)']);
    });

    it('allows a license for the package it is allowed for, at every version, and for no other', () => {
        const policy: Record<string, unknown> = {
            allowed: ['MIT'],
            exceptions: {},
            allowedFor: { 'caniuse-lite': { licenses: ['CC-BY-4.0'] } }
        };
        const tree: Record<string, string>[] = [
            { name: 'caniuse-lite', version: '1.0.30001810', license: 'CC-BY-4.0' },
            { name: 'caniuse-lite', version: '1.0.30001900', license: 'CC-BY-4.0' },
            { name: 'caniuse-lite', version: '2.0.0', license: 'GPL-3.0' },
            { name: 'browser-data', version: '1.0.0', license: 'CC-BY-4.0' }
        ];
        const res: { violations: string[] } = inResolverProcess(`
            const { findLicenseViolations } = await import('${pathToFileURL(consumerTreePath).href}');
            console.log(JSON.stringify({ violations: findLicenseViolations(${JsonUtilities.stringify(tree)}, ${JsonUtilities.stringify(policy)}) }));
        `);

        // CC-BY-4.0 forbids passing the material on under terms that restrict its use further, which
        // MIT does not: allowed for everything, it would reach whatever an application ships. caniuse-lite
        // is read at build time and never shipped, so it is allowed there, at every version it releases
        expect(res.violations).toStrictEqual(['caniuse-lite@2.0.0 (GPL-3.0)', 'browser-data@1.0.0 (CC-BY-4.0)']);
    });

    it('fails on a high or critical advisory, and not on a lesser one', () => {
        const answered: Record<string, Record<string, string>[]> = {
            minimist: [
                { severity: 'critical', vulnerable_versions: '<0.2.4', title: 'Prototype Pollution', url: 'https://github.com/advisories/1' },
                { severity: 'moderate', vulnerable_versions: '<0.2.1', title: 'Something smaller', url: 'https://github.com/advisories/2' }
            ]
        };
        const res: { failing: string[] } = inResolverProcess(`
            const { findFailingAdvisories } = await import('${pathToFileURL(consumerTreePath).href}');
            console.log(JSON.stringify({ failing: findFailingAdvisories(${JsonUtilities.stringify(answered)}, { allowed: {} }) }));
        `);

        expect(res.failing).toStrictEqual(['minimist <0.2.4: critical - Prototype Pollution (https://github.com/advisories/1)']);
    });

    it('lets an advisory the policy allows through, and names an allowance nothing answered matches', () => {
        const answered: Record<string, Record<string, string>[]> = {
            picomatch: [{ severity: 'high', vulnerable_versions: '<=4.0.7', title: 'ReDoS', url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' }],
            minimist: [{ severity: 'critical', vulnerable_versions: '<0.2.4', title: 'Prototype Pollution', url: 'https://github.com/advisories/GHSA-dddd-eeee-ffff' }]
        };
        const policy: Record<string, unknown> = {
            allowed: { 'GHSA-aaaa-bbbb-cccc': { package: 'picomatch' }, 'GHSA-gggg-hhhh-iiii': { package: 'qs' } }
        };
        const res: { failing: string[], unused: string[] } = inResolverProcess(`
            const { findFailingAdvisories, findUnusedAdvisoryAllowances } = await import('${pathToFileURL(consumerTreePath).href}');
            const answered = ${JsonUtilities.stringify(answered)};
            const policy = ${JsonUtilities.stringify(policy)};
            console.log(JSON.stringify({ failing: findFailingAdvisories(answered, policy), unused: findUnusedAdvisoryAllowances(answered, policy) }));
        `);

        // allowed by its GHSA id, so the other advisory of the same severity still fails. The allowance for
        // qs matches nothing: the fix arrived, and left in it would let the advisory back in on a downgrade
        expect(res.failing).toStrictEqual(['minimist <0.2.4: critical - Prototype Pollution (https://github.com/advisories/GHSA-dddd-eeee-ffff)']);
        expect(res.unused).toStrictEqual(['GHSA-gggg-hhhh-iiii']);
    });

    it('sends a reader to the advisories it allows', () => {
        const deployment: string = readFileSync(path.join(DOCS_DIR, 'operations', 'deployment.md'), 'utf8');
        const section: string = deployment.slice(deployment.indexOf('## What the application is made of'), deployment.indexOf('## Running more than one instance'));

        // the page promises a release has no known high or critical advisory, so every one let through
        // is one a reader has to be told about: the policy names each, by its id, its package and why
        expect(section).toContain('](https://github.com/Service-Soft/zibri/blob/dev/.github/advisory-policy.json)');
    });

    it('holds every license in it to the policy', () => {
        const res: { violations: string[] } = inResolverProcess(`
            import { readFileSync } from 'node:fs';
            const { resolveConsumerTree, resolveDeclaredLicenses, readInstalledManifest, findLicenseViolations } = await import('${pathToFileURL(consumerTreePath).href}');
            const tree = resolveDeclaredLicenses(resolveConsumerTree(JSON.parse(readFileSync('package-lock.json', 'utf8'))), readInstalledManifest);
            const policy = JSON.parse(readFileSync('.github/license-policy.json', 'utf8'));
            console.log(JSON.stringify({ violations: findLicenseViolations(tree, policy) }));
        `);

        // the audit job asks the same on every push; asked here as well, a dependency added locally is
        // turned down before it is pushed
        expect(res.violations).toStrictEqual([]);
    });

    it('allows an advisory only in a package it holds', () => {
        const res: { installed: string[] } = inResolverProcess(`
            import { readFileSync } from 'node:fs';
            const { resolveConsumerTree } = await import('${pathToFileURL(consumerTreePath).href}');
            const tree = resolveConsumerTree(JSON.parse(readFileSync('package-lock.json', 'utf8')));
            console.log(JSON.stringify({ installed: [...new Set(tree.map(entry => entry.name))] }));
        `);
        const policy: { allowed: Record<string, { package: string }> } = JsonUtilities.parse(
            readFileSync(path.join(repoRoot, '.github', 'advisory-policy.json'), 'utf8')
        );

        // the reason an advisory is allowed is what the package is used for in the tree, so a package that left
        // the tree takes the reason with it; the audit job says so too, once the advisory answers nothing
        expect(Object.values(policy.allowed).map(({ package: name }) => name)
            .filter(name => !res.installed.includes(name))).toStrictEqual([]);
    });

    it('is checked before a release publishes anything', () => {
        const lines: string[] = deploySteps();
        const checked: number[] = indexesMatching(lines, line => line.includes('check-consumer-tree.mjs'));

        // an advisory is published against code that did not change, so the branch's last green push
        // says nothing about the moment of the release
        expect(checked).toHaveLength(1);
        expect(checked[0]).toBeLessThan(Math.min(...indexesMatching(lines, line => line.includes('npm publish'))));
    });

    it('names the licenses it allows where a reader looks for them', () => {
        const policy: { allowed: string[], allowedFor: Record<string, { licenses: string[] }> } = JsonUtilities.parse(
            readFileSync(path.join(repoRoot, '.github', 'license-policy.json'), 'utf8')
        );
        const deployment: string = readFileSync(path.join(DOCS_DIR, 'operations', 'deployment.md'), 'utf8');
        const section: string = deployment.slice(deployment.indexOf('## What the application is made of'), deployment.indexOf('## Running more than one instance'));

        expect(policy.allowed.filter(license => !section.includes(license))).toStrictEqual([]);
        // a license allowed for one package is one a reader has to be told about by that package's name
        const allowedFor: string[] = Object.entries(policy.allowedFor)
            .flatMap(([name, { licenses }]) => licenses.map(license => `\`${name}\` (${license})`));
        expect(allowedFor.filter(entry => !section.includes(entry))).toStrictEqual([]);
    });
});

describe('the workspace manifests', () => {

    it('names one range for a dependency that more than one workspace declares', () => {
        const manifests: WorkspaceManifest[] = Object.values(workspaceManifests());
        const workspaceNames: Set<string> = new Set(manifests.map(m => m.name));
        const rangesByName: Map<string, Set<string>> = new Map();
        for (const manifest of manifests) {
            for (const [name, range] of Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })) {
                // a workspace naming another one links to it, so its range says nothing about a version
                if (!workspaceNames.has(name)) {
                    rangesByName.set(name, (rangesByName.get(name) ?? new Set()).add(range));
                }
            }
        }
        const disagreeing: Record<string, string[]> = Object.fromEntries(
            [...rangesByName].filter(([, ranges]) => ranges.size > 1).map(([name, ranges]) => [name, [...ranges]])
        );

        // the packages are built from one lockfile and meant to interoperate, so two ranges for one
        // tool are either one copy with a range that no longer describes it, or two copies checking
        // the packages against different rules. Neither is a choice anybody made
        expect(disagreeing).toStrictEqual({});
    });

    it('types every package against the node floor it declares', () => {
        const [floor]: number[] = Object.values(declaredNodeFloors());
        assert(floor != undefined, 'no node floor is declared anywhere');
        const typedAgainst: Record<string, number> = {};
        for (const [dir, manifest] of Object.entries(workspaceManifests())) {
            const range: string | undefined = { ...manifest.dependencies, ...manifest.devDependencies }['@types/node'];
            if (range != undefined) {
                typedAgainst[dir] = lowerBoundOf(range)[0];
            }
        }

        // CI runs the floor and every newer line node still maintains, so code typed against the
        // floor runs on all of them. Typed against a newer line, an api the floor lacks compiles and
        // fails at runtime on the one version every consumer is promised
        expect(Object.keys(typedAgainst).length).toBeGreaterThan(0);
        expect(typedAgainst).toStrictEqual(Object.fromEntries(Object.keys(typedAgainst).map(dir => [dir, floor])));
    });

    it('develops each package on a version its own peer range accepts', () => {
        const outsidePeerRange: Record<string, string> = {};
        for (const [dir, manifest] of Object.entries(workspaceManifests())) {
            for (const [name, peerRange] of Object.entries(manifest.peerDependencies ?? {})) {
                const devRange: string | undefined = manifest.devDependencies?.[name];
                if (devRange != undefined && !isAtLeast(lowerBoundOf(devRange), lowerBoundOf(peerRange))) {
                    outsidePeerRange[`${dir}: ${name}`] = `${devRange} is below the peer range ${peerRange}`;
                }
            }
        }

        // otherwise a fresh install may develop and test the package on a version it refuses to
        // consumers, and every check would be about a combination nobody can install
        expect(outsidePeerRange).toStrictEqual({});
    });

    // noUncheckedIndexedAccess is the one that matters most: an index read off a split line, the
    // first of a list of samples and a relation's inverse side were each a defect it would have been
    // a build failure for. exactOptionalPropertyTypes is left out on purpose: it is a decision about
    // every optional property of the public api rather than a check on the code
    it('compiles the framework with the checks that turn its likeliest defects into build failures', () => {
        const tsconfig: string = readFileSync(path.join(packagesDir, 'zibri', 'tsconfig.base.json'), 'utf8');

        for (const option of [
            'noUncheckedIndexedAccess',
            'noImplicitOverride',
            'noUnusedLocals',
            'noPropertyAccessFromIndexSignature',
            'noFallthroughCasesInSwitch',
            'noImplicitReturns'
        ]) {
            expect(tsconfig).toContain(option);
        }
    });

    // naming undici-types means naming a version, which a consumer's @types/node decides: one major's
    // Dispatcher is not assignable to another's, so any version chosen refuses the very ProxyAgent the
    // option exists to accept, for somebody. The type is described in http-client-options.model.ts
    it('depends on no copy of undici-types for the http client\'s dispatcher', () => {
        const manifest: WorkspaceManifest | undefined = workspaceManifests()['zibri'];

        expect(manifest).toBeDefined();
        expect({ ...manifest?.dependencies, ...manifest?.devDependencies, ...manifest?.peerDependencies }['undici-types']).toBeUndefined();
    });

    // a subpath of the framework would have made testcontainers an optional peer of it; a package of
    // its own keeps those plain dependencies of something installed as a devDependency. A peer
    // rather than a dependency, so the harness drives the consumer's copy of the framework, and not
    // the other way round, which would put testcontainers in every production install
    it('keeps the test harness a package of its own, driving the consumer\'s copy of the framework', () => {
        const manifests: Record<string, WorkspaceManifest> = workspaceManifests();

        expect(manifests['testing']?.name).toBe('zibri-testing');
        expect(Object.keys(manifests['testing']?.peerDependencies ?? {})).toContain('zibri');
        expect(Object.keys(manifests['zibri']?.dependencies ?? {})).not.toContain('zibri-testing');
    });
});

describe('the release workflow', () => {

    // `npm i` resolves against ranges, so the artifact reaching npm would be built from a tree that
    // was never tested
    it('installs from the lockfile', () => {
        expect(workflow('cd.yml')).not.toMatch(/^\s*-\s*run:\s*npm i(nstall)?\s*$/m);
    });

    // what gates a release is the branch protection on `release`, which lives in the repository's
    // settings rather than in it. What this file holds is the other half: a merged pull request into
    // that branch is the only thing that publishes, since a dispatch or a push trigger would be a
    // second door the rule does not cover
    it('has no entrance other than a pull request into the protected branch', () => {
        const cd: string = workflow('cd.yml');

        expect(cd).toMatch(/^\s*pull_request:/m);
        expect(cd).not.toMatch(/^\s*workflow_dispatch:/m);
        expect(cd).not.toMatch(/^\s*push:/m);
    });

    it('publishes with provenance', () => {
        expect(workflow('cd.yml')).toContain('--provenance');
    });

    // npm attests a package only when it says it is public, and refuses the publish of one the
    // registry has not seen otherwise. The rehearsal cannot say so: a dry run attests nothing
    it('publishes every package as public, which provenance asks of a package the registry has not seen', () => {
        const manifests: WorkspaceManifest[] = Object.values(workspaceManifests());

        for (const name of publishedPackages()) {
            const manifest: WorkspaceManifest | undefined = manifests.find(m => m.name === name);
            expect({ name, access: manifest?.publishConfig?.access }).toEqual({ name, access: 'public' });
        }
    });

    it('builds every package before it publishes any of them', () => {
        const steps: string[] = deploySteps();
        const builds: number[] = indexesMatching(steps, line => line.includes('npm run build'));
        const publishes: number[] = indexesMatching(steps, isRealPublish);

        // one build, one publish, next package - so `npm run build -w cli` failing was a half
        // release: `zibri` was on the registry already and its cli did not exist. A build failure
        // is by far the likeliest way to lose a release halfway, and it is the one kind of failure
        // that ordering alone removes, because nothing is published until everything compiles.
        //
        // Counted against the manifests rather than against a number written here, so that adding a
        // package to the release fails on the step it forgot rather than on nothing.
        expect(builds).toHaveLength(publishedPackages().length);
        expect(publishes).toHaveLength(publishedPackages().length);
        expect(Math.max(...builds)).toBeLessThan(Math.min(...publishes));
    });

    it('rehearses every publish before it performs any of them', () => {
        const steps: string[] = deploySteps();
        const dryRuns: number[] = indexesMatching(steps, line => line.includes('npm publish') && line.includes('--dry-run'));
        const publishes: number[] = indexesMatching(steps, isRealPublish);

        // npm refuses a manifest for reasons that have nothing to do with whether the code builds -
        // a file the packer cannot read, a name the account cannot publish. Finding that on the
        // last package leaves the earlier ones published.
        expect(dryRuns).toHaveLength(publishedPackages().length);
        expect(Math.max(...dryRuns)).toBeLessThan(Math.min(...publishes));
    });

    it('refuses a version the registry already has for every package, and finishes one it has for some', () => {
        const res: Record<string, string[] | string> = inResolverProcess(`
            const { resolvePackagesToPublish } = await import('${pathToFileURL(releaseVersionPath).href}');
            const outcome = published => {
                try {
                    return resolvePackagesToPublish('3.1.0', published);
                }
                catch (error) {
                    return error.message;
                }
            };
            console.log(JSON.stringify({
                none: outcome({ 'zibri-tsx': ['3.0.0'], zibri: ['3.0.0'], 'zibri-cli': [] }),
                some: outcome({ 'zibri-tsx': ['3.0.0', '3.1.0'], zibri: ['3.0.0'], 'zibri-cli': ['3.1.0'] }),
                every: outcome({ 'zibri-tsx': ['3.1.0'], zibri: ['3.0.0', '3.1.0'], 'zibri-cli': ['3.1.0'] }),
                otherVersionsOnly: outcome({ 'zibri-tsx': ['3.1.0-rc.1', '3.1.1'], zibri: ['3.1.0'] })
            }));
        `);

        expect(res['none']).toStrictEqual(['zibri-tsx', 'zibri', 'zibri-cli']);
        // a release that went out halfway is finished, not refused: npm would refuse a publish over
        // the packages it already has, and every later run with them
        expect(res['some']).toStrictEqual(['zibri']);
        // forgetting to bump is the everyday version of this, answered before anything is built
        expect(res['every']).toContain('every package of release 3.1.0 is already published');
        expect(res['otherVersionsOnly']).toStrictEqual(['zibri-tsx']);
    });

    it('rehearses and publishes each package only when the registry does not have it at this version', () => {
        const steps: string[] = deploySteps();
        const resolved: number = steps.findIndex(line => line.includes('node .github/scripts/release-version.mjs >> "$GITHUB_OUTPUT"'));
        const publishLines: number[] = indexesMatching(steps, line => line.includes('npm publish'));

        expect(resolved).toBeGreaterThanOrEqual(0);
        expect(resolved).toBeLessThan(Math.min(...publishLines));
        // each publish names its own package in its condition: one gated on another package's name
        // publishes over a version the registry has, or leaves one out it does not
        const conditions: { line: string, condition: string }[] = publishLines.map(index => ({
            line: steps[index] ?? '',
            condition: steps[index - 1] ?? ''
        }));
        for (const { line, condition } of conditions) {
            const name: string | undefined = /npm publish -w (\S+)/.exec(line)?.[1];
            expect({ line, condition }).toEqual({
                line,
                condition: `            - if: contains(fromJSON(steps.version.outputs.publish), '${name}')`
            });
        }
        // and every package of the release has a publish, so no package is left out by omission
        const published: string[] = steps.filter(isRealPublish).map(line => /npm publish -w (\S+)/.exec(line)?.[1] ?? '');
        expect([...published].sort()).toStrictEqual([...publishedPackages()].sort());
    });

    // the job authenticates through npm's trusted publishing, which is set up on npmjs.com per
    // package: a package the registry has never seen cannot be set up, and its publish is answered
    // with a 404 after its attestation was logged. Asked up front, the release says what to do instead
    it('refuses a package the registry has never seen, before publishing anything', () => {
        const steps: string[] = deploySteps();
        const check: number = steps.findIndex(line => line.includes('npm view "$package" name'));

        expect(check).toBeGreaterThanOrEqual(0);
        expect(check).toBeLessThan(Math.min(...indexesMatching(steps, isRealPublish)));
        expect(steps[check + 1]).toContain('published once by hand');
    });

    it('publishes one version across every package it releases', () => {
        const res: { agreed: string, refused: string } = inResolverProcess(`
            const { releaseVersion, declaredVersions } = await import('${pathToFileURL(releaseVersionPath).href}');
            let refused = 'it did not refuse';
            try {
                releaseVersion({ zibri: '3.1.0', 'zibri-tsx': '3.0.0' });
            }
            catch (error) {
                refused = error.message;
            }
            console.log(JSON.stringify({ agreed: releaseVersion(declaredVersions()), refused }));
        `);

        // they are released in lockstep and name each other by version - `zibri-testing` peer
        // depends on `zibri`, the cli installs both - so a release where they disagree is one that
        // cannot resolve. This reads the manifests this repository would publish right now, which is
        // the only way the check is about anything.
        expect(res.agreed).toMatch(/^\d+\.\d+\.\d+/);
        expect(res.refused).toContain('different versions');
    });

    it('publishes every package the generator installs by version', () => {
        // `zi new` installs `zibri` and `zibri-testing` at the cli's own version, so a package the
        // release leaves behind is one every generated project fails to install - and nothing about
        // the release itself would have looked wrong.
        const generator: string = readFileSync(
            path.join(packagesDir, 'cli', 'src', 'commands', 'new', 'new.command.ts'),
            'utf8'
        );
        const installedByVersion: string[] = [...generator.matchAll(/resolveFrameworkDependency\('[\w-]+', '(zibri[\w-]*)'\)/g)]
            .map(m => m[1])
            .filter(name => name != undefined);

        expect(installedByVersion.length).toBeGreaterThan(0);
        for (const name of installedByVersion) {
            expect(publishedPackages()).toContain(name);
        }
    });

    it('refuses packages that name each other at a range other than the release', () => {
        const res: { current: string, refused: string } = inResolverProcess(`
            const { validateInternalRanges, declaredManifests, declaredVersions, releaseVersion } = await import('${pathToFileURL(releaseVersionPath).href}');
            let refused = 'it did not refuse';
            try {
                validateInternalRanges({
                    zibri: { version: '4.0.0', peerDependencies: { 'zibri-tsx': '^3.0.0', express: '^5.0.0' } },
                    'zibri-tsx': { version: '4.0.0' }
                }, '4.0.0');
            }
            catch (error) {
                refused = error.message;
            }
            const manifests = declaredManifests();
            validateInternalRanges(manifests, releaseVersion(declaredVersions(manifests)));
            console.log(JSON.stringify({ current: 'accepted', refused }));
        `);

        // every version agreeing is not enough: a major bump that leaves `zibri`'s peer range on
        // `zibri-tsx` at the previous major publishes two packages that refuse each other
        expect(res.refused).toContain('zibri peerDependencies.zibri-tsx@^3.0.0');
        expect(res.refused).not.toContain('express');
        expect(res.current).toBe('accepted');
    });

    it('refuses a release without notes, and a version that already has a tag, before publishing anything', () => {
        const steps: string[] = deploySteps();
        const firstPublish: number = Math.min(...indexesMatching(steps, isRealPublish));

        // both of these are needed by the step that tags the release, which runs after the publishes -
        // found there, they leave four published packages and no release saying what they are
        expect(steps.findIndex(line => line.includes('release-notes.mjs'))).toBeGreaterThanOrEqual(0);
        expect(steps.findIndex(line => line.includes('release-notes.mjs'))).toBeLessThan(firstPublish);
        expect(steps.findIndex(line => line.includes('git ls-remote --exit-code --tags'))).toBeGreaterThanOrEqual(0);
        expect(steps.findIndex(line => line.includes('git ls-remote --exit-code --tags'))).toBeLessThan(firstPublish);
    });

    it('reads the notes of one version out of the changelog', () => {
        const changelog: string = [
            '# Changelog',
            '',
            '## 3.1.0',
            '',
            '- Adds a thing.',
            '',
            '## 3.0.1',
            '',
            '## 3.0.0',
            '',
            '- The first one.',
            ''
        ].join('\n');
        const res: Record<string, string> = inResolverProcess(`
            const { resolveReleaseNotes } = await import('${pathToFileURL(releaseNotesPath).href}');
            const changelog = ${JsonUtilities.stringify(changelog)};
            const outcome = version => {
                try {
                    return resolveReleaseNotes(changelog, version);
                }
                catch (error) {
                    return error.message;
                }
            };
            console.log(JSON.stringify({
                newest: outcome('3.1.0'),
                last: outcome('3.0.0'),
                empty: outcome('3.0.1'),
                missing: outcome('3.2.0'),
                prefix: outcome('3.1')
            }));
        `);

        expect(res['newest']).toBe('- Adds a thing.');
        expect(res['last']).toBe('- The first one.');
        // what cannot be generated is at least impossible to forget
        expect(res['empty']).toContain('is empty');
        expect(res['missing']).toContain('has no section "## 3.2.0"');
        expect(res['prefix']).toContain('has no section "## 3.1"');
    });

    it('tags the release after every publish, with its notes', () => {
        const steps: string[] = deploySteps();
        const release: number = steps.findIndex(line => line.includes('gh release create'));

        // a tag says a version exists, so it is only true once the last package is on the registry
        expect(release).toBeGreaterThan(Math.max(...indexesMatching(steps, isRealPublish)));
        expect(steps.slice(release, release + 4).join('\n')).toContain('--notes-file "$RUNNER_TEMP/release-notes.md"');
        expect(workflow('cd.yml')).toContain('contents: write');
    });

    it('tags a release on npm by where it sits among the published versions', () => {
        const res: Record<string, string> = inResolverProcess(`
            const { resolveDistTag } = await import('${pathToFileURL(releaseVersionPath).href}');
            const outcome = (version, published) => {
                try {
                    return resolveDistTag(version, published);
                }
                catch (error) {
                    return error.message;
                }
            };
            console.log(JSON.stringify({
                newest: outcome('3.0.0', ['2.5.0', '2.4.1']),
                first: outcome('1.0.0', []),
                prerelease: outcome('4.0.0-rc.1', ['3.0.0']),
                olderMajor: outcome('3.0.1', ['3.0.0', '4.0.0']),
                olderMajorWithItsOwnPrerelease: outcome('3.0.1', ['3.0.0', '3.1.0-rc.1', '4.0.0']),
                behindItsMajor: outcome('3.0.1', ['3.0.0', '3.1.0', '4.0.0']),
                behindLatest: outcome('3.0.1', ['3.0.0', '3.1.0'])
            }));
        `);

        expect(res['newest']).toBe('latest');
        expect(res['first']).toBe('latest');
        // npm refuses a prerelease without a tag, and `latest` would hand it to every install
        expect(res['prerelease']).toBe('next');
        // a fix for an older major must not move `latest` back underneath everyone on the newer one
        expect(res['olderMajor']).toBe('latest-3');
        expect(res['olderMajorWithItsOwnPrerelease']).toBe('latest-3');
        // and `latest-3` must not move back underneath everyone on 3.1.0
        expect(res['behindItsMajor']).toContain('3.0.1 is below 3.1.0');
        expect(res['behindLatest']).toContain('3.0.1 is below 3.1.0');
    });

    it('publishes, marks and documents a release under the tag it resolved', () => {
        const content: string = workflow('cd.yml');
        const steps: string[] = deploySteps();
        const tagged: string = '--tag "${{ steps.version.outputs.dist_tag }}"';
        const release: number = steps.findIndex(line => line.includes('gh release create'));
        const docsJob: string = content.slice(content.indexOf('    updateDocs:'));

        // one publish without it is one package moved to `latest` while the other three are not
        for (const line of steps.filter(step => step.includes('npm publish'))) {
            expect(line).toContain(tagged);
        }
        expect(steps.slice(release, release + 7).join('\n')).toContain('--latest=${{ steps.version.outputs.dist_tag == \'latest\' }}');
        // the site is the newest release's, and only once that release is out
        expect(docsJob).toContain('needs: deploy');
        expect(docsJob).toContain('if: needs.deploy.outputs.dist_tag == \'latest\'');
        // a `release-<major>` branch releases like `release` does, from the commit that was merged
        expect(content).toContain('branches: [release, \'release-*\']');
        expect(content).not.toContain('ref: release');
        expect(content.split('ref: ${{ github.event.pull_request.merge_commit_sha }}')).toHaveLength(3);
    });

    it('bumps every manifest, the lockfile and the changelog into a release the checks accept', () => {
        const res: {
            unchanged: boolean,
            versions: Record<string, string>,
            lockVersions: Record<string, string>,
            zibriPeers: Record<string, string>,
            changelog: string,
            changelogTwice: string
        } = inResolverProcess(`
            const { readFileSync } = await import('node:fs');
            const path = await import('node:path');
            const { bumpManifest, bumpLockfile, addChangelogSection } = await import('${pathToFileURL(bumpVersionPath).href}');
            const { published, repoRoot, declaredManifests, declaredVersions, releaseVersion, validateInternalRanges } = await import('${pathToFileURL(releaseVersionPath).href}');
            const current = declaredManifests();
            const names = new Set(Object.keys(current));
            const currentVersion = releaseVersion(declaredVersions(current));
            const texts = published.map(dir => readFileSync(path.join(repoRoot, 'packages', dir, 'package.json'), 'utf8'));
            const lockText = readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8');

            const unchanged = texts.every(text => bumpManifest(text, currentVersion, names) === text)
                && bumpLockfile(lockText, currentVersion, names) === lockText;

            const bumped = Object.fromEntries(texts.map(text => JSON.parse(bumpManifest(text, '9.0.0', names))).map(m => [m.name, m]));
            validateInternalRanges(bumped, releaseVersion(declaredVersions(bumped)));
            const lock = JSON.parse(bumpLockfile(lockText, '9.0.0', names));
            const changelog = addChangelogSection('# Changelog\\n\\nIntro.\\n\\n## 3.0.0\\n\\n- The first one.\\n', '9.0.0');

            console.log(JSON.stringify({
                unchanged,
                versions: declaredVersions(bumped),
                lockVersions: Object.fromEntries(published.map(dir => [dir, lock.packages['packages/' + dir].version])),
                zibriPeers: bumped.zibri.peerDependencies,
                changelog,
                changelogTwice: addChangelogSection(changelog, '9.0.0')
            }));
        `);

        // bumping to the version already declared rewrites nothing, so the files are written the
        // way npm writes them and a bump's diff is the bump
        expect(res.unchanged).toBe(true);
        expect(new Set(Object.values(res.versions))).toStrictEqual(new Set(['9.0.0']));
        // `npm ci` refuses a lockfile whose workspace entries disagree with the manifests
        expect(new Set(Object.values(res.lockVersions))).toStrictEqual(new Set(['9.0.0']));
        expect(res.zibriPeers['zibri-tsx']).toBe('^9.0.0');
        expect(res.zibriPeers['express']).not.toBe('^9.0.0');
        expect(res.changelog).toBe('# Changelog\n\nIntro.\n\n## 9.0.0\n\n## 3.0.0\n\n- The first one.\n');
        expect(res.changelogTwice).toBe(res.changelog);
    });

});

// a version of the HGB taxonomy is published once a year while the repository may not change at all, and a fiscal
// year without one cannot be filed: the check has to run on a schedule, against what the package ships
describe('the check of the E-Bilanz taxonomies', () => {
    const scriptPath: string = path.join(repoRoot, '.github', 'scripts', 'e-bilanz-taxonomy-versions.mjs');

    it('runs every week and on demand, without a push', () => {
        const content: string = workflow('e-bilanz-taxonomies.yml');
        const trigger: string = content.slice(0, content.indexOf('permissions:'));

        expect(trigger).toMatch(/schedule:\n\s+- cron: '[^']+'/);
        expect(trigger).toContain('workflow_dispatch:');
        expect(trigger).not.toContain('push:');
    });

    it('builds the package before reading the versions it ships', () => {
        const job: string | undefined = jobsOf(workflow('e-bilanz-taxonomies.yml'))['check'];
        assert(job != undefined, 'the workflow has no check job');
        const built: number = job.indexOf('npm run build -w zibri\n');
        const checked: number = job.indexOf('node .github/scripts/e-bilanz-taxonomy-versions.mjs');

        expect(built).toBeGreaterThan(-1);
        expect(built).toBeLessThan(checked);
    });

    // the check read the taxonomies from the main entry point after they moved to the one of the bookkeeping plugin,
    // and failed every week until somebody read its log. Reads the build, as the workflow does: CI builds before it
    // tests, and locally this needs `npm run build:cjs -w zibri`
    it('reads the versions shipped from the entry point the built package exports them from', () => {
        const res: { version: string, mandatoryFrom: string }[] = inResolverProcess(`
            const { readShippedTaxonomies } = await import('${pathToFileURL(scriptPath).href}');
            console.log(JSON.stringify(readShippedTaxonomies()));
        `);

        expect(res.map(t => t.version)).toEqual(expect.arrayContaining(['6.9', '6.10']));
        for (const taxonomy of res) {
            expect(taxonomy.mandatoryFrom).toMatch(/^\d{4}-01-01$/);
        }
    });

    it('reads the versions published from the pages of XBRL Deutschland', () => {
        const res: { pages: string[], versions: unknown[] } = inResolverProcess(`
            const { parseTaxonomyPages, parsePublishedVersions } = await import('${pathToFileURL(scriptPath).href}');
            console.log(JSON.stringify({
                pages: parseTaxonomyPages('<a href="https://de.xbrl.org/taxonomien/e-bilanz-taxonomie-6-10/">6.10</a> <a href="https://de.xbrl.org/news/x/">x</a>'),
                versions: parsePublishedVersions('<a href="https://www.xbrl.de/german-gaap-taxonomy-v6.10-2026-04-01.zip">zip</a>')
            }));
        `);

        expect(res).toStrictEqual({
            pages: ['https://de.xbrl.org/taxonomien/e-bilanz-taxonomie-6-10/'],
            versions: [{ version: '6.10', date: '2026-04-01' }]
        });
    });

    it('fails on a version published and not shipped, and on a fiscal year no version shipped applies to', () => {
        const shipped: { version: string, mandatoryFrom: string }[] = [{ version: '6.9', mandatoryFrom: '2026-01-01' }, { version: '6.10', mandatoryFrom: '2027-01-01' }];
        const res: Record<string, string[]> = inResolverProcess(`
            const { findTaxonomyProblems } = await import('${pathToFileURL(scriptPath).href}');
            const shipped = ${JsonUtilities.stringify(shipped)};
            const published = [{ version: '6.9', date: '2025-04-01' }, { version: '6.10', date: '2026-04-01' }, { version: '6.8', date: '2024-04-01' }];
            console.log(JSON.stringify({
                current: findTaxonomyProblems(published, shipped, '2027-06-01'),
                newVersion: findTaxonomyProblems([...published, { version: '7.0', date: '2027-07-01' }], shipped, '2027-07-06'),
                nextYearInOctober: findTaxonomyProblems(published, shipped, '2027-10-04'),
                thisYear: findTaxonomyProblems(published.slice(0, 1), shipped.slice(0, 1), '2027-01-04')
            }));
        `);

        expect(res['current']).toStrictEqual([]);
        expect(res['newVersion']).toHaveLength(1);
        expect(res['newVersion']?.[0]).toContain('7.0');
        expect(res['nextYearInOctober']).toStrictEqual(['The fiscal year 2028 has no version of the HGB taxonomy it needs to be stated in.']);
        // 6.9 is mandatory from 2026, and 2027 needs a version of its own
        expect(res['thisYear']).toStrictEqual(['The fiscal year 2027 has no version of the HGB taxonomy it needs to be stated in.']);
    });
});

// typedoc checks what the entry point exports, and the documentation site in packages/docs-site renders what it read
describe('the docs build', () => {
    const zibriDir: string = path.join(repoRoot, 'packages', 'zibri');

    it('reads the exports with typedoc into the json the site renders, and writes no site of its own', () => {
        const manifest: { scripts: Record<string, string> } = JsonUtilities.parse(readFileSync(path.join(zibriDir, 'package.json'), 'utf8'));
        const typedoc: Record<string, unknown> = JsonUtilities.parse(readFileSync(path.join(zibriDir, 'typedoc.json'), 'utf8'));

        expect(manifest.scripts['build:prod']).toBe('npm run build && typedoc');
        expect(typedoc['json']).toBe('docs/.generated/api.json');
        expect(typedoc['out']).toBeUndefined();
    });
});