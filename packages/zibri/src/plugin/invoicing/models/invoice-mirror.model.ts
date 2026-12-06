import { BaseTenantEntity } from '../../../entity/base-tenant-entity.model';
import { Entity } from '../../../entity/decorators/entity.decorator';
import { Property } from '../../../entity/decorators/property.decorator';
import { ZIBRI_FILE_MIRROR_LIMITS } from '../../../file-mirror/file-mirror-limits.model';

/**
 * Where the pdfs of the issued invoices of a tenant are mirrored to, one per tenant. Stored by `ZibriInvoicingPlugin`
 * when your data source declares it.
 */
@Entity({ allowOrphan: true, uniques: [['tenantId']] })
export class InvoiceMirror extends BaseTenantEntity() {
    /**
     * The WebDAV connection of the tenant the pdfs are written through.
     */
    @Property.string({ format: 'uuid' })
    connectionId!: string;

    /**
     * The folder below the url of the connection the paths are in, such as `files/ada` of a Nextcloud.
     */
    @Property.string({ maxLength: ZIBRI_FILE_MIRROR_LIMITS.PATH_MAX_LENGTH })
    folder!: string;

    /**
     * Where each pdf is written, below the folder, each a template of `{year}`, `{number}` and `{recipient}`.
     */
    @Property.array({ items: { type: 'string', maxLength: ZIBRI_FILE_MIRROR_LIMITS.PATH_MAX_LENGTH } })
    paths!: string[];
}