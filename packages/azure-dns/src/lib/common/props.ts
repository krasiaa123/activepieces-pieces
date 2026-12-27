import { Property } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from './dns';
import { RECORD_TYPES, WRITABLE_RECORD_TYPES } from './records';

const VALUE_FORMATS = `Format by type:
A: 203.0.113.10
AAAA: 2001:db8::10
CNAME, NS, PTR: target.contoso.com
MX: 10 mail.contoso.com (preference, server)
SRV: 10 5 5060 sip.contoso.com (priority, weight, port, target)
CAA: 0 issue letsencrypt.org (flags, tag, value)
TXT: the plain text, without surrounding quotes. Long values are split automatically.`;

const toOptions = (types: readonly string[]) => types.map((type) => ({ label: type, value: type }));

const errorState = (error: unknown) => ({
  disabled: true,
  options: [],
  placeholder: error instanceof Error ? error.message : 'Could not load the options from Azure',
});

const connectFirst = { disabled: true, options: [], placeholder: 'Please connect your Azure account first' };

export const dnsProps = {
  VALUE_FORMATS,
  zone: () =>
    Property.Dropdown({
      auth: azureDnsAuth,
      displayName: 'DNS Zone',
      description: 'The public DNS zone to work with. To set it dynamically, pass the zone resource ID, which is the "id" returned by List DNS Zones.',
      required: true,
      refreshers: [],
      options: async ({ auth }) => {
        if (!auth) return connectFirst;
        try {
          const zones = await azureDns.listZones(auth);
          return {
            disabled: false,
            options: zones.map((zone) => ({ label: `${zone.name} (${zone.resource_group})`, value: zone.id })),
            ...(zones.length === 0 ? { placeholder: 'No DNS zones are visible to this connection' } : {}),
          };
        } catch (error) {
          return errorState(error);
        }
      },
    }),
  resourceGroup: () =>
    Property.Dropdown({
      auth: azureDnsAuth,
      displayName: 'Resource Group',
      description: 'The existing resource group that will hold the zone.',
      required: true,
      refreshers: [],
      options: async ({ auth }) => {
        if (!auth) return connectFirst;
        try {
          const groups = await azureDns.listResourceGroups(auth);
          return { disabled: false, options: groups.map((name) => ({ label: name, value: name })) };
        } catch (error) {
          return errorState(error);
        }
      },
    }),
  recordName: () =>
    Property.ShortText({
      displayName: 'Record Name',
      description: 'Name inside the zone, such as "www" or "*.apps". The full name (www.contoso.com) works too. Use "@" for the zone itself.',
      required: true,
      placeholder: 'www',
    }),
  recordType: () =>
    Property.StaticDropdown({
      displayName: 'Record Type',
      required: true,
      defaultValue: 'A',
      options: { options: toOptions(WRITABLE_RECORD_TYPES) },
    }),
  anyRecordTypes: (description: string) =>
    Property.StaticMultiSelectDropdown({
      displayName: 'Record Types',
      description,
      required: false,
      options: { options: toOptions(RECORD_TYPES) },
    }),
  ttl: (description: string) =>
    Property.Number({
      displayName: 'TTL (seconds)',
      description,
      required: false,
    }),
  value: (description: string) =>
    Property.LongText({
      displayName: 'Value',
      description: `${description}\n\n${VALUE_FORMATS}`,
      required: true,
    }),
};
