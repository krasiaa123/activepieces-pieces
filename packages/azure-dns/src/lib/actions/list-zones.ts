import { createAction } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';

export const listZonesAction = createAction({
  auth: azureDnsAuth,
  name: 'list_zones',
  classification: 'SEARCH',
  displayName: 'List DNS Zones',
  description: 'Lists the public DNS zones this connection can see.',
  audience: 'both',
  aiMetadata: {
    description:
      'List the public Azure DNS zones in the connected subscription (or resource group). Use it to find the zone resource ID that every other action needs. Azure Private DNS zones are not included.',
    idempotent: true,
  },
  props: {},
  async run(context) {
    return await azureDns.listZones(context.auth);
  },
});
