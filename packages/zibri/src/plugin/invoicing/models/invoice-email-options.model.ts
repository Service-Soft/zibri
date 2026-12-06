/**
 * How the mails sending issued invoices and credit notes are addressed, besides their recipients.
 */
export type InvoiceEmailOptions = {
    /**
     * Who gets a copy of each mail, such as the bookkeeping of the company. Nobody by default.
     */
    readonly bcc?: string[],
    /**
     * Where an answer to a mail goes, such as the address of the company where mails are sent from another one. The
     * address mails are sent from by default.
     */
    readonly replyTo?: string
};