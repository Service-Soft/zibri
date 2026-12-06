import { Property } from '../../../entity/decorators/property.decorator';
import { AssistantInvoice } from './assistant-invoice.model';

/**
 * What the MCP tool `invoicing.invoices.find` answers.
 */
export class FoundInvoices {
    /**
     * The invoices of the page, the latest day first.
     */
    @Property.array({ items: { type: 'object', cls: () => AssistantInvoice } })
    invoices!: AssistantInvoice[];

    /**
     * How many invoices the search finds on every page.
     */
    @Property.number({ format: 'integer' })
    total!: number;
}