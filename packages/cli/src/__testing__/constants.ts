/* eslint-disable jsdoc/require-jsdoc */
import { getPath, Path } from '../utilities';

export const testFileFolder: Path = getPath(__dirname, 'file-output');

/**
 * How long a test may take that generates a project and runs git on it: a second or two on Linux, several times that
 * on a Windows runner, where every process git starts and every file written takes longer.
 */
export const GENERATED_PROJECT_TEST_TIMEOUT_IN_MS: number = 20_000;