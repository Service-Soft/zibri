import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { Injectable } from '../../../di/decorators/injectable.decorator';
import { DiContainer } from '../../../di/di-container';
import { inject } from '../../../di/inject.function';
import { type TranslatedString } from '../../../localization/models/translated-string.model';
import { $ts } from '../../../localization/translate.function';
import { type TenantWebDavConnectionUsageFinderInterface } from '../../../web-dav/tenant-web-dav-connection-usage-finder.interface';
import { type TenantWebDavConnection } from '../../../web-dav/tenant-web-dav-connection.model';
import { InvoiceMirror } from '../models/invoice-mirror.model';

/**
 * Finds the invoice mirror whose pdfs are written through a connection, which keeps the connection from being deleted.
 * Registered for you by `ZibriInvoicingPlugin`.
 */
@Injectable({ register: 'onUse' })
export class InvoiceMirrorUsageFinder implements TenantWebDavConnectionUsageFinderInterface {
    // eslint-disable-next-line jsdoc/require-jsdoc
    async findUsages(connection: TenantWebDavConnection): Promise<TranslatedString[]> {
        if (!DiContainer.getInstance().isRegistered(repositoryTokenFor(InvoiceMirror))) {
            return [];
        }
        const mirrors: Repository<InvoiceMirror> = inject(repositoryTokenFor(InvoiceMirror));
        return await mirrors.exists({ where: { tenantId: connection.tenantId, connectionId: connection.id } })
            ? [$ts`The pdfs of the issued invoices are mirrored through it.`]
            : [];
    }
}