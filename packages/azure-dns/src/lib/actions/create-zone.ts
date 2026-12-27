import { createAction, Property } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { metadataUtils } from '../common/metadata';
import { dnsProps } from '../common/props';

export const createZoneAction = createAction({
  auth: azureDnsAuth,
  name: 'create_zone',
  classification: 'WRITE',
  displayName: 'Create DNS Zone',
  description: 'Creates a public DNS zone and returns the name servers to delegate to.',
  audience: 'both',
  aiMetadata: {
    description:
      'Create a public Azure DNS zone in an existing resource group. Fails if the zone already exists there, so existing zones are never overwritten. The domain only resolves after its registrar points to the returned name servers.',
    idempotent: false,
  },
  props: {
    resource_group: dnsProps.resourceGroup(),
    name: Property.ShortText({
      displayName: 'Zone Name',
      description: 'The domain name of the zone, e.g. contoso.com or lab.contoso.com.',
      required: true,
      placeholder: 'contoso.com',
    }),
    tags: Property.Object({
      displayName: 'Tags',
      description: 'Azure resource tags to put on the zone, e.g. environment = production.',
      required: false,
    }),
  },
  async run(context) {
    const { resource_group, name, tags } = context.propsValue;
    return await azureDns.createZone({
      auth: context.auth,
      resourceGroup: resource_group,
      name,
      tags: metadataUtils.toStringMap(tags),
    });
  },
});
