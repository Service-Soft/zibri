/**
 * A file of an E-Bilanz written as several, such as the input and the accounts of another program.
 */
export type EBilanzExportFile = {
    /**
     * Its name in the zip archive of the download, such as `e-bilanz.ini`.
     */
    readonly name: string,
    /**
     * What it holds.
     */
    readonly data: Buffer
};