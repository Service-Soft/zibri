import { CronExpression } from '../../cron/cron-expression.utilities';
import { CronJob, InitialCronConfig } from '../../cron/cron-job.model';
import { Repository } from '../../data-source/repository/repository';
import { repositoryTokenFor } from '../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { DiContainer } from '../../di/di-container';
import { inject } from '../../di/inject.function';
import { type TenantServiceInterface } from '../../tenancy/tenant-service.interface';
import { Ms } from '../../utilities/ms';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from './invoicing.tokens';
import { type Invoice } from './models/invoice.model';
import { RecurringInvoice } from './models/recurring-invoice.model';

/**
 * Bills the periods of the recurring invoices of every tenant that are due, once a day, and once on a start after a
 * run was missed. Registered for you by `ZibriInvoicingPlugin`, and idle while your data source declares no
 * `RecurringInvoice`.
 */
export class RecurringInvoiceCronJob extends CronJob {
    // eslint-disable-next-line jsdoc/require-jsdoc
    readonly initialConfig: InitialCronConfig = {
        name: 'Recurring Invoices',
        cron: CronExpression.daily().at(45, 'minutes')
            .build(),
        runOnInit: false,
        // a run bills every period due since a recurring invoice is active, so one run makes up for any it missed
        catchUpWithinInMs: Ms.WEEK
    };

    // eslint-disable-next-line jsdoc/require-jsdoc
    async onTick(): Promise<void> {
        if (!DiContainer.getInstance().isRegistered(repositoryTokenFor(RecurringInvoice))) {
            return;
        }
        const recurringInvoices: Repository<RecurringInvoice> = inject(repositoryTokenFor(RecurringInvoice));
        const tenantIds: Set<string> = new Set();
        for await (const row of recurringInvoices.stream({ select: { tenantId: true }, where: { pausedAt: null }, acrossTenants: true })) {
            tenantIds.add(row.tenantId);
        }
        const tenants: TenantServiceInterface = inject(ZIBRI_DI_TOKENS.TENANT_SERVICE);
        const now: Date = new Date();
        let created: number = 0;
        // one tenant after the other, in the tenant of its recurring invoices
        for (const tenantId of tenantIds) {
            const invoices: Invoice[] = await tenants.runAs(
                tenantId,
                async () => await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.RECURRING_INVOICE_SERVICE).createDueInvoices(now)
            );
            created += invoices.length;
        }
        this.logger.info(`created ${created} invoices of the recurring invoices of ${tenantIds.size} tenants`);
    }
}