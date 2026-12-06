import { $t } from '../../../localization/translate.function';
import { BookkeepingStatementUtilities } from '../bookkeeping-statement.utilities';
import { type BookkeepingStatementStructure } from '../models/bookkeeping-statement-structure.model';
import { BookkeepingStatementType } from '../models/bookkeeping-statement-type.enum';
import { HGB_BALANCE_SHEET } from './hgb-balance-sheet.model';
import { HGB_PARTNERSHIP_EQUITY } from './hgb-partnership-equity.model';
import { HGB_SMALL_BALANCE_SHEET } from './hgb-small-balance-sheet.model';

/**
 * The shortened balance sheet of a small partnership without a natural person liable without limit, such as a
 * GmbH & Co. KG, § 266 (1) sentence 3 and § 264c (2) HGB: the positions of `HGB_SMALL_BALANCE_SHEET`, with the equity
 * of `HGB_PARTNERSHIP_EQUITY`, whose positions all have Roman numerals.
 */
export const HGB_SMALL_PARTNERSHIP_BALANCE_SHEET: BookkeepingStatementStructure = {
    id: 'hgb.balance-sheet.partnership.small',
    type: BookkeepingStatementType.BALANCE_SHEET,
    label: HGB_BALANCE_SHEET.label,
    // eslint-disable-next-line stylistic/max-len
    name: $t`Shortened balance sheet of a small partnership without a natural person liable without limit (§ 266 (1) sentence 3 and § 264c HGB)`,
    positiveBalance: 'debit',
    rollsUpFrom: HGB_BALANCE_SHEET.id,
    // the assets as a small corporation states them
    positions: HGB_SMALL_BALANCE_SHEET.positions.map(side => side.id !== 'equity-and-liabilities'
        ? side
        : BookkeepingStatementUtilities.resolveRolledUpPosition(HGB_BALANCE_SHEET, side.id, [
            HGB_PARTNERSHIP_EQUITY,
            ...['equity-and-liabilities.B', 'equity-and-liabilities.C', 'equity-and-liabilities.D', 'equity-and-liabilities.E']
                .map(id => BookkeepingStatementUtilities.resolveRolledUpPosition(HGB_BALANCE_SHEET, id))
        ]))
};