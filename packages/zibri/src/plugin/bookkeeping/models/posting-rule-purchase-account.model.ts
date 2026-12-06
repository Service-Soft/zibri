import { type PostingRulePurchaseAccountModel } from 'zibri-contract';

import { PostingRuleVatCategoryAccount } from './posting-rule-vat-category-account.model';

/**
 * The account the purchase of a VAT category and rate of a self-billed invoice is posted on, as a rule of a posting
 * rule set.
 */
// a class of its own, as PostingRuleRevenueAccount is, so that the schema of the routes names what the account is for
export class PostingRulePurchaseAccount extends PostingRuleVatCategoryAccount implements PostingRulePurchaseAccountModel {}