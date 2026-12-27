import { createAction } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { dnsProps } from '../common/props';
import { recordUtils } from '../common/records';

export const addRecordAction = createAction({
  auth: azureDnsAuth,
  name: 'add_record',
  classification: 'WRITE',
  displayName: 'Add Record',
  description: 'Adds one value to a record set and keeps the values already there.',
  audience: 'both',
  aiMetadata: {
    description:
      'Add one value to an Azure DNS record set, creating the record set if it does not exist and keeping all current values. Use it for shared sets such as TXT verification records. Adding a value that is already present changes nothing, so it is safe to retry.',
    idempotent: true,
  },
  props: {
    zone: dnsProps.zone(),
    record_type: dnsProps.recordType(),
    name: dnsProps.recordName(),
    value: dnsProps.value('The value to add.'),
    ttl: dnsProps.ttl('Applies to the whole record set. Leave empty to keep the current TTL, or to use 3600 for a new record set.'),
  },
  async run(context) {
    const { propsValue, auth } = context;
    const zone = azureDns.parseZoneId(propsValue.zone);
    const type = recordUtils.assertWritableType(propsValue.record_type);
    const ref = { zone, type, name: recordUtils.toRelativeName(propsValue.name, zone.name) };
    const [value] = recordUtils.toValues(type, propsValue.value);
    if (value === undefined) {
      throw new Error('Value is empty.');
    }

    return await azureDns.withConflictRetry(async () => {
      const existing = await azureDns.findRecordSet(auth, ref);
      if (existing?.alias_target_id) {
        throw new Error(`${type} record set "${ref.name}" is an alias to ${existing.alias_target_id} and cannot hold values. Use Create or Replace Record Set to change it.`);
      }
      const current = existing?.values ?? [];
      const ttl = azureDns.resolveTtl(propsValue.ttl, existing?.ttl);
      const present = current.some((item) => recordUtils.sameValue(type, item, value));
      if (existing && present && ttl === existing.ttl) {
        return { changed: false, ...existing };
      }
      if (type === 'CNAME' && current.length > 0 && !present) {
        throw new Error(`CNAME "${ref.name}" already points to ${current[0]}, and a CNAME holds one value only. Use Create or Replace Record Set to change it.`);
      }
      const { recordSet } = await azureDns.putRecordSet({
        auth,
        ref,
        ttl,
        values: present ? current : [...current, value],
        metadata: existing?.metadata ?? {},
        condition: azureDns.unchangedSince(existing),
      });
      return { changed: true, ...recordSet };
    });
  },
});
