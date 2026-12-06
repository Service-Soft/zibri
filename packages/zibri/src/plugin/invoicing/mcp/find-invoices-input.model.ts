import { Property } from '../../../entity/decorators/property.decorator';
import { InvoiceType } from '../models/invoice-type.enum';

/**
 * What the MCP tool `invoicing.invoices.find` takes.
 */
export class FindInvoicesInput {
    /**
     * A part of the number of the invoices, or of the name of their customer.
     */
    @Property.string({ required: false })
    search?: string;

    /**
     * Only the issued invoices, or only the drafts.
     */
    @Property.boolean({ required: false })
    issued?: boolean;

    /**
     * Only the invoices, `INVOICE`, or only the credit notes, `CREDIT_NOTE`.
     */
    @Property.string({ enum: InvoiceType, required: false })
    type?: InvoiceType;

    /**
     * Only the invoices with something left to pay, or only those with nothing.
     */
    @Property.boolean({ required: false })
    open?: boolean;

    /**
     * The page of the invoices, from 1. 1 by default.
     */
    @Property.number({ format: 'integer', min: 1, required: false })
    page?: number;
}