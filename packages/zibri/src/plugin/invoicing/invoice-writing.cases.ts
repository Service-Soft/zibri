import { RecordingEmailTransport, createInMemoryDataSource } from 'zibri-testing';

import { compileTsxTemplate } from '../../__testing__/compile-tsx-template.function';
import { JwtUser } from '../../__testing__/mocks/entities/jwt-user.entity';
import { MemberRoles } from '../../__testing__/mocks/entities/member-roles.enum';
import { Roles } from '../../__testing__/mocks/entities/roles.enum';
import { TestTenant } from '../../__testing__/mocks/entities/test-tenant.entity';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../__testing__/test-server/create-test-data-source.function';
import { DefaultTestServerMembershipRepository } from '../../__testing__/test-server/membership-repository';
import { defaultTestServerProviders, rolesAndPermissionsProviders, TestServerRole } from '../../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../../__testing__/test-server/start-test-server.function';
import { type AuthServiceInterface } from '../../auth/auth-service.interface';
import { type Permission } from '../../auth/roles/permission.type';
import { ApiKeyAuthStrategy } from '../../auth/strategies/api-key/api-key.auth-strategy';
import { ApiKey } from '../../auth/strategies/api-key/api-key.model';
import { CreatedApiKey } from '../../auth/strategies/api-key/created-api-key.model';
import { JwtAuthStrategy } from '../../auth/strategies/jwt/jwt.auth-strategy';
import { Repository } from '../../data-source/repository/repository';
import { repositoryTokenFor } from '../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { inject } from '../../di/inject.function';
import { defineProvider, type DiProvider } from '../../di/models/di-provider.model';
import { type EmailConfigInput } from '../../email/models/email-config.model';
import { type Email } from '../../email/models/email.model';
import { type BaseEntity } from '../../entity/base-entity.model';
import { ConflictError } from '../../error-handling/errors/conflict.error';
import { NotFoundError } from '../../error-handling/errors/not-found.error';
import { $ts } from '../../localization/translate.function';
import { type TenantServiceInterface } from '../../tenancy/tenant-service.interface';
import { type Newable } from '../../types/newable.type';
import { FsUtilities } from '../../utilities/fs.utilities';
import { UUIDUtilities } from '../../utilities/uuid.utilities';
import { InvoiceDocumentsFileStore, invoiceArchiveTestEntities, invoiceArchiveTestOptions, invoiceArchiveTestProviders, invoiceDocumentsFolder } from './invoicing.archive.cases';
import { ZibriInvoicingPlugin } from './invoicing.plugin';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from './invoicing.tokens';
import { type InvoiceAddress } from './models/invoice-address.model';
import { type InvoiceEmailTemplate } from './models/invoice-email-template.model';
import { ZibriInvoicingPermissions, ZibriInvoicingPlatformPermissions } from './models/zibri-invoicing-permissions.model';
import { type InvoiceRecipientServiceInterface } from './services/invoice-recipient-service.interface';

// a server writing invoices, as an application runs one, with the customers of the application as recipients and the
// mails recorded, for the tests of the routes writing invoices

/**
 * The customer the application has.
 */
export const CUSTOMER_ID: string = 'great-company';

/**
 * A customer of the application without an email, so that nothing can be mailed to them.
 */
export const CUSTOMER_WITHOUT_EMAIL_ID: string = 'quiet-company';

/**
 * The address of the customers.
 */
export const ADDRESS: InvoiceAddress = {
    company: true,
    companyName: 'Great Company',
    formOfAddress: '',
    firstName: '',
    lastName: '',
    street: 'Great Street',
    number: '42',
    postcode: '12345',
    city: 'Great City',
    countryId: 'DE',
    email: 'info@great-company.com'
};

/**
 * The customers of the application, as the recipients of its invoices.
 */
class CustomerRecipientService implements InvoiceRecipientServiceInterface {
    // eslint-disable-next-line typescript/require-await
    async resolveInvoiceAddress(recipientId: string): Promise<InvoiceAddress> {
        if (recipientId !== CUSTOMER_ID && recipientId !== CUSTOMER_WITHOUT_EMAIL_ID) {
            throw new NotFoundError($ts`Could not find the customer "${recipientId}".`);
        }
        return { ...ADDRESS };
    }

    // eslint-disable-next-line typescript/require-await
    async resolveEmailRecipients(recipientId: string): Promise<string[]> {
        if (recipientId === CUSTOMER_WITHOUT_EMAIL_ID) {
            throw new ConflictError($ts`The customer "${recipientId}" has no email.`);
        }
        if (recipientId !== CUSTOMER_ID) {
            throw new NotFoundError($ts`Could not find the customer "${recipientId}".`);
        }
        return ['billing@great-company.com'];
    }

    // eslint-disable-next-line typescript/require-await
    async resolveFolderName(recipientId: string): Promise<string> {
        // a name of the application, with a slash that ends no folder
        return `Great/Company (${recipientId})`;
    }
}

/**
 * A member of a tenant calling with an API key.
 */
export type InvoicingCaller = {
    /**
     * The tenant.
     */
    tenantId: string,
    /**
     * The API key.
     */
    key: string
};

/**
 * What a route answered.
 */
export type InvoicingAnswer<T> = {
    /**
     * The status.
     */
    status: number,
    /**
     * The json.
     */
    body: T
};

const PERMISSIONS: Permission[] = Object.values(ZibriInvoicingPermissions);

