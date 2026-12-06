import { Auth } from '../../auth/decorators/auth.decorator';
import { inject } from '../../di/inject.function';
import { HttpStatus } from '../../http/http-status.enum';
import { Response } from '../../open-api/decorators/response.decorator';
import { Body } from '../../routing/decorators/body.decorator';
import { Delete } from '../../routing/decorators/delete.decorator';
import { Param } from '../../routing/decorators/param.decorator';
import { Patch } from '../../routing/decorators/patch.decorator';
import { Post } from '../../routing/decorators/post.decorator';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from './invoicing.tokens';
import { InvoiceDraftChange } from './models/invoice-draft-change.model';
import { Invoice } from './models/invoice.model';
import { NewInvoiceDraft } from './models/new-invoice-draft.model';
import { ZibriInvoicingPermissions } from './models/zibri-invoicing-permissions.model';
import { type InvoiceWritingServiceInterface } from './services/invoice-writing-service.interface';

/**
 * The routes writing the invoices of the tenant of the request, at the path of the controller that extends it:
 * creating, changing and deleting a draft, issuing it, cancelling an issued invoice by a credit note, and mailing an
 * issued one again. Each is behind `invoicing.invoices.write` of `ZIBRI_INVOICING_PERMISSIONS`. Extend it at the path
 * of the invoices of an `InvoicingController`, such as `/invoicing/invoices` beside one at `/invoicing`, so that the
 * invoices are read and written at one path.
 */
// a class of its own rather than routes of InvoicingController, which would serve them in every application upgrading.
// At a path of its own, as two controllers may not share one. No @Controller of its own, for the reason
// InvoicingController has none
export class InvoiceDraftsController {
    // read when used rather than injected, for the reason InvoicingController reads its services so
    private get writingService(): InvoiceWritingServiceInterface {
        return inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_WRITING_SERVICE);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.object(Invoice, { status: HttpStatus.CREATED })
    @Post('/')
    async createDraft(@Body(NewInvoiceDraft) data: NewInvoiceDraft): Promise<Invoice> {
        return await this.writingService.createDraft(data);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.error(HttpStatus.CONFLICT)
    @Response.object(Invoice)
    @Patch('/:id')
    async updateDraft(
        @Param.path('id', { type: 'string', format: 'uuid' }) id: string,
        @Body(InvoiceDraftChange) data: InvoiceDraftChange
    ): Promise<Invoice> {
        return await this.writingService.updateDraft(id, data);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.error(HttpStatus.CONFLICT)
    @Response.empty()
    @Delete('/:id')
    async deleteDraft(@Param.path('id', { type: 'string', format: 'uuid' }) id: string): Promise<void> {
        await this.writingService.deleteDraft(id);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.error(HttpStatus.CONFLICT)
    @Response.object(Invoice)
    @Post('/:id/issue')
    async issue(@Param.path('id', { type: 'string', format: 'uuid' }) id: string): Promise<Invoice> {
        return await this.writingService.issue(id);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.error(HttpStatus.CONFLICT)
    @Response.object(Invoice, { status: HttpStatus.CREATED })
    @Post('/:id/cancel')
    async cancel(@Param.path('id', { type: 'string', format: 'uuid' }) id: string): Promise<Invoice> {
        return await this.writingService.cancel(id);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.error(HttpStatus.CONFLICT)
    @Response.empty()
    @Post('/:id/resend-mail')
    async resendMail(@Param.path('id', { type: 'string', format: 'uuid' }) id: string): Promise<void> {
        await this.writingService.resendMail(id);
    }
}