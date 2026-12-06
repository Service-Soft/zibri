import { ConflictError } from '../error-handling/errors/conflict.error';
import { $ts } from '../localization/translate.function';

/**
 * The characters Windows-1252 writes as the bytes 0x80 to 0x9F, where ISO-8859-1 has control characters. Five of the
 * bytes (0x81, 0x8D, 0x8F, 0x90, 0x9D) stand for no character.
 */
const UPPER_CONTROL_RANGE: ReadonlyMap<string, number> = new Map([
    ['€', 0x80],
    ['‚', 0x82],
    ['ƒ', 0x83],
    ['„', 0x84],
    ['…', 0x85],
    ['†', 0x86],
    ['‡', 0x87],
    ['ˆ', 0x88],
    ['‰', 0x89],
    ['Š', 0x8A],
    ['‹', 0x8B],
    ['Œ', 0x8C],
    ['Ž', 0x8E],
    ['‘', 0x91],
    ['’', 0x92],
    ['“', 0x93],
    ['”', 0x94],
    ['•', 0x95],
    ['–', 0x96],
    ['—', 0x97],
    ['˜', 0x98],
    ['™', 0x99],
    ['š', 0x9A],
    ['›', 0x9B],
    ['œ', 0x9C],
    ['ž', 0x9E],
    ['Ÿ', 0x9F]
]);

/**
 * Writes text in Windows-1252 ("ANSI"), the character set many Windows programs read, such as those filing with ELSTER.
 * Node.js decodes it, but encodes no single-byte character set beyond Latin-1.
 */
export abstract class Windows1252Utilities {
    /**
     * Encodes a text in Windows-1252.
     * @param text - The text.
     * @returns Its bytes, one for each character.
     * @throws A ConflictError naming the first character Windows-1252 has no byte for.
     */
    static encode(text: string): Buffer {
        const bytes: number[] = [];
        for (const character of text) {
            bytes.push(this.resolveByte(character));
        }
        return Buffer.from(bytes);
    }

    /**
     * Resolves the byte of one character: the same as its code point up to 0xFF, apart from the range Windows-1252
     * uses for characters of its own.
     * @param character - The character.
     * @returns Its byte.
     * @throws A ConflictError when Windows-1252 has none for it.
     */
    private static resolveByte(character: string): number {
        const own: number | undefined = UPPER_CONTROL_RANGE.get(character);
        if (own != undefined) {
            return own;
        }
        const codePoint: number = character.codePointAt(0) ?? 0;
        if (codePoint <= 0xFF && (codePoint < 0x80 || codePoint > 0x9F)) {
            return codePoint;
        }
        // refused rather than replaced: a name another program reads stays the one the application holds
        const hex: string = codePoint.toString(16).toUpperCase()
            .padStart(4, '0');
        throw new ConflictError($ts`The text needs to be written without "${character}" (U+${hex}), which Windows-1252 does not have.`);
    }
}