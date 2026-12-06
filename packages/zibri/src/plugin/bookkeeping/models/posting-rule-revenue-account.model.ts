import { type PostingRuleRevenueAccountModel } from 'zibri-contract';

import { PostingRuleVatCategoryAccount } from './posting-rule-vat-category-account.model';

/**
 * The account the revenue of a VAT category and rate of an invoice is posted on, as a rule of a posting rule set.
 */
// a class of its own rather than PostingRuleVatCategoryAccount itself, so that the schema of the routes keeps its name
export class PostingRuleRevenueAccount extends PostingRuleVatCategoryAccount implements PostingRuleRevenueAccountModel {}