const roles: TestServerRole[] = [
    { name: Roles.USER, level: 'platform', permissions: [], description: undefined },
    { name: MemberRoles.USER, level: 'tenant', permissions: [ZibriInvoicingPermissions.INVOICING_INVOICES_READ], description: undefined },
    { name: MemberRoles.ADMIN, level: 'tenant', permissions: PERMISSIONS, description: undefined }
];

/**
 * The mails the server sent.
 */
export const invoiceWritingTransport: RecordingEmailTransport = new RecordingEmailTransport();

let baseUrl: string = '';

/**
 * Starts the server, with the invoicing plugin archiving the invoices and mailing them.
 * @param controllers - The controllers of the invoices.
 * @param entities - The entities besides those of the invoices and their archive.
 * @param providers - The providers besides those of the invoices.
 * @returns The server.
 */
export async function startInvoiceWritingServer(
    controllers: Newable<unknown>[],
    entities: Newable<BaseEntity>[],
    providers: DiProvider<unknown>[] = []
): Promise<StartedTestServer> {
    const server: StartedTestServer = await startTestServer({
        fileStores: [InvoiceDocumentsFileStore],
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, ApiKey, TestTenant, ...invoiceArchiveTestEntities, ...entities],
                repositories: defaultTestServerRepositories
            })
        ],
        authStrategies: [JwtAuthStrategy, ApiKeyAuthStrategy],
        controllers,
        plugins: [new ZibriInvoicingPlugin()],
        providers: [
            ...defaultTestServerProviders,
            ...invoiceArchiveTestProviders.filter(p => p.token !== ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT),
            defineProvider({
                token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT,
                useValue: {
                    ...invoiceArchiveTestOptions,
                    email: { bcc: ['books@example-company.com'], replyTo: 'info@example-company.com' }
                }
            }),
            defineProvider({ token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE, useValue: new CustomerRecipientService() }),
            defineProvider({
                token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_EMAIL_TEMPLATE,
                useValue: compileTsxTemplate<InvoiceEmailTemplate>(
                    'export const Email = ({ invoice, company }) => <p>{invoice.number} of {company.name}</p>;'
                )
            }),
            defineProvider({
                token: ZIBRI_DI_TOKENS.EMAIL_CONFIG,
                useFactory: (): EmailConfigInput => ({
                    maxEmailsPerHour: 1000,
                    defaultSender: 'Example Company',
                    failedRetentionInMs: 'forever'
                })
            }),
            defineProvider({ token: ZIBRI_DI_TOKENS.EMAIL_TRANSPORT, useValue: invoiceWritingTransport }),
            ...rolesAndPermissionsProviders(
                { permissions: PERMISSIONS, platformPermissions: Object.values(ZibriInvoicingPlatformPermissions) },
                roles
            ),
            ...providers
        ]
    });
    baseUrl = await server.start();
    return server;
}

/**
 * Shuts the server down, and removes the documents it archived.
 * @param server - The server, if it started.
 */
export async function shutdownInvoiceWritingServer(server: StartedTestServer | undefined): Promise<void> {
    await server?.shutdown();
    await FsUtilities.rm(invoiceDocumentsFolder);
}

/**
 * Creates a member of a new tenant, and an API key of theirs.
 * @param tenantRole - Their role in the tenant: `ADMIN` writes invoices, `USER` reads them.
 * @returns The caller.
 */
export async function createInvoicingCaller(tenantRole: MemberRoles): Promise<InvoicingCaller> {
    const tenantId: string = (await inject<Repository<TestTenant>>(repositoryTokenFor(TestTenant)).create({ name: 'Acme' })).id;
    const user: JwtUser = await inject<Repository<JwtUser>>(repositoryTokenFor(JwtUser))
        .create({ email: `${UUIDUtilities.generate()}@example.com`, roles: [Roles.USER] });
    await inject<TenantServiceInterface>(ZIBRI_DI_TOKENS.TENANT_SERVICE)
        .runAs(
            tenantId,
            async () => await inject(DefaultTestServerMembershipRepository).create({ tenantId, userId: user.id, roles: [tenantRole] })
        );
    const authService: AuthServiceInterface = inject(ZIBRI_DI_TOKENS.AUTH_SERVICE);
    const created: CreatedApiKey = await authService.createApiKey(
        user.id,
        {
            name: 'invoicing',
            permissions: await authService.resolveUserPermissions(user, tenantId),
            expiresAt: undefined,
            tenantId: undefined,
            clientAuthentication: undefined,
            requireDpop: false
        },
        undefined
    );
    return { tenantId, key: created.key };
}

/**
 * Calls a route of the invoices as a caller.
 * @param method - The method.
 * @param path - The path below `/invoicing/`.
 * @param caller - Who calls.
 * @param body - What is sent, if anything.
 * @returns The status and the json answered.
 */
export async function callInvoicing<T>(method: string, path: string, caller: InvoicingCaller, body?: object): Promise<InvoicingAnswer<T>> {
    const res: Response = await fetch(`${baseUrl}/invoicing/${path}`, {
        method,
        headers: { 'x-api-key': caller.key, 'x-tenant-id': caller.tenantId, 'content-type': 'application/json' },
        body: body == undefined ? undefined : JSON.stringify(body)
    });
    const text: string = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T };
}

/**
 * Sends the mails queued, and answers those sent since the transport was cleared.
 * @returns The mails.
 */
export async function sendInvoiceMails(): Promise<Email[]> {
    await inject(ZIBRI_DI_TOKENS.EMAIL_SERVICE).sendQueuedEmails();
    return [...invoiceWritingTransport.sends];
}