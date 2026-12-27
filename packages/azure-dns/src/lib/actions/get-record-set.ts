import { createAction } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { dnsProps } from '../common/props';
import { recordUtils } from '../common/records';

export const getRecordSetAction = createAction({
  auth: azureDnsAuth,
  name: 'get_record_set',
  classification: 'READ',
  displayName: 'Get Record Set',
  description: 'Looks up one record by name and type, and tells you whether it exists.',
  audience: 'both',
  aiMetadata: {
    description:
      'Look up one Azure DNS record set by exact name and type. A missing record is not an error: the result has found = false. For partial matches use List Record Sets.',
    idempotent: true,
  },
  props: {
    zone: dnsProps.zone(),
    record_type: dnsProps.recordType(),
    name: dnsProps.recordName(),
  },
  async run(context) {
    const zone = azureDns.parseZoneId(context.propsValue.zone);
    const recordSet = await azureDns.findRecordSet(context.auth, {
      zone,
      type: recordUtils.assertWritableType(context.propsValue.record_type),
      name: recordUtils.toRelativeName(context.propsValue.name, zone.name),
    });
    return recordSet ? { found: true, ...recordSet } : { found: false };
  },
});
