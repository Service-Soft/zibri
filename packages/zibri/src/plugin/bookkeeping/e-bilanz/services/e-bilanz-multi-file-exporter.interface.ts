import { type EBilanzContent } from '../models/e-bilanz-content.model';
import { type EBilanzExportFile } from '../models/e-bilanz-export-file.model';

/**
 * Writes an E-Bilanz as several files of one format, to be filed by hand, such as with another program that reads an
 * input and the accounts apart. The export of it is a zip archive of the files. Provide each with
 * `E_BILANZ_EXPORTER_DI_VARIANT`, under a name of its own, as an `EBilanzExporterInterface`.
 */
export interface EBilanzMultiFileExporterInterface {
    /**
     * The name an export names it by, such as `myebilanz`.
     */
    readonly name: string,
    /**
     * Writes the files.
     * @param eBilanz - The content prepared.
     * @returns The files, each with its name in the archive.
     */
    resolveFiles: (eBilanz: EBilanzContent) => EBilanzExportFile[] | Promise<EBilanzExportFile[]>
}