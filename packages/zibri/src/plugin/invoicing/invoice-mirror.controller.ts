import { Auth } from '../../auth/decorators/auth.decorator';
import { inject } from '../../di/inject.function';
import { NotFoundError } from '../../error-handling/errors/not-found.error';
import { HttpStatus } from '../../http/http-status.enum';
import { $ts } from '../../localization/translate.function';
import { Response } from '../../open-api/decorators/response.decorator';
import { Body } from '../../routing/decorators/body.decorator';
import { Delete } from '../../routing/decorators/delete.decorator';
import { Get } from '../../routing/decorators/get.decorator';
import { Put } from '../../routing/decorators/put.decorator';
import { WebDavRouteErrorUtilities } from '../../web-dav/web-dav-route-error.utilities';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from './invoicing.tokens';
import { InvoiceMirrorInput } from './models/invoice-mirror-input.model';
import { InvoiceMirror } from './models/invoice-mirror.model';
import { ZibriInvoicingPermissions } from './models/zibri-invoicing-permissions.model';
import { type InvoiceMirrorServiceInterface } from './services/invoice-mirror-service.interface';

/**
 * The routes of where the tenant of the request mirrors the pdfs of its issued invoices to, at the path of the
 * controller that extends it, such as `/invoicing/mirror`: reading, setting and removing it, behind
 * `invoicing.mirror.manage`. Needs `InvoiceMirror` in your data source.
 */
// a class of its own at a path of its own, for the reasons InvoiceDraftsController is one
export class InvoiceMirrorController {
    // read when used rather than injected, for the reason InvoicingController reads its services so
    private get invoiceMirrorService(): InvoiceMirrorServiceInterface {
        return inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_MIRROR_SERVICE);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_MIRROR_MANAGE)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.object(InvoiceMirror)
    @Get('/')
    async findInvoiceMirror(): Promise<InvoiceMirror> {
        const mirror: InvoiceMirror | undefined = await this.invoiceMirrorService.findInvoiceMirror();
        if (mirror == undefined) {
            throw new NotFoundError($ts`The invoices are mirrored nowhere.`);
        }
        return mirror;
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_MIRROR_MANAGE)
    @Response.error(HttpStatus.BAD_REQUEST)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.error(HttpStatus.SERVICE_UNAVAILABLE)
    @Response.object(InvoiceMirror)
    @Put('/')
    async saveInvoiceMirror(@Body(InvoiceMirrorInput) input: InvoiceMirrorInput): Promise<InvoiceMirror> {
        try {
            return await this.invoiceMirrorService.saveInvoiceMirror(input);
        }
        catch (error) {
            throw WebDavRouteErrorUtilities.resolveRouteError(error);
        }
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_MIRROR_MANAGE)
    @Response.empty()
    @Delete('/')
    async deleteInvoiceMirror(): Promise<void> {
        await this.invoiceMirrorService.deleteInvoiceMirror();
    }
}