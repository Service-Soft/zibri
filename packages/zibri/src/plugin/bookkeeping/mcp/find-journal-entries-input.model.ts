import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `bookkeeping.entries.find` takes.
 */
export class FindJournalEntriesInput {
    /**
     * Only the entries posted on this day or after, such as `2026-01-01`.
     */
    @Property.date({ required: false })
    from?: Date;

    /**
     * Only the entries posted on this day or before, such as `2026-12-31`.
     */
    @Property.date({ required: false })
    until?: Date;

    /**
     * Only the entries with a line on this account.
     */
    @Property.string({ format: 'uuid', required: false })
    accountId?: string;

    /**
     * The page of the entries, from 1. 1 by default.
     */
    @Property.number({ format: 'integer', min: 1, required: false })
    page?: number;
}