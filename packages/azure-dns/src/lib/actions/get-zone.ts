import { createAction } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { dnsProps } from '../common/props';

export const getZoneAction = createAction({
  auth: azureDnsAuth,
  name: 'get_zone',
  classification: 'READ',
  displayName: 'Get DNS Zone',
  description: 'Gets one zone, including its name servers and record set count.',
  audience: 'both',
  aiMetadata: {
    description:
      'Get one Azure DNS zone by resource ID, including the name servers to delegate to at the registrar. To read the records in the zone, use List Record Sets.',
    idempotent: true,
  },
  props: { zone: dnsProps.zone() },
  async run(context) {
    return await azureDns.getZone(context.auth, azureDns.parseZoneId(context.propsValue.zone));
  },
});
