import { Repository } from '../../../data-source/repository/repository';
import { type RepositoryTransaction } from '../../../data-source/transaction/repository-transaction.type';
import { type Transaction } from '../../../data-source/transaction/transaction.model';
import { TransactionUtilities } from '../../../data-source/transaction/transaction.utilities';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { Injectable } from '../../../di/decorators/injectable.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { DiContainer } from '../../../di/di-container';
import { inject } from '../../../di/inject.function';
import { BadRequestError } from '../../../error-handling/errors/bad-request.error';
import { NotFoundError } from '../../../error-handling/errors/not-found.error';
import { MimeType } from '../../../http/mime-type.enum';
import { getZonedDate } from '../../../localization/get-zoned-date.function';
import { $ts } from '../../../localization/translate.function';
import { StorageUtilities } from '../../../storage/storage.utilities';
import { Ms } from '../../../utilities/ms';
import { NextcloudClient } from '../../../web-dav/nextcloud/nextcloud-client';
import { TenantWebDavConnection } from '../../../web-dav/tenant-web-dav-connection.model';
import { WebDavClient } from '../../../web-dav/web-dav-client';
import { WebDavConnectionKind } from '../../../web-dav/web-dav-connection-kind.enum';
import { type WebDavEntry } from '../../../web-dav/web-dav-entry.model';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from '../invoicing.tokens';
import { type CompanyInfo } from '../models/company-info.model';
import { type InvoiceAddress } from '../models/invoice-address.model';
import { type InvoiceMirrorInput } from '../models/invoice-mirror-input.model';
import { InvoiceMirror } from '../models/invoice-mirror.model';
import { type Invoice } from '../models/invoice.model';
import { type InvoiceMirrorServiceInterface } from './invoice-mirror-service.interface';
import { type InvoiceRecipientServiceInterface } from './invoice-recipient-service.interface';
import { resolveIssuedInvoicePdf } from './resolve-issued-invoice-pdf.function';

// the most paths an invoice is mirrored to
const MAX_PATHS: number = 10;

// what a path names of the invoice
const TOKENS: readonly string[] = ['year', 'number', 'recipient'];

// what a path is checked with before it names an invoice
const EXAMPLE_VALUES: Record<string, string> = { year: '2026', number: 'RE-0001', recipient: 'Example' };

// how long the server is waited for while the folder is checked
const REQUEST_TIMEOUT_IN_MS: number = 30 * Ms.SECOND;

/**
 * Keeps where the pdfs of the issued invoices of a tenant are mirrored to, and hands the pdf of each invoice to the file
 * mirror in the transaction it is issued in. Registered for you by `ZibriInvoicingPlugin`, and idle while your data
 * source declares no `InvoiceMirror`.
 */
