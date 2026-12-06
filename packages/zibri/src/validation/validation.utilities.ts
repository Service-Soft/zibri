import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { inject } from '../di/inject.function';
import { MimeType } from '../http/mime-type.enum';
import { parseShape } from '../parsing/functions/parse-one-of.function';
import { JsonBodyMetadata, XmlBodyMetadata } from '../routing/decorators/body-metadata.model';
import { resolveStructuredBodyMetadata } from '../routing/resolve-body-metadata.function';
import { Newable } from '../types/newable.type';

/**
 * Validates values outside a request, such as rows read from a file or an import.
 */
export abstract class ValidationUtilities {
    /**
     * Resolves a value as its model, validated against what the model declares, the same checks a json request body
     * gets. Read as the model first, like a json request body: a date or a BigNumber of the model given as text, such
     * as of a json file, becomes a `Date` or a `BigNumber`. Go on with the value it answers, which is the one checked.
     *
     * Runs through the service under `ZIBRI_DI_TOKENS.VALIDATION_SERVICE`, so a validation of your own
     * applies here as well.
     * @param cls - The model the value has to follow.
     * @param value - The value.
     * @returns The value read as the model, as an instance of the model's type.
     * @throws A ValidationError listing every problem of the value.
     */
    static async resolveValidated<T>(cls: Newable<T>, value: unknown): Promise<T> {
        const metadata: JsonBodyMetadata | XmlBodyMetadata = resolveStructuredBodyMetadata({ type: MimeType.JSON, modelClass: cls }, 0);
        const parsed: unknown = parseShape(value, metadata.shape);
        await inject(ZIBRI_DI_TOKENS.VALIDATION_SERVICE).validateBody(parsed, metadata);
        // validated as the model just now, which is what makes it one
        return parsed as T;
    }
}