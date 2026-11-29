import { execFileSync, execSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';

import { version } from '../../../package.json';
import { BundlePart } from '../../__testing__/bundle-part.model';
import { testFileFolder } from '../../__testing__/constants';
import { DeploymentMeasurement } from '../../__testing__/deployment-measurement.model';
import { DeploymentMeasurementUtilities } from '../../__testing__/deployment-measurements.utilities';
import { DEPLOYMENT_SIZE_LIMITS } from '../../__testing__/deployment-size-limits';
import { emptyWorkDirectory } from '../../__testing__/empty-work-directory.function';
import { EVERY_FEATURE } from '../../__testing__/generated-file-paths';
import { quietly } from '../../__testing__/quietly.function';
import { CPUtilities, FsUtilities } from '../../encapsulation';
import { getPath, Path } from '../../utilities';
import { NewCommand } from './new.command';

/**
 * Whether the Dockerfile "zi new" writes produces an image that actually serves the application.
 *
 * Everything else about the scaffold is checked by reading what the generator wrote. A deployment
 * cannot be checked that way: the questions that matter are whether the install inside the image
 * resolves, whether the build stage produces the file the runtime stage starts, whether the folders
 * the application reads from beside the bundle are in the image, and whether the user it runs as can
 * write the two paths it writes to. Every one of those is a runtime answer, and the failure mode of
 * getting one wrong is a container that restarts forever rather than a file that looks wrong.
 */

const REPOSITORY_ROOT: string = path.join(__dirname, '..', '..', '..', '..', '..');

/**
 * The image the generated Dockerfile builds on, named here as well so that the lock this test hands
 * it is written by the same npm that will read it.
 */
const BASE_IMAGE: string = 'node:24-slim';

const IMAGE_TAG: string = 'zibri-scaffold-deployment-test';
const NETWORK_NAME: string = 'zibri-scaffold-deployment-test';
const DATABASE_CONTAINER: string = 'zibri-scaffold-deployment-db';
const APPLICATION_CONTAINER: string = 'zibri-scaffold-deployment-app';
const READ_ONLY_CONTAINER: string = 'zibri-scaffold-deployment-app-read-only';
const REGISTRY_CONTAINER: string = 'zibri-scaffold-deployment-registry';
const REGISTRY_IMAGE: string = 'verdaccio/verdaccio:6';
const REGISTRY_PORT: number = 4873;

/**
 * The folders of the workspace packages the generated project installs, under `packages`, in the order of a release:
 * each is built before it is published, against the build of those it names. Every package a release publishes but
 * the cli, which the test runs from its source.
 */
const PUBLISHED_FOLDERS: string[] = resolveReleasedFolders().filter(folder => folder !== 'cli');

/**
 * The names of those packages on the registry, which only it holds.
 */
const PUBLISHED_PACKAGES: string[] = PUBLISHED_FOLDERS.map(folder => folder === 'zibri' ? 'zibri' : `zibri-${folder}`);

/**
 * The registry as the machine running this test reaches it, which is where the workspace
 * packages are published and where the generator installs them from.
 */
const REGISTRY_FROM_HOST: string = `http://127.0.0.1:${REGISTRY_PORT}`;

/**
 * The registry as a container on the network reaches it.
 *
 * The distinction is the whole reason the lock is written inside a container: `npm ci` fetches the
 * urls the lock resolved to, and a lock written here would send the image to its own localhost.
 */
const REGISTRY_FROM_NETWORK: string = `http://${REGISTRY_CONTAINER}:${REGISTRY_PORT}`;

/**
 * The version every workspace package carries, which is the one the generator asks the registry for.
 */
const WORKSPACE_VERSION: string = version;

/**
 * How a container publishes the port the application listens on: on a host port docker picks, which no other process
 * on the machine can hold already. A fixed one can, when the system handed it out to a connection of its own.
 */
const PUBLISH_APPLICATION: string = '-p 127.0.0.1::3000';

/**
 * How long the image is given to build.
 *
 * It runs two npm installs and a webpack build, none of which are cached between runs, so this is
 * minutes rather than seconds even on a machine that has the base image already.
 */
const BUILD_TIMEOUT_MS: number = 1_200_000;

const PROBE_TIMEOUT_MS: number = 60_000;

/**
 * How long the application is given to answer its own health check.
 *
 * Longer than the probes above, because the first boot against an empty database builds the whole
 * schema from the entities before it listens. A container that dies rather than starting slowly is
 * noticed straight away and does not wait this out.
 */
const APPLICATION_TIMEOUT_MS: number = 180_000;

/**
 * How long the generated project's own tests are given, compiled by ts-jest from nothing.
 */
const PROJECT_TESTS_TIMEOUT_MS: number = 300_000;

/**
 * How often a condition is asked again. Short, because the time the application takes to answer is
 * measured by it, and the measurement can only be as fine as the asking.
 */
const POLL_INTERVAL_MS: number = 250;

/**
 * What the last recorded deployment measured: the image, the bundle, the pruned dependency tree and
 * the time to the first ready answer. Replaced by a run with `ZIBRI_DEPLOYMENT_UPDATE_BASELINE=1`, on
 * the machine that compares with it; the file is not committed.
 */
const BASELINE_PATH: Path = getPath(__dirname, '..', '..', '__testing__', 'deployment.baseline.json');

const REPORT_PATH: Path = getPath(testFileFolder, 'deployment-report.json');

let workDir: Path;
let appDir: Path;
let containerEnvPath: Path;

/**
 * The host port the application container is published on.
 */
let hostPort: number;

/**
 * When the application container was started, which the time to ready is counted from.
 */
let applicationStartedAtMs: number = 0;

/**
 * How long the application took from its start to its first ready answer.
 */
let timeToReadyMs: number = 0;

/**
 * The folders of the packages a release publishes, in its order, read out of `release-version.mjs` rather than listed
 * here: a list of its own missed `zibri-contract` when `zibri` began to depend on it, and the install found no version.
 * Read in a process of its own, as the script is an ES module.
 * @returns The folders, under `packages`.
 */
function resolveReleasedFolders(): string[] {
    const script: string = pathToFileURL(path.join(REPOSITORY_ROOT, '.github', 'scripts', 'release-version.mjs')).href;
    const output: string = execFileSync(
        process.execPath,
        ['--input-type=module', '--eval', `const { published } = await import('${script}'); console.log(published.join('\\n'));`],
        { cwd: REPOSITORY_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    return output.trim().split('\n');
}

function run(command: string, cwd: string = REPOSITORY_ROOT): string {
    try {
        return execSync(command, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    }
    catch (error) {
        // execSync's own message is the command and its exit status, so a docker build that fails
        // reports that it failed and nothing about why. What the command wrote is the whole answer,
        // and it is captured rather than inherited precisely so it does not arrive as noise earlier
        throw new Error(`${command}\n\n${outputOf(error)}`, { cause: error });
    }
}

/**
 * Builds the generated project's image, whose "npm ci" fetches from the registry the lock names.
 *
 * The lock names the registry by its container name, and a build cannot join the containers'
 * network: docker's current builder refuses any network but the host's. So the build runs on the host's, where the
 * registry's published port is, with that name pointed at it.
 */
function buildImage(): void {
    run(`docker build --network host --add-host ${REGISTRY_CONTAINER}:127.0.0.1 -t ${IMAGE_TAG} .`, appDir);
}

/**
 * What a failed command wrote, from whichever streams it wrote to.
 * @param error - What `execSync` raised.
 * @returns Its output, or an empty string when it produced none.
 */
function outputOf(error: unknown): string {
    if (typeof error !== 'object' || error == undefined) {
        return '';
    }
    const written: string[] = [];
    if ('stdout' in error && error.stdout != undefined) {
        // eslint-disable-next-line typescript/no-base-to-string
        written.push(String(error.stdout));
    }
    if ('stderr' in error && error.stderr != undefined) {
        // eslint-disable-next-line typescript/no-base-to-string
        written.push(String(error.stderr));
    }
    return written.join('');
}

/**
 * What a container has to say for itself, for a failure that has to be read rather than asserted on.
 *
 * `docker logs` writes the container's stderr to this process's stderr, and `run` hands back stdout
 * alone - so an application that died saying exactly why would be reported as one that said nothing
 * and stopped. Merging the two is the difference between a diagnosis and a guess.
 * @param container - The container to ask.
 * @returns Its state and everything it wrote, on both streams.
 */
function containerDiagnostics(container: string): string {
    const state: string = run(`docker inspect -f '{{.State.Status}} (exit code {{.State.ExitCode}})' ${container}`).trim();
    // eslint-disable-next-line sonar/no-nested-template-literals
    return `"${container}" is ${state} and wrote:\n${run(`docker logs ${container} 2>&1`)}`;
}

/**
 * Runs a command whose failure is not interesting, which is what tearing down is made of.
 * @param command - The command to run.
 */
function runQuietly(command: string): void {
    try {
        run(command);
    }
    catch {
        // a container that was never started is nothing to report
    }
}

/**
 * Where the credentials for the throwaway registry are written.
 * @returns The path to the npmrc this run publishes with.
 */
function npmrcPath(): Path {
    return path.join(workDir, 'registry.npmrc') as Path;
}

/**
 * Whether the registry is serving the version of a package that this repository just published.
 * @param packageName - The package to look up.
 * @throws When the registry does not hold it, saying which versions it does hold.
 */
async function assertPublished(packageName: string): Promise<void> {
    const response: Response = await fetch(`${REGISTRY_FROM_HOST}/${packageName}`);
    if (!response.ok) {
        throw new Error(`The registry answered ${response.status} for "${packageName}" after it was published to it.`);
    }

    const metadata: unknown = await response.json();
    const versions: string[] = typeof metadata === 'object' && metadata != undefined && 'versions' in metadata
        && typeof metadata.versions === 'object' && metadata.versions != undefined
        ? Object.keys(metadata.versions)
        : [];

    if (!versions.includes(WORKSPACE_VERSION)) {
        throw new Error(
            `The registry holds "${packageName}" at ${versions.join(', ') || 'no versions at all'},`
            + ` and this repository publishes ${WORKSPACE_VERSION}. A name that resolves to versions`
            + ' nobody here published is the public registry answering instead of the local one.'
        );
    }
}

/**
 * Builds a workspace package and publishes it to the throwaway registry.
 *
 * None of them are on the public registry at this version, and the generated Dockerfile installs before it
 * copies any sources - deliberately, so that a source change reuses the dependency layer. That
 * ordering leaves no way to reach a local file, so the packages are served the way a real consumer
 * gets them instead. It is also the more faithful test: what is exercised is the published shape.
 * @param packageDir - The workspace package to build and publish.
 */
function publishWorkspacePackage(packageDir: string): void {
    const absolutePath: string = path.join(REPOSITORY_ROOT, packageDir);
    run('npm run build', absolutePath);
    // the npmrc is named outright rather than reached through HOME. A test run under "npm" or "npx"
    // inherits npm_config_userconfig and npm_config_cache from whichever npm started it, and those
    // beat anything HOME decides - so npm read the real user's npmrc, found no token for a registry
    // it has never seen, and refused to publish. It asks for credentials whatever the registry on the
    // other end is willing to accept; the one it gets here is a word nothing checks.
    run(
        `npm publish --registry ${REGISTRY_FROM_HOST} --userconfig "${npmrcPath()}"`,
        absolutePath
    );
}

/**
 * Waits for something to become true, and says what was happening when it does not.
 * @param isReady - The condition to poll.
 * @param timeoutMs - How long to poll for.
 * @param describeFailure - What to raise when the time runs out.
 */
async function waitFor(isReady: () => Promise<boolean>, timeoutMs: number, describeFailure: () => string): Promise<void> {
    const deadline: number = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await isReady()) {
            return;
        }
        await new Promise<void>(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error(describeFailure());
}

/**
 * Waits for an application that is alive to say it is ready, which is the moment an orchestrator
 * sends it traffic.
 * @param port - The host port the container is published on.
 */
async function waitForReady(port: number): Promise<void> {
    await waitFor(
        async () => {
            try {
                return (await request('/health/ready', port)).ok;
            }
            catch {
                return false;
            }
        },
        APPLICATION_TIMEOUT_MS,
        () => `The application never said it was ready.\n\n${containerDiagnostics(APPLICATION_CONTAINER)}`
    );
}

/**
 * Asks the running application something over http.
 * @param route - The route to request.
 * @param port - The host port the container is published on.
 * @returns The response.
 */
async function request(route: string, port: number = hostPort): Promise<Response> {
    return await fetch(`http://127.0.0.1:${port}${route}`);
}

/**
 * Gets the host port docker published the application of a container on.
 * @param container - The container, started with {@link PUBLISH_APPLICATION}.
 * @returns The port.
 */
function getHostPort(container: string): number {
    // "127.0.0.1:32768"
    return Number(run(`docker port ${container} 3000/tcp`).trim()
        .split(':')
        .at(-1));
}

/**
 * Waits for an application container to answer its own health check.
 * @param container - The container the application runs in.
 * @param port - The host port the container is published on.
 */
async function waitForApplication(container: string, port: number): Promise<void> {
    await waitFor(
        async () => {
            // a container that has stopped is never going to answer, and waiting out the timeout
            // to say so turns a crash into three minutes of nothing followed by the same report
            const status: string = run(`docker inspect -f '{{.State.Status}}' ${container}`).trim();
            if (status !== 'running') {
                throw new Error(
                    `The application stopped before it answered.\n\n${containerDiagnostics(container)}`
                );
            }
            try {
                return (await request('/health/live', port)).ok;
            }
            catch {
                return false;
            }
        },
        APPLICATION_TIMEOUT_MS,
        () => 'The application never answered its own health check.\n\n'
            + `${containerDiagnostics(container)}\n\n`
            // the application connects to the database before it listens, so a database that
            // never became usable looks from the outside exactly like an application that hung
            + containerDiagnostics(DATABASE_CONTAINER)
    );
}

/**
 * Starts the registry the workspace packages are served from, and waits for it to answer.
 *
 * Its storage stays inside the container, so every run starts from an empty registry and the publish
 * below cannot collide with a version it already holds.
 */
async function startRegistry(): Promise<void> {
    const configPath: Path = path.join(workDir, 'verdaccio.yaml') as Path;
    await FsUtilities.createFile(configPath, [
        'storage: /verdaccio/storage',
        'uplinks:',
        '    npmjs:',
        '        url: https://registry.npmjs.org/',
        'packages:',
        // the ones that are only here. Named before the catch-all and without an uplink, so that a
        // name which also exists publicly resolves to what this run published rather than to npm
        ...PUBLISHED_PACKAGES.flatMap(name => [`    '${name}':`, '        access: $all', '        publish: $all']),
        // everything else is proxied, which is what makes this a registry the whole install can go
        // through rather than one holding the framework and nothing it depends on
        '    \'**\':',
        '        access: $all',
        '        proxy: npmjs',
        'log:',
        '    type: stdout',
        '    format: pretty',
        '    level: warn'
    ]);

    // not called ".npmrc": a file by that name beside the generated project would be picked up as
    // project config by every npm run from here, including the ones inside the image
    await FsUtilities.createFile(npmrcPath(), [
        `registry=${REGISTRY_FROM_HOST}/`,
        `//127.0.0.1:${REGISTRY_PORT}/:_authToken=anonymous`
    ]);

    run(
        `docker run -d --name ${REGISTRY_CONTAINER} --network ${NETWORK_NAME}`
        + ` -p ${REGISTRY_PORT}:${REGISTRY_PORT} -v "${configPath}":/verdaccio/conf/config.yaml`
        + ` ${REGISTRY_IMAGE}`
    );

    await waitFor(
        async () => {
            try {
                return (await fetch(`${REGISTRY_FROM_HOST}/-/ping`)).ok;
            }
            catch {
                return false;
            }
        },
        PROBE_TIMEOUT_MS,
        () => `The registry never came up.\n\n${containerDiagnostics(REGISTRY_CONTAINER)}`
    );
}

describe('NewCommand (the generated Dockerfile, built and run)', () => {

    beforeAll(async () => {
        workDir = await emptyWorkDirectory('new-command-docker');
        CPUtilities['cwd'] = workDir;

        // the installs the generator runs, still run and no longer narrated. `exec` inherits the
        // parent's streams, which is npm's whole progress output ahead of anything this test has to
        // say - and it ends a failure by exiting the process, which would take the runner with it.
        //
        // The registry is named on the command rather than left to npm_config_registry, because a
        // suite started through "npm" or "npx" inherits that npm's own config in the environment and
        // there is no arranging to win from outside. A flag is the one place nothing else outranks.
        // eslint-disable-next-line typescript/require-await
        jest.spyOn(CPUtilities, 'exec').mockImplementation(async (command: string) => {
            const pointedAtTheRegistry: string = command.replace(
                /\bnpm i\b/,
                `npm i --registry ${REGISTRY_FROM_HOST} --userconfig "${npmrcPath()}"`
            );
            run(pointedAtTheRegistry, CPUtilities['cwd'] ?? REPOSITORY_ROOT);
        });

        // whatever a run that was interrupted left behind. Docker refuses to start a container under
        // a name that is already taken, so without this one killed run makes every later one fail.
        runQuietly(`docker rm -f ${APPLICATION_CONTAINER}`);
        runQuietly(`docker rm -f ${READ_ONLY_CONTAINER}`);
        runQuietly(`docker rm -f ${DATABASE_CONTAINER}`);
        runQuietly(`docker rm -f ${REGISTRY_CONTAINER}`);
        runQuietly(`docker network create ${NETWORK_NAME}`);
        await startRegistry();

        for (const folder of PUBLISHED_FOLDERS) {
            publishWorkspacePackage(path.join('packages', folder));
        }

        // asked of the registry rather than assumed from the publish exiting zero. The install below
        // reports a version it cannot find as "no matching version", which reads identically whether
        // the registry never received the package or whether the request went somewhere else
        // entirely - and those want opposite fixes.
        for (const name of PUBLISHED_PACKAGES) {
            await assertPublished(name);
        }

        // ZIBRI_CLI_LOCAL_DEV is deliberately not set: the generator is asked for the same project it
        // writes for anybody else, one that depends on the framework by name. What makes that
        // resolvable is the registry above rather than a path back into this repository.
        await quietly(async () => new NewCommand().start(['n', 'api', 'none', 'isLoggedIn', EVERY_FEATURE]));
        appDir = path.join(workDir, 'api') as Path;

        // the lock the generator just wrote resolves to "127.0.0.1", which inside the image is the
        // image. It is thrown away and written again from within the network, where the registry has
        // a name - "npm ci" fetches the urls a lock resolved to, so those urls decide whether the
        // build can reach anything at all. node_modules goes with it: npm reuses what is already
        // there, and none of it was fetched from where the image will look.
        await FsUtilities.rm(path.join(appDir, 'package-lock.json') as Path);
        await FsUtilities.rm(path.join(appDir, 'node_modules') as Path);
        run(
            `docker run --rm --user ${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`
            + ` --network ${NETWORK_NAME} -e HOME=/tmp -e npm_config_registry=${REGISTRY_FROM_NETWORK}`
            + ` -v "${appDir}":/app -w /app ${BASE_IMAGE} npm install`
        );

        buildImage();

        run(
            `docker run -d --name ${DATABASE_CONTAINER} --network ${NETWORK_NAME}`
            + ' -e POSTGRES_PASSWORD=postgres -e POSTGRES_USER=postgres -e POSTGRES_DB=db postgres:17.6'
        );
        await waitFor(
            // eslint-disable-next-line typescript/require-await
            async () => {
                try {
                    run(`docker exec ${DATABASE_CONTAINER} pg_isready -U postgres -d db`);
                    return true;
                }
                catch {
                    return false;
                }
            },
            PROBE_TIMEOUT_MS,
            () => 'The database container never became ready.'
        );

        // the environment the generator wrote for this project, with what is about where it runs
        // pointed at the container network instead of at localhost
        const generatedEnv: string = await FsUtilities.readFile(path.join(appDir, '.env') as Path);
        const networkEnv: string = generatedEnv.replace(/^DB_HOST=.*$/m, `DB_HOST=${DATABASE_CONTAINER}`);

        // what a developer does before the first release: start the application once in development,
        // which records the version in "versions", and build again from that folder. A production
        // application only reads the record, so an image built from the empty folder "zi new"
        // writes refuses to start. The image stands in for "npm start" here, with the project's own
        // folder mounted, as the user owning it, so the record lands where it would be committed
        const developmentEnvPath: Path = path.join(workDir, 'development.env') as Path;
        await FsUtilities.createFile(developmentEnvPath, networkEnv);
        run(
            `docker run -d --name ${APPLICATION_CONTAINER} --network ${NETWORK_NAME}`
            + ` --user ${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0} --tmpfs /app/.zibri`
            + ` -v "${path.join(appDir, 'versions')}":/app/versions`
            + ` --env-file "${developmentEnvPath}" ${PUBLISH_APPLICATION} ${IMAGE_TAG}`
        );
        await waitForApplication(APPLICATION_CONTAINER, getHostPort(APPLICATION_CONTAINER));
        run(`docker rm -f ${APPLICATION_CONTAINER}`);
        // a fresh database again, so the production start below is a first boot, as the measurement
        // at the end reports it
        run(
            `docker exec ${DATABASE_CONTAINER} psql -U postgres -d postgres`
            + ' -c "DROP DATABASE db WITH (FORCE)" -c "CREATE DATABASE db"'
        );
        buildImage();

        // what makes it a deployment: production, which starts only with a mail server named. Nothing
        // has to listen there, since a mail server is reached only when a mail is sent. Everything else
        // is what "zi new" already decided, which is the point: a deployment sets these and nothing else.
        containerEnvPath = path.join(workDir, 'container.env') as Path;
        await FsUtilities.createFile(
            containerEnvPath,
            networkEnv
                .replace(/^ENVIRONMENT=.*$/m, 'ENVIRONMENT=production')
                .replace(/^SMTP_HOST=.*$/m, 'SMTP_HOST=mail.example.com')
                .replace(/^SMTP_PORT=.*$/m, 'SMTP_PORT=587')
        );

        applicationStartedAtMs = Date.now();
        run(
            `docker run -d --name ${APPLICATION_CONTAINER} --network ${NETWORK_NAME}`
            + ` --env-file "${containerEnvPath}" ${PUBLISH_APPLICATION} ${IMAGE_TAG}`
        );
        hostPort = getHostPort(APPLICATION_CONTAINER);

        await waitForApplication(APPLICATION_CONTAINER, hostPort);
        await waitForReady(hostPort);
        timeToReadyMs = Date.now() - applicationStartedAtMs;
    }, BUILD_TIMEOUT_MS);

    afterAll(() => {
        CPUtilities['cwd'] = undefined;
        delete process.env['npm_config_registry'];
        jest.restoreAllMocks();

        runQuietly(`docker rm -f ${APPLICATION_CONTAINER}`);
        runQuietly(`docker rm -f ${READ_ONLY_CONTAINER}`);
        runQuietly(`docker rm -f ${DATABASE_CONTAINER}`);
        runQuietly(`docker rm -f ${REGISTRY_CONTAINER}`);
        runQuietly(`docker network rm ${NETWORK_NAME}`);
        runQuietly(`docker rmi ${IMAGE_TAG}`);

        // the generated project is deliberately left where it is. Everything this test asks about is
        // a question you answer by reading what was built - the manifest, the lock, the image - and a
        // run that removed all of it on the way out is one whose failure can only be guessed at. The
        // next run clears the directory before it starts, so nothing accumulates.
    }, BUILD_TIMEOUT_MS);

    it('serves the application it was built from', async () => {
        const response: Response = await request('/');

        expect(response.status).toBe(200);
        // the home page the generator writes, rendered by the templates the build copied into the
        // bundle. A 200 here is the whole read path: the asset folder, the compiled tsx and the
        // translations are all read from inside "dist", and all three would be missing together
        expect(await response.text()).toContain('<html');
    });

    it('answers both halves of its own health check', async () => {
        const live: Response = await request('/health/live');
        const ready: Response = await request('/health/ready');

        expect(live.status).toBe(200);
        expect(ready.status).toBe(200);
        // the same two routes the Dockerfile's HEALTHCHECK and an orchestrator poll. A generated
        // project that renamed one of them and left the Dockerfile alone would restart forever
        expect(await ready.json()).toEqual({ status: 'ok' });
    });

    it('brought the version history the application refuses to start without', () => {
        const listed: string = run(`docker exec ${APPLICATION_CONTAINER} ls /app`);

        // the application boots only when this folder is there, so reaching this test at all is most
        // of the assertion. It is named anyway, because the failure it guards against is somebody
        // dropping the COPY line and reading the green suite as permission
        expect(listed).toContain('versions');
        expect(run(`docker exec ${APPLICATION_CONTAINER} ls /app/versions`)).toContain('.json');
    });

    it('runs as a user that owns only what it writes', () => {
        // the one path written while the application runs. Everything else under /app stays owned by
        // root, so an image that is compromised cannot rewrite the bundle it is running, nor the
        // version record it is checked against
        expect(run(`docker exec ${APPLICATION_CONTAINER} id -un`).trim()).toBe('node');
        expect(run(`docker exec ${APPLICATION_CONTAINER} stat -c %U /app/.zibri`).trim()).toBe('node');
        expect(run(`docker exec ${APPLICATION_CONTAINER} stat -c %U /app/versions`).trim()).toBe('root');
        expect(run(`docker exec ${APPLICATION_CONTAINER} stat -c %U /app/dist`).trim()).toBe('root');
        expect(run(`docker exec ${APPLICATION_CONTAINER} stat -c %U /app/node_modules`).trim()).toBe('root');
    });

    describe('on a read-only filesystem, with a writable ".zibri"', () => {
        afterAll(() => {
            runQuietly(`docker rm -f ${READ_ONLY_CONTAINER}`);
        });

        it('serves once its versions record holds the version it runs', async () => {
            // the image's own "versions", built from the folder development recorded the release in
            run(
                `docker run -d --name ${READ_ONLY_CONTAINER} --network ${NETWORK_NAME}`
                + ' --read-only --tmpfs /app/.zibri'
                + ` --env-file "${containerEnvPath}" ${PUBLISH_APPLICATION} ${IMAGE_TAG}`
            );
            const readOnlyHostPort: number = getHostPort(READ_ONLY_CONTAINER);
            await waitForApplication(READ_ONLY_CONTAINER, readOnlyHostPort);

            expect((await request('/', readOnlyHostPort)).status).toBe(200);
        }, APPLICATION_TIMEOUT_MS);

        it('stops at startup when its versions record lacks the version it runs', async () => {
            runQuietly(`docker rm -f ${READ_ONLY_CONTAINER}`);
            // "versions" as "zi new" wrote it, before anything was recorded: an image built without
            // starting the application in development first
            const unrecordedVersions: Path = path.join(workDir, 'unrecorded-versions') as Path;
            await FsUtilities.mkdir(unrecordedVersions);
            run(
                `docker run -d --name ${READ_ONLY_CONTAINER} --network ${NETWORK_NAME}`
                + ` --read-only --tmpfs /app/.zibri -v "${unrecordedVersions}":/app/versions:ro`
                + ` --env-file "${containerEnvPath}" ${PUBLISH_APPLICATION} ${IMAGE_TAG}`
            );
            await waitFor(
                // eslint-disable-next-line typescript/require-await
                async () => run(`docker inspect -f '{{.State.Status}}' ${READ_ONLY_CONTAINER}`).trim() !== 'running',
                APPLICATION_TIMEOUT_MS,
                () => `The application kept running.\n\n${containerDiagnostics(READ_ONLY_CONTAINER)}`
            );

            // refused before anything is written, saying how to record it
            expect(containerDiagnostics(READ_ONLY_CONTAINER)).toContain('does not record it as the latest');
            expect(containerDiagnostics(READ_ONLY_CONTAINER)).not.toContain('EROFS');
        }, APPLICATION_TIMEOUT_MS);
    });

    // what a deployment weighs and how long it takes to answer, read off the image and the
    // container that were just built and started. Reported against this machine's baseline; only the
    // sizes are held to a limit, since the image grows with its base image and the time is the machine's
    // as much as the framework's
    it('reports what it weighs and how long it takes to answer, and holds its sizes to their limits', async () => {
        const bytesOf: (command: string) => number = command => Number.parseInt(run(command).trim()
            .split(/\s/)[0] ?? '', 10);
        const measurements: DeploymentMeasurement[] = [
            { name: 'image', value: bytesOf(`docker image inspect -f '{{.Size}}' ${IMAGE_TAG}`), unit: 'bytes' },
            { name: 'bundle', value: bytesOf(`docker exec ${APPLICATION_CONTAINER} stat -c %s /app/dist/bundle.js`), unit: 'bytes' },
            { name: 'dist, assets included', value: bytesOf(`docker exec ${APPLICATION_CONTAINER} du -sb /app/dist`), unit: 'bytes' },
            { name: 'node_modules, pruned', value: bytesOf(`docker exec ${APPLICATION_CONTAINER} du -sb /app/node_modules`), unit: 'bytes' },
            { name: 'time to ready, first boot', value: timeToReadyMs, unit: 'ms' }
        ];

        const report: string = await DeploymentMeasurementUtilities.resolveReport(
            measurements,
            REPORT_PATH,
            BASELINE_PATH,
            process.env['ZIBRI_DEPLOYMENT_UPDATE_BASELINE'] === '1'
        );
        // what the bundle is made of, by the map the image carries beside it: printed with the report, and named by a
        // bundle over its limit, so that a growth says where it is
        const bundlePath: Path = getPath(workDir, 'bundle.js');
        const bundleMapPath: Path = getPath(workDir, 'bundle.js.map');
        run(`docker cp ${APPLICATION_CONTAINER}:/app/dist/bundle.js "${bundlePath}"`);
        run(`docker cp ${APPLICATION_CONTAINER}:/app/dist/bundle.js.map "${bundleMapPath}"`);
        const parts: BundlePart[] = DeploymentMeasurementUtilities.resolveBundleParts(
            await FsUtilities.readFile(bundlePath),
            await FsUtilities.readFile(bundleMapPath)
        );
        const largest: string = parts.slice(0, 12).map(part => `${part.name} ${(part.bytes / 1000).toFixed(0)} KB`)
            .join(', ');
        process.stdout.write(`\n${report}\n\nthe largest parts of the bundle: ${largest}\n\n`);

        expect(measurements.every(measurement => Number.isFinite(measurement.value) && measurement.value > 0)).toBe(true);
        // a limit whose measurement is gone or renamed counts as exceeded, so it cannot stop holding unseen
        const exceeded: string[] = Object.entries(DEPLOYMENT_SIZE_LIMITS)
            .filter(([name, limit]) => !((measurements.find(measurement => measurement.name === name)?.value ?? Infinity) <= limit))
            .map(([name, limit]) => `${name}: ${measurements.find(measurement => measurement.name === name)?.value} bytes, limit ${limit}`
                + (name === 'bundle' ? `. Its largest parts: ${largest}` : ''));
        expect(exceeded).toStrictEqual([]);
    });

    // the image's own command, started with a variable the application cannot run without left
    // empty: the first thing it does is throw from src/env.ts, before anything listens or connects.
    // The map it reads holds the file and line of every frame and not the sources, which only an
    // editor opens and which weigh twice what the rest of dist does
    it('names the source file and line in a stack trace', () => {
        const output: string = run(
            `docker run --rm --env-file "${containerEnvPath}" -e ENVIRONMENT= ${IMAGE_TAG} 2>&1 || true`
        );

        expect(output).toContain('The environment variable "ENVIRONMENT" is not set.');
        // node prints the file url the map holds as a path
        expect(output).toMatch(/at resolveEnv \(\/app\/src\/env\.ts:\d+:\d+\)/);
        // the stylesheet's entry and the stylesheet get a map of a few kilobytes each beside the bundle's
        expect(run(`docker exec ${APPLICATION_CONTAINER} find /app/dist -name '*.map'`)).toContain('/app/dist/bundle.js.map');
        expect(run(`docker exec ${APPLICATION_CONTAINER} grep -rl sourcesContent /app/dist --include='*.map' || true`).trim()).toBe('');
    });

    // a frame of zibri is the bundle's too, mapped through the map zibri ships beside its build to the source it
    // ships: a master key too short for its strategy throws from zibri while the application starts, once it read
    // the keys from the database
    it('names the source file and line of zibri in a stack trace', () => {
        const output: string = run(
            `docker run --rm --network ${NETWORK_NAME} --env-file "${containerEnvPath}" -e MASTER_KEY=AAAA ${IMAGE_TAG} 2>&1 || true`
        );

        expect(output).toContain('needs to be 32 bytes long');
        expect(output).toMatch(/\(\/app\/node_modules\/zibri\/src\/auth\/encryption\/strategies\/aes-gcm\.encryption-strategy\.ts:\d+:\d+\)/);
    });

    it('leaves the secrets it was generated with out of the image', () => {
        // ".env" holds the secrets this project runs on and ".dockerignore" keeps it out of the build
        // context. An image carrying one is a set of credentials handed to everyone it is pushed to.
        expect(run(`docker exec ${APPLICATION_CONTAINER} ls -a /app`)).not.toContain('.env');
    });

    it('passes the tests it was generated with, installed the way a consumer installs it', async () => {
        const lock: string = await FsUtilities.readFile(getPath(appDir, 'package-lock.json'));
        // inside the base image, on the node_modules the registry install above wrote. The heavy suite
        // that runs these tests otherwise installs the harness as a `file:` link into this repository,
        // where every optional peer resolves through the workspace - so a harness that cannot load
        // without one passed there and failed every generated project
        const output: string = run(
            `docker run --rm --user ${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`
            + ` -e HOME=/tmp -v "${appDir}":/app -w /app ${BASE_IMAGE} npm test 2>&1`
        );

        // the precondition that makes the run mean something: npm installs no optional peer, and the
        // generated test runs on the in-memory data source, which needs no container
        expect(lock).not.toContain('"node_modules/testcontainers"');
        expect(output).toMatch(/Tests:\s+\d+ passed, \d+ total/);
    }, PROJECT_TESTS_TIMEOUT_MS);
});