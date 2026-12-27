import { createAction } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { dnsProps } from '../common/props';
import { recordUtils } from '../common/records';

export const removeRecordAction = createAction({
  auth: azureDnsAuth,
  name: 'remove_record',
  classification: 'DESTRUCTIVE',
  displayName: 'Remove Record',
  description: 'Removes one value from a record set and keeps the others. Removing the last value deletes the record set.',
  audience: 'both',
  aiMetadata: {
    description:
      'Remove one value from an Azure DNS record set and keep the rest. If it was the last value, the record set is deleted. If the value is not there, nothing changes, so it is safe to retry. To remove all values at once, use Delete Record Set.',
    idempotent: true,
  },
  props: {
    zone: dnsProps.zone(),
    record_type: dnsProps.recordType(),
    name: dnsProps.recordName(),
    value: dnsProps.value('The value to remove. It must match the whole value.'),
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
      const current = existing?.values ?? [];
      const remaining = current.filter((item) => !recordUtils.sameValue(type, item, value));
      if (!existing || remaining.length === current.length) {
        return { changed: false, record_set_deleted: false, remaining_values: current };
      }
      if (remaining.length === 0) {
        await azureDns.deleteRecordSet(auth, ref, existing.etag ?? undefined);
        return { changed: true, record_set_deleted: true, remaining_values: [] };
      }
      await azureDns.putRecordSet({
        auth,
        ref,
        values: remaining,
        ttl: azureDns.resolveTtl(existing.ttl),
        metadata: existing.metadata,
        condition: azureDns.unchangedSince(existing),
      });
      return { changed: true, record_set_deleted: false, remaining_values: remaining };
    });
  },
});
