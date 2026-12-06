import { Injectable } from '../../../../../di/decorators/injectable.decorator';
import { type NewJournalEntry } from '../../../models/new-journal-entry.model';
import { type BookkeepingConformance, type BookkeepingConformanceServiceInterface } from '../bookkeeping-conformance-service.interface';

/**
 * Holds the books of a small business of § 19 UStG (Kleinunternehmer) to its VAT: it charges none and deducts none of
 * the VAT it pays, § 19 (1) sentence 4 UStG, which is a cost, posted on the account of what it was paid for. Whether a
 * company is one depends on its revenue, not its legal form, so it applies to no legal form: a fiscal year names it,
 * in `additionalConformances` beside those of its legal form.
 */
@Injectable({ register: 'onUse' })
export class UstgSmallBusinessConformanceService implements BookkeepingConformanceServiceInterface {
    // eslint-disable-next-line jsdoc/require-jsdoc
    readonly name: BookkeepingConformance = 'ustg-small-business';

    // eslint-disable-next-line jsdoc/require-jsdoc
    isApplicable(): boolean {
        return false;
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    resolveClosingProposals(): NewJournalEntry[] {
        return [];
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    validateClosing(): void {
        // a small business is closed like any other company
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    isInputTaxDeductible(): boolean {
        return false;
    }
}