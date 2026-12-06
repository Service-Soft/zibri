import { $t } from '../../../localization/translate.function';
import { BookkeepingStatementUtilities } from '../bookkeeping-statement.utilities';
import { type BookkeepingStatementStructure } from '../models/bookkeeping-statement-structure.model';
import { BookkeepingStatementType } from '../models/bookkeeping-statement-type.enum';
import { HGB_BALANCE_SHEET } from './hgb-balance-sheet.model';
import { HGB_PARTNERSHIP_EQUITY } from './hgb-partnership-equity.model';

/**
 * The full balance sheet of a partnership without a natural person liable without limit, such as a GmbH & Co. KG,
 * § 266 (2) and (3) and § 264c (2) HGB: the positions of the full balance sheet of a corporation, with the equity of
 * `HGB_PARTNERSHIP_EQUITY`.
 */
export const HGB_PARTNERSHIP_BALANCE_SHEET: BookkeepingStatementStructure = {
    id: 'hgb.balance-sheet.partnership',
    type: BookkeepingStatementType.BALANCE_SHEET,
    label: HGB_BALANCE_SHEET.label,
    name: $t`Balance sheet of a partnership without a natural person liable without limit (§ 266 and § 264c HGB)`,
    positiveBalance: 'debit',
    rollsUpFrom: HGB_BALANCE_SHEET.id,
    positions: [
        BookkeepingStatementUtilities.resolveRolledUpTree(HGB_BALANCE_SHEET, 'assets'),
        BookkeepingStatementUtilities.resolveRolledUpTree(HGB_BALANCE_SHEET, 'equity-and-liabilities', [HGB_PARTNERSHIP_EQUITY])
    ]
};