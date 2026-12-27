import { createAction, Property } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { metadataUtils } from '../common/metadata';
import { dnsProps } from '../common/props';

export const listRecordSetsAction = createAction({
  auth: azureDnsAuth,
  name: 'list_record_sets',
  classification: 'SEARCH',
  displayName: 'List Record Sets',
  description: 'Lists the records in a zone, optionally filtered by type, name, value or metadata.',
  audience: 'both',
  aiMetadata: {
    description:
      'List or search the record sets of an Azure DNS zone by type, partial name, partial value or metadata, for example to find every record that points to an IP address. When the exact name and type are known, use Get Record Set.',
    idempotent: true,
  },
  props: {
    zone: dnsProps.zone(),
    record_types: dnsProps.anyRecordTypes('Only return these types. Leave empty for all types.'),
    name_contains: Property.ShortText({
      displayName: 'Name Contains',
      description: 'Only return records whose full name contains this text, e.g. "api".',
      required: false,
    }),
    value_contains: Property.ShortText({
      displayName: 'Value Contains',
      description: 'Only return records with a value (or alias target) that contains this text, e.g. "203.0.113.".',
      required: false,
    }),
    metadata: Property.Object({
      displayName: 'Metadata',
      description: 'Only return records that have all of these metadata pairs, e.g. owner = platform-team. Use * as the value to match any value of that key. Upper and lower case are treated the same.',
      required: false,
    }),
  },
  async run(context) {
    const { zone, record_types, name_contains, value_contains } = context.propsValue;
    const types = record_types ?? [];
    const name = name_contains?.trim().toLowerCase();
    const value = value_contains?.trim().toLowerCase();
    const metadata = metadataUtils.toStringMap(context.propsValue.metadata);
    const recordSets = await azureDns.listRecordSets(context.auth, azureDns.parseZoneId(zone));
    return recordSets.filter(
      (recordSet) =>
        (types.length === 0 || types.includes(recordSet.type)) &&
        metadataUtils.matches(recordSet.metadata, metadata) &&
        (!name || recordSet.fqdn.toLowerCase().includes(name) || recordSet.name.toLowerCase().includes(name)) &&
        (!value ||
          [...recordSet.values, recordSet.alias_target_id ?? ''].some((item) => item.toLowerCase().includes(value))),
    );
  },
});