@Injectable({ register: 'onUse' })
export class InvoiceMirrorService implements InvoiceMirrorServiceInterface {
    // read when used rather than injected, as the plugin registers this posting whether or not InvoiceMirror is declared
    private get mirrorRepository(): Repository<InvoiceMirror> {
        return inject(repositoryTokenFor(InvoiceMirror));
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async findInvoiceMirror(): Promise<InvoiceMirror | undefined> {
        return await this.mirrorRepository.findOne({ where: {}, required: false });
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async saveInvoiceMirror(input: InvoiceMirrorInput): Promise<InvoiceMirror> {
        const folder: string = this.resolveFolder(input.folder);
        const paths: string[] = this.resolvePaths(input.paths);
        const connection: TenantWebDavConnection | undefined = await inject<Repository<TenantWebDavConnection>>(
            repositoryTokenFor(TenantWebDavConnection)
        ).findOne({ where: { id: input.connectionId }, required: false });
        if (connection == undefined) {
            throw new NotFoundError($ts`Could not find the WebDAV connection "${input.connectionId}".`);
        }
        const client: WebDavClient = connection.kind === WebDavConnectionKind.NEXTCLOUD
            ? NextcloudClient.createForTenant(connection, { timeoutInMs: REQUEST_TIMEOUT_IN_MS })
            : WebDavClient.createForTenant(connection, { timeoutInMs: REQUEST_TIMEOUT_IN_MS });
        const entry: WebDavEntry | undefined = await client.findEntry(folder);
        if (entry?.kind !== 'folder') {
            throw new BadRequestError($ts`The folder of the invoice mirror needs to be a folder on the server, and "${folder}" is none.`);
        }
        const existing: InvoiceMirror | undefined = await this.findInvoiceMirror();
        const values: Pick<InvoiceMirror, 'connectionId' | 'folder' | 'paths'> = { connectionId: connection.id, folder, paths };
        return existing == undefined
            ? await this.mirrorRepository.create(values)
            : await this.mirrorRepository.updateById(existing.id, values);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async deleteInvoiceMirror(): Promise<void> {
        const existing: InvoiceMirror | undefined = await this.findInvoiceMirror();
        if (existing != undefined) {
            await this.mirrorRepository.deleteById(existing.id);
        }
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async postIssuedInvoices(invoices: Invoice[], transaction: RepositoryTransaction): Promise<void> {
        if (!DiContainer.getInstance().isRegistered(repositoryTokenFor(InvoiceMirror))) {
            return;
        }
        TransactionUtilities.validateNotSpanning(transaction, 'The pdf of an issued invoice is mirrored in the transaction of its issue');
        // one after the other, as the writes of one transaction run over one connection
        for (const invoice of invoices) {
            await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(invoice.tenantId, async () => await this.mirror(invoice, transaction));
        }
    }

    /**
     * Queues the pdf of an issued invoice at each path of the invoice mirror of its tenant, if it has one.
     * @param invoice - The invoice, in its tenant.
     * @param transaction - The transaction it is issued in.
     */
    private async mirror(invoice: Invoice, transaction: Transaction | undefined): Promise<void> {
        const mirror: InvoiceMirror | undefined = await this.mirrorRepository.findOne({ where: {}, required: false, transaction });
        if (mirror == undefined) {
            return;
        }
        const company: CompanyInfo = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.COMPANY_INFO_SERVICE)
            .resolveCompanyInfo(invoice.tenantId);
        const pdf: Buffer = await resolveIssuedInvoicePdf(invoice, company, transaction);
        const values: Record<string, string> = {
            year: String(getZonedDate(invoice.issuedAt ?? invoice.date, company.timezone).year),
            number: invoice.number,
            recipient: await this.resolveRecipientFolder(invoice, transaction)
        };
        for (const path of mirror.paths) {
            await inject(ZIBRI_DI_TOKENS.FILE_MIRROR_SERVICE).mirrorFile(
                {
                    connectionId: mirror.connectionId,
                    path: `${mirror.folder}/${InvoiceMirrorService.resolvePath(path, values)}`,
                    content: pdf,
                    contentType: MimeType.PDF,
                    source: { type: 'invoice', id: invoice.id }
                },
                transaction
            );
        }
    }

    /**
     * Resolves the folder of the recipient of an invoice: the one the recipient service names, else the name of the
     * company or the person of its address.
     * @param invoice - The invoice.
     * @param transaction - The transaction it is issued in.
     * @returns The name of the folder.
     */
    private async resolveRecipientFolder(invoice: Invoice, transaction: Transaction | undefined): Promise<string> {
        const recipients: InvoiceRecipientServiceInterface | undefined = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE);
        if (invoice.recipientId != undefined && recipients?.resolveFolderName != undefined) {
            return await recipients.resolveFolderName(invoice.recipientId, transaction);
        }
        const address: InvoiceAddress = invoice.customerAddressData;
        return address.company ? address.companyName ?? '' : `${address.firstName} ${address.lastName}`;
    }

    /**
     * Resolves where a path of the invoice mirror writes the pdf of an invoice, each value one segment of its own.
     * @param path - The path, a template.
     * @param values - What its tokens name.
     * @returns The path.
     */
    private static resolvePath(path: string, values: Record<string, string>): string {
        return path.replaceAll(/\{(\w+)\}/g, (_token: string, name: string) => InvoiceMirrorService.resolveSegment(values[name] ?? ''));
    }

    /**
     * Resolves a value as a part of one segment of a path: without the characters that would end the segment or lead out
     * of its folder.
     * @param value - The value.
     * @returns The part of the segment.
     */
    private static resolveSegment(value: string): string {
        const segment: string = value.replaceAll(/[/\\\0]/g, '-').trim();
        return segment === '' || segment === '.' || segment === '..' ? '_' : segment;
    }

    /**
     * Resolves the folder of an invoice mirror, as the server is asked for it.
     * @param folder - The folder, relative to the url of the connection.
     * @returns Its segments, joined by `/`.
     * @throws {BadRequestError} When it has an empty segment, `.` or `..`.
     */
    private resolveFolder(folder: string): string {
        try {
            return StorageUtilities.resolveKeySegments('invoice mirror', folder).join('/');
        }
        catch (error) {
            throw new BadRequestError(
                $ts`The folder of the invoice mirror needs to be segments separated by /, none of them empty, . or .., and is "${folder}".`,
                { cause: error }
            );
        }
    }

    /**
     * Validates the paths of an invoice mirror: templates of files of the tokens it knows, each naming the number of the
     * invoice, so that no two invoices are written to the same file.
     * @param paths - The paths.
     * @returns The paths.
     * @throws {BadRequestError} For none, too many, or a path that is no such template.
     */
    private resolvePaths(paths: string[]): string[] {
        if (!paths.length || paths.length > MAX_PATHS) {
            throw new BadRequestError($ts`An invoice mirror needs 1 to ${String(MAX_PATHS)} paths.`);
        }
        for (const path of paths) {
            const unknown: string | undefined = [...path.matchAll(/\{([^}]*)\}/g)]
                .map(match => match[1] ?? '')
                .find(name => !TOKENS.includes(name));
            if (unknown != undefined) {
                // eslint-disable-next-line stylistic/max-len -- one template, since it is the key of its translation
                throw new BadRequestError($ts`A path of the invoice mirror names {year}, {number} and {recipient}, and "${path}" names {${unknown}}.`);
            }
            if (!path.includes('{number}')) {
                // eslint-disable-next-line stylistic/max-len -- one template, since it is the key of its translation
                throw new BadRequestError($ts`Each path of the invoice mirror needs to name {number}, so that each invoice has a file of its own, and "${path}" does not.`);
            }
            try {
                StorageUtilities.resolveKeySegments('invoice mirror', InvoiceMirrorService.resolvePath(path, EXAMPLE_VALUES));
            }
            catch (error) {
                throw new BadRequestError(
                    $ts`A path of the invoice mirror needs to be segments separated by /, none of them empty, . or .., and is "${path}".`,
                    { cause: error }
                );
            }
        }
        return paths;
    }
}