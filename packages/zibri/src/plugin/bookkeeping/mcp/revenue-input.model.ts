import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `bookkeeping.revenue.get` takes.
 */
export class RevenueInput {
    /**
     * The calendar year, such as `2026`.
     */
    @Property.number({ format: 'integer', min: 1900, max: 9999 })
    year!: number;
}