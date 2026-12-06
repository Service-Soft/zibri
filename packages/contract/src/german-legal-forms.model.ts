/**
 * The German legal forms of a corporation, as the conformances of the bookkeeping plugin name them in the legal forms
 * of the settings: those the HGB of a corporation, `hgb-corporation`, and the E-Bilanz, `e-bilanz`, apply to. A form
 * from this list, such as for a dropdown, is one a conformance applies to, where `UG (haftungsbeschränkt)` is not.
 */
export const GERMAN_CORPORATION_LEGAL_FORMS: readonly string[] = ['GmbH', 'UG', 'AG', 'KGaA', 'SE'];

/**
 * The German legal forms of a corporation & co., a partnership without a natural person liable without limit,
 * § 264a HGB, which keep the books of a corporation: `hgb-corporation` applies to them as well.
 */
export const GERMAN_CORPORATION_AND_CO_LEGAL_FORMS: readonly string[] = ['GmbH & Co. KG'];