
import { $t } from '../../../localization/translate.function';
import { type BookkeepingStatementPositionDefinition } from '../models/bookkeeping-statement-position-definition.model';

/**
 * The equity of a partnership without a natural person liable without limit, such as a GmbH & Co. KG, § 264c (2) HGB:
 * the capital shares of the partners, the reserves, the profit or loss carried forward and the net income or net loss
 * for the year. The id of a position is its numbering in § 264c (2) HGB, and each adds up positions of
 * `HGB_BALANCE_SHEET`, so the accounts are mapped as those of a corporation.
 */
// the reserves are those of § 264c (2) sentence 1 HGB, which the articles of the partnership provide for: a capital
// reserve and revenue reserves of a corporation stand for the same, so they add up to them
export const HGB_PARTNERSHIP_EQUITY: BookkeepingStatementPositionDefinition = {
    id: 'equity-and-liabilities.A',
    label: $t`Equity`,
    positions: [
        { id: 'equity-and-liabilities.A.I', label: $t`Capital shares`, sums: ['equity-and-liabilities.A.I'] },
        {
            id: 'equity-and-liabilities.A.II',
            label: $t`Reserves`,
            sums: ['equity-and-liabilities.A.II', 'equity-and-liabilities.A.III']
        },
        { id: 'equity-and-liabilities.A.III', label: $t`Profit or loss carried forward`, sums: ['equity-and-liabilities.A.IV'] },
        { id: 'equity-and-liabilities.A.IV', label: $t`Net income or net loss for the year`, sums: ['equity-and-liabilities.A.V'] }
    ]
};