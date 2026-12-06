import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `invoicing.invoices.get` takes.
 */
export class InvoiceIdInput {
    /**
     * The id of the invoice.
     */
    @Property.string({ format: 'uuid' })
    invoiceId!: string;
}