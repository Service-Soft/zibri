import { Auth } from '../../auth/decorators/auth.decorator';
import { inject } from '../../di/inject.function';
import { HttpStatus } from '../../http/http-status.enum';
import { Response } from '../../open-api/decorators/response.decorator';
import { Body } from '../../routing/decorators/body.decorator';
import { Delete } from '../../routing/decorators/delete.decorator';
import { Get } from '../../routing/decorators/get.decorator';
import { Param } from '../../routing/decorators/param.decorator';
import { Patch } from '../../routing/decorators/patch.decorator';
import { Post } from '../../routing/decorators/post.decorator';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from './invoicing.tokens';
import { NewRecurringInvoice } from './models/new-recurring-invoice.model';
import { RecurringInvoiceChange } from './models/recurring-invoice-change.model';
import { RecurringInvoice } from './models/recurring-invoice.model';
import { ZibriInvoicingPermissions } from './models/zibri-invoicing-permissions.model';
import { type RecurringInvoiceServiceInterface } from './services/recurring-invoice-service.interface';

/**
 * The routes of the recurring invoices of the tenant of the request, at the path of the controller that extends it,
 * such as `/invoicing/recurring-invoices`: listing, reading, creating, changing, pausing and deleting them. Reading
 * is behind `invoicing.invoices.read`, and writing behind `invoicing.invoices.write`, as a recurring invoice writes
 * invoices. Needs `RecurringInvoice` and `RecurringInvoiceOccurrence` in your data source.
 */
// a class of its own at a path of its own, for the reasons InvoiceDraftsController is one
export class RecurringInvoicesController {
    // read when used rather than injected, for the reason InvoicingController reads its services so
    private get recurringInvoiceService(): RecurringInvoiceServiceInterface {
        return inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.RECURRING_INVOICE_SERVICE);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_READ)
    @Response.array(RecurringInvoice)
    @Get('/')
    async findRecurringInvoices(
        @Param.query('recipientId', { type: 'string', required: false }) recipientId: string | undefined
    ): Promise<RecurringInvoice[]> {
        return await this.recurringInvoiceService.findRecurringInvoices(recipientId);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_READ)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.object(RecurringInvoice)
    @Get('/:id')
    async findRecurringInvoice(@Param.path('id', { type: 'string', format: 'uuid' }) id: string): Promise<RecurringInvoice> {
        return await this.recurringInvoiceService.findRecurringInvoice(id);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.BAD_REQUEST)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.object(RecurringInvoice, { status: HttpStatus.CREATED })
    @Post('/')
    async createRecurringInvoice(@Body(NewRecurringInvoice) data: NewRecurringInvoice): Promise<RecurringInvoice> {
        return await this.recurringInvoiceService.createRecurringInvoice(data);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.BAD_REQUEST)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.object(RecurringInvoice)
    @Patch('/:id')
    async updateRecurringInvoice(
        @Param.path('id', { type: 'string', format: 'uuid' }) id: string,
        @Body(RecurringInvoiceChange) change: RecurringInvoiceChange
    ): Promise<RecurringInvoice> {
        return await this.recurringInvoiceService.updateRecurringInvoice(id, change);
    }

    @Auth.hasPermission(ZibriInvoicingPermissions.INVOICING_INVOICES_WRITE)
    @Response.error(HttpStatus.NOT_FOUND)
    @Response.empty()
    @Delete('/:id')
    async deleteRecurringInvoice(@Param.path('id', { type: 'string', format: 'uuid' }) id: string): Promise<void> {
        await this.recurringInvoiceService.deleteRecurringInvoice(id);
    }
}