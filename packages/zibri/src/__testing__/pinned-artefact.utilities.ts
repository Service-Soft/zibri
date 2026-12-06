import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { testFileFolder } from './constants';

/**
 * Something a test downloads, such as a validator, pinned by its checksum.
 */
export type PinnedArtefact = {
    /**
     * The name it is stored under, and copied into a container under.
     */
    name: string,
    /**
     * Where it is downloaded from.
     */
    url: string,
    /**
     * Its sha256, as hex.
     */
    sha256: string
};

/**
 * Downloads what tests need from outside the repository, once, and only what matches its pinned checksum.
 */
export abstract class PinnedArtefactUtilities {
    /**
     * Resolves an artefact from the cache, downloading it when the cache has no copy matching its checksum.
     * @param artefact - The artefact.
     * @param cacheName - The folder of the test file output it is kept in between runs.
     * @returns Where it is on disk.
     * @throws When the download fails, or downloads something else than what is pinned.
     */
    static async resolve(artefact: PinnedArtefact, cacheName: string): Promise<string> {
        const cacheFolder: string = path.join(testFileFolder, cacheName);
        const file: string = path.join(cacheFolder, artefact.name);
        const cached: Buffer | undefined = await readFile(file).catch(() => undefined);
        if (cached != undefined && this.getSha256(cached) === artefact.sha256) {
            return file;
        }
        const response: Response = await fetch(artefact.url);
        if (!response.ok) {
            throw new Error(`Downloading ${artefact.url} answered ${response.status}.`);
        }
        const content: Buffer = Buffer.from(await response.arrayBuffer());
        const sha256: string = this.getSha256(content);
        if (sha256 !== artefact.sha256) {
            throw new Error(`${artefact.url} has the sha256 ${sha256}, where ${artefact.sha256} is pinned.`);
        }
        await mkdir(cacheFolder, { recursive: true });
        await writeFile(file, content);
        return file;
    }

    private static getSha256(content: Buffer): string {
        return createHash('sha256').update(content)
            .digest('hex');
    }
}