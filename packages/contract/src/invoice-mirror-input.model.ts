/**
 * Where the pdfs of the issued invoices of a tenant are mirrored to, as the route of the invoice mirror takes it.
 */
export type InvoiceMirrorInputModel = {
    /**
     * The WebDAV connection of the tenant the pdfs are written through.
     */
    connectionId: string,
    /**
     * The folder below the url of the connection the paths are in, such as `files/ada` of a Nextcloud. It has to be a
     * folder on the server.
     */
    folder: string,
    /**
     * Where each pdf is written, below the folder, each a template of `{year}`, the year the invoice was issued in,
     * `{number}`, its number, which every path names, and `{recipient}`, the folder of its recipient, such as
     * `Invoices/{year}/{number}.pdf`.
     */
    paths: string[]
};