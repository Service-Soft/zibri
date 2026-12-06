import { Property } from '../../../../../../entity/decorators/property.decorator';
import { XmlElement } from '../../../../../../parsing/xml/xml-element.decorator';
import { XmlNamespace } from '../../../../../../parsing/xml/xml-namespace.decorator';
import { CiiDateTime } from './cii-date-time.model';
import { CiiNamespace } from './cii-namespace.enum';

/**
 * A period of time, like the invoicing period (BG-14).
 */
@XmlNamespace(CiiNamespace.RAM)
export class CiiSpecifiedPeriod {
    /**
     * The first day of the period (BT-73).
     */
    @XmlElement('StartDateTime')
    @Property.object({ cls: () => CiiDateTime })
    start!: CiiDateTime;

    /**
     * The last day of the period (BT-74).
     */
    @XmlElement('EndDateTime')
    @Property.object({ cls: () => CiiDateTime })
    end!: CiiDateTime;
}