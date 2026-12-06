import { Property } from '../../../entity/decorators/property.decorator';
import { ElectronicAddress } from './electronic-address.model';

/**
 * The invoice address, which can be either a private or a company address.
 */
export class InvoiceAddress {
    /**
     * The form of address of the customer.
     */
    @Property.string()
    formOfAddress!: string;
    /**
     * The first name of the customer.
     */
    @Property.string()
    firstName!: string;
    /**
     * The last name of the customer.
     */
    @Property.string()
    lastName!: string;
    /**
     * The email of the customer.
     * This does NOT have to be the same email where the invoice is sent.
     * It is required for factur-x or x-rechnung compliant invoices.
     */
    @Property.string({ required: false })
    email?: string | null;
    /**
     * The address the customer receives electronic invoices at. A Peppol invoice requires it, an
     * XRechnung names the customer by their email without it.
     */
    @Property.object({ cls: () => ElectronicAddress, required: false })
    electronicAddress?: ElectronicAddress | null;
    /**
     * The phone number of the customer. Stated with their email as whom to contact at the seller of a self-billed
     * invoice, which an XRechnung requires.
     */
    @Property.string({ required: false })
    phone?: string | null;
    /**
     * The street of the address.
     */
    @Property.string()
    street!: string;
    /**
     * The number of the address.
     */
    @Property.string()
    number!: string;
    /**
     * The postcode of the address.
     */
    @Property.string({ minLength: 5, maxLength: 5 })
    postcode!: string;
    /**
     * The city of the address.
     */
    @Property.string()
    city!: string;
    /**
     * The country id of the address.
     * Eg. 'US'.
     */
    @Property.string()
    countryId!: string;
    /**
     * Whether or not the address is of a company.
     */
    @Property.boolean()
    company!: boolean;
    /**
     * The name of the company.
     */
    @Property.string({ required: false })
    companyName?: string | null;
    /**
     * The VAT number of the customer, such as `DE123456789`. Stated as the seller's of a self-billed invoice.
     */
    @Property.string({ required: false })
    vatNumber?: string | null;
    /**
     * The tax number of the customer. Stated as the seller's of a self-billed invoice without a `vatNumber`.
     */
    @Property.string({ required: false })
    taxNumber?: string | null;
    /**
     * The IBAN of the customer, which a self-billed invoice is paid to.
     */
    @Property.string({ required: false })
    iban?: string | null;
    /**
     * The BIC of the customer's bank.
     */
    @Property.string({ required: false })
    bic?: string | null;
}