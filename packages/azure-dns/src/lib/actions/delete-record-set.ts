import { createAction } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { dnsProps } from '../common/props';
import { recordUtils } from '../common/records';

export const deleteRecordSetAction = createAction({
  auth: azureDnsAuth,
  name: 'delete_record_set',
  classification: 'DESTRUCTIVE',
  displayName: 'Delete Record Set',
  description: 'Deletes a record set with all of its values.',
  audience: 'both',
  aiMetadata: {
    description:
      'Delete an Azure DNS record set with all of its values, and return what was deleted. To remove one value and keep the others, use Remove Record. If the record set does not exist, nothing changes, so it is safe to retry.',
    idempotent: true,
  },
  props: {
    zone: dnsProps.zone(),
    record_type: dnsProps.recordType(),
    name: dnsProps.recordName(),
  },
  async run(context) {
    const { propsValue, auth } = context;
    const zone = azureDns.parseZoneId(propsValue.zone);
    const ref = {
      zone,
      type: recordUtils.assertWritableType(propsValue.record_type),
      name: recordUtils.toRelativeName(propsValue.name, zone.name),
    };
    return await azureDns.withConflictRetry(async () => {
      const existing = await azureDns.findRecordSet(auth, ref);
      if (!existing) return { deleted: false };
      await azureDns.deleteRecordSet(auth, ref, existing.etag ?? undefined);
      return { deleted: true, ...existing };
    });
  },
});
