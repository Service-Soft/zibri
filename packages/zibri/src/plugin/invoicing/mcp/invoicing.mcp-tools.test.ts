import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { addTestMember, type TestMember } from '../../../__testing__/add-test-member.function';
import { callMcp, type McpTestAnswer } from '../../../__testing__/call-mcp.function';
import { TestTimeouts } from '../../../__testing__/constants';
import { JwtUser } from '../../../__testing__/mocks/entities/jwt-user.entity';
import { Roles } from '../../../__testing__/mocks/entities/roles.enum';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders, rolesAndPermissionsProviders, type TestServerRole } from '../../../__testing__/test-server/providers';
import { type StartedTestServer, startTestServer } from '../../../__testing__/test-server/start-test-server.function';
import { ApiKeyAuthStrategy } from '../../../auth/strategies/api-key/api-key.auth-strategy';
import { ApiKey } from '../../../auth/strategies/api-key/api-key.model';
import { JwtAuthStrategy } from '../../../auth/strategies/jwt/jwt.auth-strategy';
import { type UserServiceInterface } from '../../../auth/user/user-service.interface';
import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { RateLimitStoreFailurePolicy } from '../../../rate-limiting/limiter/rate-limiter-config.model';
import { Controller } from '../../../routing/decorators/controller.decorator';
import { type OmitStrict } from '../../../types/omit-strict.type';
import { BigNumber } from '../../../utilities/number.utilities';
import { UUIDUtilities } from '../../../utilities/uuid.utilities';
import { McpController } from '../../mcp/mcp.controller';
import { ZibriMcpPlugin } from '../../mcp/mcp.plugin';
import { invoiceListTestEntities, invoiceListTestProviders, recordTestPayment } from '../invoicing.invoices.cases';
import { ZibriInvoicingPlugin } from '../invoicing.plugin';
import { Invoice } from '../models/invoice.model';
import { ZibriInvoicingPermissions } from '../models/zibri-invoicing-permissions.model';
import { provideInvoicingMcpTools } from './invoicing.mcp-tools';

@Controller('/mcp', { versions: 'all', allowOrphan: true })
class AppMcpController extends McpController {}

const ASSISTANT_ROLE: string = 'assistant';

const roles: TestServerRole[] = [
    { name: Roles.USER, level: 'platform', permissions: [], description: undefined },
    { name: ASSISTANT_ROLE, level: 'tenant', permissions: [ZibriInvoicingPermissions.INVOICING_INVOICES_READ], description: undefined }
];

let server: StartedTestServer | undefined;
let baseUrl: string = '';
const tenantId: string = UUIDUtilities.generate();
let assistant: TestMember;

beforeAll(async () => {
    server = await startTestServer({
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, ApiKey, ...invoiceListTestEntities],
                repositories: defaultTestServerRepositories
            })
        ],
        authStrategies: [JwtAuthStrategy, ApiKeyAuthStrategy],
        controllers: [AppMcpController],
        plugins: [
            new ZibriInvoicingPlugin(),
            new ZibriMcpPlugin({
                allowedOrigins: [],
                rateLimit: { maxRequests: 1000, windowInMs: 60_000, onStoreFailure: RateLimitStoreFailurePolicy.REJECT },
                instructions: undefined
            })
        ],
        providers: [
            ...defaultTestServerProviders,
            ...rolesAndPermissionsProviders({ permissions: Object.values(ZibriInvoicingPermissions), platformPermissions: [] }, roles),
            ...invoiceListTestProviders,
            ...provideInvoicingMcpTools()
        ]
    });
    baseUrl = await server.start();
    const userService: UserServiceInterface = inject(ZIBRI_DI_TOKENS.USER_SERVICE);
    if (userService.createServiceAccount == undefined) {
        throw new Error('The user service of the test server creates service accounts.');
    }
    assistant = await addTestMember(await userService.createServiceAccount(JwtUser, { name: 'assistant', roles: [Roles.USER] }, undefined), tenantId, ASSISTANT_ROLE);
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await server?.shutdown();
}, TestTimeouts.inMemory.shutdown);

async function callTool(name: string, args: object): Promise<McpTestAnswer> {
    return await callMcp(baseUrl, assistant.headers, 'tools/call', { name, arguments: args });
}

/**
 * Issues an invoice of 1,000.00 EUR before tax, at 19 %, to a person.
 * @param number - Its number.
 * @returns The invoice.
 */
async function issueInvoice(number: string): Promise<Invoice> {
    return await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(tenantId, async () => await inject<Repository<Invoice, OmitStrict<Invoice, 'id' | 'tenantId'>>>(
        repositoryTokenFor(Invoice)
    ).create({
        number,
        currency: 'EUR',
        items: [{ name: 'Consulting', amount: 1, amountUnit: { code: 'HUR', displayName: 'Hours' }, vat: { categoryCode: 'S', rate: 19 }, price: 1000 }],
        date: new Date('2026-03-01T00:00:00.000Z'),
        performanceDate: new Date('2026-03-01T00:00:00.000Z'),
        dueDate: new Date('2026-03-15T00:00:00.000Z'),
        customerAddressData: {
            formOfAddress: 'Mr',
            firstName: 'Max',
            lastName: 'Mustermann',
            email: 'max@example.com',
            phone: '0123 456789',
            street: 'Great Street',
            number: '42',
            postcode: '12345',
            city: 'Great City',
            company: false,
            countryId: 'DE'
        },
        textBeforeItems: [],
        textAfterItems: [],
        issuedAt: new Date()
    }));
}

describe('the MCP tools of the invoicing plugin', () => {
    it('list the tools of the invoices to the assistant', async () => {
        const listed: McpTestAnswer = await callMcp(baseUrl, assistant.headers, 'tools/list');

        expect(listed.tools?.map(tool => tool.name)).toEqual(['invoicing.invoices.find', 'invoicing.invoices.get']);
    });

    it('find and read the invoices, with no more of the customer than the name', async () => {
        const invoice: Invoice = await issueInvoice('2026-MUSTER-0001');
        recordTestPayment(invoice.id, new BigNumber('500'));

        const found: McpTestAnswer = await callTool('invoicing.invoices.find', { search: 'MUSTER', open: true });
        const read: McpTestAnswer = await callTool('invoicing.invoices.get', { invoiceId: invoice.id });

        const expected: Record<string, unknown> = {
            id: invoice.id,
            number: '2026-MUSTER-0001',
            type: 'INVOICE',
            selfBilled: false,
            issued: true,
            date: '2026-03-01T00:00:00.000Z',
            dueDate: '2026-03-15T00:00:00.000Z',
            currency: 'EUR',
            customerName: 'Max Mustermann',
            totalBeforeTax: '1000',
            total: '1190',
            paid: '500',
            open: '690',
            paymentStatus: 'PARTLY_PAID'
        };
        expect(found.structuredContent).toEqual({ invoices: [expected], total: 1 });
        expect(read.structuredContent).toEqual(expected);
    });
});