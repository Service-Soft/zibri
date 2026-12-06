import { Property } from '../../../entity/decorators/property.decorator';
import { ZIBRI_FILE_MIRROR_LIMITS } from '../../../file-mirror/file-mirror-limits.model';

/**
 * Where the pdfs of the issued invoices of the tenant are mirrored to, as `PUT /` of the `InvoiceMirrorController` takes
 * it.
 */
export class InvoiceMirrorInput {
    /**
     * The WebDAV connection of the tenant the pdfs are written through.
     */
    @Property.string({ format: 'uuid' })
    connectionId!: string;

    /**
     * The folder below the url of the connection the paths are in, such as `files/ada` of a Nextcloud. It has to be a
     * folder on the server.
     */
    @Property.string({ minLength: 1, maxLength: ZIBRI_FILE_MIRROR_LIMITS.PATH_MAX_LENGTH })
    folder!: string;

    /**
     * Where each pdf is written, below the folder, each a template of `{year}`, the year the invoice was issued in,
     * `{number}`, its number, which every path names, and `{recipient}`, the folder of its recipient, such as
     * `Invoices/{year}/{number}.pdf`.
     */
    @Property.array({ items: { type: 'string', minLength: 1, maxLength: ZIBRI_FILE_MIRROR_LIMITS.PATH_MAX_LENGTH } })
    paths!: string[];
}