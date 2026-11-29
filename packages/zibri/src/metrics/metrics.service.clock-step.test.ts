import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import type { MetricObjectWithValues, MetricValue, Registry } from '@prometheus-io/client';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { resolveLongestBlockInMs } from '../__testing__/resolve-longest-block.function';
import { runApplicationClockAhead } from '../__testing__/run-application-clock-ahead.function';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { inject } from '../di/inject.function';
import { Ms } from '../utilities/ms';
import { PrometheusMetricsService } from './metrics.service';

/**
 * How long the event loop may stand still while the metrics take in a step of the clock.
 */
const MAX_BLOCKED_IN_MS: number = 500;

let server: StartedTestServer | undefined;
let registry: Registry;

beforeAll(async () => {
    server = await startTestServer({
        dataSources: [createInMemoryDataSource({ entities: defaultTestServerEntities, repositories: defaultTestServerRepositories })]
    });
    registry = (inject(ZIBRI_DI_TOKENS.METRICS_SERVICE) as PrometheusMetricsService)['registry'];
}, TestTimeouts.inMemory.start);

afterEach(() => {
    jest.useRealTimers();
});

afterAll(async () => {
    await server?.shutdown();
}, TestTimeouts.inMemory.shutdown);

async function utilizationSummaryCount(): Promise<number> {
    const metric: MetricObjectWithValues<MetricValue<string>> | undefined = await registry.getSingleMetric('nodejs_eventloop_utilization_summary')?.get();
    return metric?.values.find(v => 'metricName' in v && v.metricName === 'nodejs_eventloop_utilization_summary_count')?.value ?? 0;
}

// the summary of the utilization of the event loop moves its window along a period of 12 seconds at a time, for every
// period since it last did: a clock stepped 10 years ahead, as the archive tests run it, blocked the process for seconds
describe('the runtime metrics, once the clock stepped far ahead', () => {
    it('go on measuring without blocking the event loop', async () => {
        const longestBlockInMs: number = await resolveLongestBlockInMs(async () => {
            // further than the archive tests, so that what the step costs shows without coverage slowing the client
            // down as well
            runApplicationClockAhead(100 * 366 * Ms.DAY);
            // the utilization is observed every 100ms
            await new Promise(resolve => setTimeout(resolve, 350));
            await registry.metrics();
        });

        expect(longestBlockInMs).toBeLessThan(MAX_BLOCKED_IN_MS);
        expect(await utilizationSummaryCount()).toBeGreaterThan(0);
    });

    it('answer a scrape right after the step without blocking the event loop', async () => {
        const longestBlockInMs: number = await resolveLongestBlockInMs(async () => {
            runApplicationClockAhead(200 * 366 * Ms.DAY);
            await registry.metrics();
        });

        expect(longestBlockInMs).toBeLessThan(MAX_BLOCKED_IN_MS);
    });
});