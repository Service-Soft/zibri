import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `bookkeeping.reports.get` takes.
 */
export class FiscalYearReportsInput {
    /**
     * A day of the fiscal year, such as `2025-12-31`. Today by default.
     */
    @Property.date({ required: false })
    day?: Date;
}