import { BadRequestError } from '../error-handling/errors/bad-request.error';
import { $ts } from '../localization/translate.function';

/**
 * The first digits of a tax number in the 13 digit format of ELSTER that name a state with a code of two digits:
 * Saarland, Berlin, Schleswig-Holstein, Hamburg, Niedersachsen, Bremen, Hessen, Rheinland-Pfalz and Baden-Württemberg.
 * Every other state has a code of one digit, and a tax office number of three digits after it in place of two.
 */
const TWO_DIGIT_STATE_CODES: ReadonlySet<string> = new Set(['10', '11', '21', '22', '23', '24', '26', '27', '28']);

/**
 * The one digit codes of the states: Brandenburg, Sachsen and Sachsen-Anhalt, Mecklenburg-Vorpommern and Thüringen,
 * Nordrhein-Westfalen, and Bayern.
 */
const ONE_DIGIT_STATE_CODES: ReadonlySet<string> = new Set(['3', '4', '5', '9']);

/**
 * The code of Nordrhein-Westfalen, whose district number has four digits and whose distinguishing number three.
 */
const NORDRHEIN_WESTFALEN: string = '5';

/**
 * The code of Hessen, which prints its tax office number with a 0 before it.
 */
const HESSEN: string = '26';

/**
 * Reads German tax numbers (Steuernummern).
 */
export abstract class GermanTaxNumberUtilities {
    /**
     * Resolves the form a tax number is printed in, such as on an invoice, from its 13 digit format of ELSTER, which
     * the E-Bilanz takes: the tax office, the district and the distinguishing number of the state's own scheme, as
     * `5340057495554` of Nordrhein-Westfalen is printed `340/5749/5554` and `2893815081526` of Baden-Württemberg
     * `93/815/08152`.
     * @param taxNumber - The tax number in the 13 digit format of ELSTER.
     * @returns The tax number as printed.
     * @throws A BadRequestError for a number that is not in the format of ELSTER.
     */
    static resolvePrinted(taxNumber: string): string {
        const stateCodeLength: number | undefined = this.findStateCodeLength(taxNumber);
        // the 13 digits of ELSTER hold a 0 after the tax office, which the scheme of the state does not print
        if (stateCodeLength == undefined || !/^\d{13}$/.test(taxNumber) || taxNumber[4] !== '0') {
            throw new BadRequestError(
                $ts`The tax number ${taxNumber} needs to be in the 13 digit format of ELSTER, such as 5340057495554.`
            );
        }
        const stateCode: string = taxNumber.slice(0, stateCodeLength);
        const taxOffice: string = `${stateCode === HESSEN ? '0' : ''}${taxNumber.slice(stateCodeLength, 4)}`;
        const districtLength: number = stateCode === NORDRHEIN_WESTFALEN ? 4 : 3;
        return `${taxOffice}/${taxNumber.slice(5, 5 + districtLength)}/${taxNumber.slice(5 + districtLength)}`;
    }

    private static findStateCodeLength(taxNumber: string): number | undefined {
        if (TWO_DIGIT_STATE_CODES.has(taxNumber.slice(0, 2))) {
            return 2;
        }
        return ONE_DIGIT_STATE_CODES.has(taxNumber.slice(0, 1)) ? 1 : undefined;
    }
}