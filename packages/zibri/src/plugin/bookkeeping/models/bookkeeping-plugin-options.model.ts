import { type ArchiveRetention } from '../../../archive/archive-retention.model';
import { type TenantsWithoutBooksOptions } from './tenants-without-books.type';

/**
 * Configuration for the bookkeeping plugin: what a tenant without bookkeeping settings does, and how long the journal
 * and the receipts are kept.
 */
export type BookkeepingPluginOptions = TenantsWithoutBooksOptions & {
    /**
     * How long each journal entry and its lines are kept, counted from the end of the calendar year the fiscal year of
     * the entry ends in.
     * @default { years: 10 }
     */
    readonly retention: ArchiveRetention,
    /**
     * The name of the file store the receipts of expenses are kept in.
     * @default 'receipts', EXPENSE_RECEIPT_FILE_STORE_NAME
     */
    readonly receiptStore: string,
    /**
     * How long each receipt of an expense is kept, counted from the end of the year it was uploaded in.
     * @default { years: 8 }
     */
    readonly receiptRetention: ArchiveRetention,
    /**
     * The legal forms the bookkeeping settings may name besides those a registered conformance applies to: legal forms
     * the books are kept for without rules of their own. A legal form that is neither is logged as a warning when
     * settings naming it are created or changed.
     * @default ['e.K.', 'GbR', 'OHG', 'KG', 'PartG', 'PartG mbB']
     */
    // TODO 4.0: required. Optional so that options written out whole for 3.3 stay valid
    readonly legalFormsWithoutConformance?: readonly string[]
};