import { createAction, Property } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { dnsProps } from '../common/props';

export const deleteZoneAction = createAction({
  auth: azureDnsAuth,
  name: 'delete_zone',
  classification: 'DESTRUCTIVE',
  displayName: 'Delete DNS Zone',
  description: 'Permanently deletes a DNS zone and every record in it.',
  audience: 'both',
  aiMetadata: {
    description:
      'Permanently delete an Azure DNS zone together with all of its records. This cannot be undone. Requires the zone name to be repeated as confirmation. To remove individual records, use Delete Record Set.',
    idempotent: false,
  },
  props: {
    zone: dnsProps.zone(),
    confirm_name: Property.ShortText({
      displayName: 'Confirm Zone Name',
      description: 'Type the zone name again, e.g. contoso.com. The step fails if it does not match the selected zone.',
      required: true,
    }),
  },
  async run(context) {
    const zone = azureDns.parseZoneId(context.propsValue.zone);
    const confirmation = context.propsValue.confirm_name.trim().replace(/\.$/, '');
    if (confirmation.toLowerCase() !== zone.name.toLowerCase()) {
      throw new Error(`Nothing was deleted: the confirmation "${confirmation}" does not match the zone ${zone.name}.`);
    }
    const status = await azureDns.deleteZone(context.auth, zone);
    return { id: zone.id, name: zone.name, status };
  },
});
