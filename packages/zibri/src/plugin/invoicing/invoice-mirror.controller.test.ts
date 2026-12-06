import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { type ErrorResponseBody, type InvoiceMirrorInputModel, type InvoiceMirrorModel, type InvoiceModel, type NewInvoiceDraftModel } from 'zibri-contract';
import { InProcessWebDavServer } from 'zibri-testing';

import { TestTimeouts } from '../../__testing__/constants';
import { MemberRoles } from '../../__testing__/mocks/entities/member-roles.enum';
import { type StartedTestServer } from '../../__testing__/test-server/start-test-server.function';
import { Repository } from '../../data-source/repository/repository';
import { repositoryTokenFor } from '../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { inject } from '../../di/inject.function';
import { defineProvider } from '../../di/models/di-provider.model';
import { FileMirrorRequest } from '../../file-mirror/file-mirror-request.model';
import { MirroredFile } from '../../file-mirror/mirrored-file.model';
import { Controller } from '../../routing/decorators/controller.decorator';
import { TenantWebDavConnection } from '../../web-dav/tenant-web-dav-connection.model';
import { WebDavConnectionKind } from '../../web-dav/web-dav-connection-kind.enum';
import { InvoiceDraftsController } from './invoice-drafts.controller';
import { InvoiceMirrorController } from './invoice-mirror.controller';
import { callInvoicing, createInvoicingCaller, CUSTOMER_ID, type InvoicingAnswer, type InvoicingCaller, shutdownInvoiceWritingServer, startInvoiceWritingServer } from './invoice-writing.cases';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from './invoicing.tokens';
import { type InvoiceDocument } from './models/invoice-document.model';
import { InvoiceMirror } from './models/invoice-mirror.model';

// the routes of the invoice mirror, and the pdfs it writes, against a Nextcloud in this process

@Controller('/invoicing/invoices', { versions: 'all' })
class AppInvoiceDraftsController extends InvoiceDraftsController {}

@Controller('/invoicing/mirror', { versions: 'all' })
class AppInvoiceMirrorController extends InvoiceMirrorController {}

const webDav: InProcessWebDavServer = new InProcessWebDavServer('ada', 'Lovelace-app-password');
// the files of Ada, below the WebDAV root the connections are to
const folder: string = 'files/ada';
let server: StartedTestServer | undefined;

const DRAFT: NewInvoiceDraftModel = {
    recipientId: CUSTOMER_ID,
    items: [{ name: 'Hosting', amount: 1, amountUnit: { code: 'C62', displayName: 'Pieces' }, vat: { categoryCode: 'S', rate: 19 }, price: 15 }],
    date: new Date('2026-12-01T09:00:00.000Z'),
    performanceDate: new Date('2026-12-31T09:00:00.000Z'),
    dueDate: new Date('2026-12-15T09:00:00.000Z'),
    textBeforeItems: [],
    textAfterItems: [],
    currency: 'EUR'
};

/**
 * Adds the connection of a caller's tenant to the Nextcloud of the suite.
 * @param caller - The caller.
 * @returns Its id.
 */
async function createConnection(caller: InvoicingCaller): Promise<string> {
    const connections: Repository<TenantWebDavConnection> = inject(repositoryTokenFor(TenantWebDavConnection));
    return await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
        caller.tenantId,
        async () => (await connections.create({ name: 'Nextcloud', kind: WebDavConnectionKind.NEXTCLOUD, ...webDav.connection })).id
    );
}

/**
 * The invoice mirror of a tenant, into the folders of the invoices by year and of the customers.
 * @param connectionId - The connection of the tenant.
 * @returns The invoice mirror.
 */
function createMirror(connectionId: string): InvoiceMirrorInputModel {
    return { connectionId, folder, paths: ['Invoices/{year}/{number}.pdf', 'Customers/{recipient}/Invoices/{number}.pdf'] };
}

/**
 * Creates a draft and issues it.
 * @param caller - Who issues it.
 * @returns The invoice.
 */
async function issue(caller: InvoicingCaller): Promise<InvoiceModel> {
    const draft: InvoicingAnswer<InvoiceModel> = await callInvoicing('POST', 'invoices', caller, DRAFT);
    return (await callInvoicing<InvoiceModel>('POST', `invoices/${draft.body.id}/issue`, caller)).body;
}

/**
 * Writes the files queued, as the cron job of the file mirror does.
 */
async function settle(): Promise<void> {
    await inject(ZIBRI_DI_TOKENS.FILE_MIRROR_SERVICE).uploadDueFiles();
}

/**
 * Reads the pdf archived at the issue of an invoice.
 * @param caller - Whose tenant it is of.
 * @param invoiceId - The id of the invoice.
 * @returns The pdf.
 */
async function readArchivedPdf(caller: InvoicingCaller, invoiceId: string): Promise<Buffer> {
    return await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(caller.tenantId, async () => {
        const document: InvoiceDocument | undefined = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_DOCUMENT_SERVICE).findDocument(invoiceId);
        if (document == undefined) {
            throw new Error(`The invoice ${invoiceId} was not archived.`);
        }
        return await inject(ZIBRI_DI_TOKENS.FILE_SERVICE).read(document.pdf);
    });
}

beforeAll(async () => {
    await webDav.start();
    webDav.createFolder(folder);
    server = await startInvoiceWritingServer(
        [AppInvoiceDraftsController, AppInvoiceMirrorController],
        [InvoiceMirror, MirroredFile, FileMirrorRequest, TenantWebDavConnection],
        // the server of this process, which a tenant's connection reaches only on a private network
        [defineProvider({ token: ZIBRI_DI_TOKENS.WEB_DAV_TENANT_CONNECTION_OPTIONS, useValue: { allowedHosts: ['127.0.0.1'], allowPrivateNetworks: true } })]
    );
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await shutdownInvoiceWritingServer(server);
    await webDav.stop();
}, TestTimeouts.inMemory.shutdown);

describe('the invoice mirror', () => {
    it('writes the pdf archived at the issue of an invoice to each of its paths, and nothing of a draft', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const connectionId: string = await createConnection(writer);
        expect((await callInvoicing('GET', 'mirror', writer)).status).toBe(404);

        const saved: InvoicingAnswer<InvoiceMirrorModel> = await callInvoicing('PUT', 'mirror', writer, createMirror(connectionId));
        expect([saved.status, saved.body]).toEqual([200, expect.objectContaining({ ...createMirror(connectionId), tenantId: writer.tenantId })]);
        await callInvoicing('POST', 'invoices', writer, DRAFT);
        await settle();
        expect(webDav.findFilePaths(folder)).toEqual([]);

        const invoice: InvoiceModel = await issue(writer);
        await settle();

        // the slash of the name the application gives the folder of the customer ends no folder
        expect(webDav.findFilePaths(folder)).toEqual([
            `${folder}/Customers/Great-Company (${CUSTOMER_ID})/Invoices/${invoice.number}.pdf`,
            `${folder}/Invoices/2026/${invoice.number}.pdf`
        ]);
        const archived: Buffer = await readArchivedPdf(writer, invoice.id);
        expect(webDav.files.get(`${folder}/Invoices/2026/${invoice.number}.pdf`)?.content.equals(archived)).toBe(true);
    });

    it('is changed, keeps its connection while it mirrors through it, and mirrors nothing once it is removed', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const connectionId: string = await createConnection(writer);
        await callInvoicing('PUT', 'mirror', writer, createMirror(connectionId));
        const changed: InvoicingAnswer<InvoiceMirrorModel> = await callInvoicing('PUT', 'mirror', writer, { ...createMirror(connectionId), paths: ['Archive/{number}.pdf'] });
        expect((await callInvoicing<InvoiceMirrorModel>('GET', 'mirror', writer)).body).toEqual(changed.body);

        const deletion: Promise<void> = inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
            writer.tenantId,
            async () => await inject(ZIBRI_DI_TOKENS.TENANT_WEB_DAV_CONNECTION_SERVICE).deleteConnection(connectionId)
        );
        await expect(deletion).rejects.toThrow('The pdfs of the issued invoices are mirrored through it.');

        expect((await callInvoicing('DELETE', 'mirror', writer)).status).toBe(204);
        const before: number = webDav.findFilePaths(folder).length;
        await issue(writer);
        await settle();
        expect(webDav.findFilePaths(folder)).toHaveLength(before);
    });

    it('refuses paths that are no templates of a file per invoice, a folder the server has none at, and an unknown connection', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const connectionId: string = await createConnection(writer);

        const refused: [InvoiceMirrorInputModel, number][] = [
            [{ ...createMirror(connectionId), paths: [] }, 400],
            [{ ...createMirror(connectionId), paths: ['Invoices/{year}.pdf'] }, 400],
            [{ ...createMirror(connectionId), paths: ['Invoices/{month}/{number}.pdf'] }, 400],
            [{ ...createMirror(connectionId), paths: ['../{number}.pdf'] }, 400],
            [{ ...createMirror(connectionId), folder: 'files/nobody' }, 400],
            [{ ...createMirror(connectionId), folder: 'files//ada' }, 400],
            [createMirror('00000000-0000-4000-8000-000000000000'), 404]
        ];
        for (const [input, status] of refused) {
            const answer: InvoicingAnswer<ErrorResponseBody> = await callInvoicing('PUT', 'mirror', writer, input);
            expect([input, answer.status]).toEqual([input, status]);
        }
        expect((await callInvoicing('GET', 'mirror', writer)).status).toBe(404);
    });

    it('is only read and changed by a member who may manage it', async () => {
        const reader: InvoicingCaller = await createInvoicingCaller(MemberRoles.USER);
        const connectionId: string = await createConnection(reader);

        expect((await callInvoicing('GET', 'mirror', reader)).status).toBe(403);
        expect((await callInvoicing('PUT', 'mirror', reader, createMirror(connectionId))).status).toBe(403);
        expect((await callInvoicing('DELETE', 'mirror', reader)).status).toBe(403);
    });
});