import { createAction, Property } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { metadataUtils } from '../common/metadata';
import { dnsProps } from '../common/props';
import { recordUtils } from '../common/records';

export const upsertRecordSetAction = createAction({
  auth: azureDnsAuth,
  name: 'upsert_record_set',
  classification: 'WRITE',
  displayName: 'Create or Replace Record Set',
  description: 'Sets the complete list of values for a name and type, creating the record set if needed.',
  audience: 'both',
  aiMetadata: {
    description:
      'Set the full list of values of an Azure DNS record set, creating it if it does not exist. Existing values that are not in the list are removed; to add or remove a single value and keep the rest, use Add Record or Remove Record. Safe to retry unless If Record Set Exists is "fail".',
    idempotent: true,
  },
  props: {
    zone: dnsProps.zone(),
    record_type: dnsProps.recordType(),
    name: dnsProps.recordName(),
    values: Property.Array({
      displayName: 'Values',
      description: `One entry per record. Leave empty only when you set an Alias Target.\n\n${dnsProps.VALUE_FORMATS}`,
      required: false,
    }),
    ttl: dnsProps.ttl('How long resolvers cache the record. Leave empty to keep the current TTL, or to use 3600 for a new record set.'),
    if_exists: Property.StaticDropdown({
      displayName: 'If Record Set Exists',
      required: true,
      defaultValue: 'replace',
      options: {
        options: [
          { label: 'Replace its values', value: 'replace' },
          { label: 'Fail and change nothing', value: 'fail' },
        ],
      },
    }),
    alias_target_id: Property.ShortText({
      displayName: 'Alias Target Resource ID',
      description: 'For A, AAAA and CNAME only. Resource ID of a public IP, Traffic Manager profile, Front Door or CDN endpoint, or another record set in the zone. Use it instead of Values.',
      required: false,
      advanced: true,
    }),
    metadata: Property.Object({
      displayName: 'Metadata',
      description: 'Key-value notes stored with the record set, e.g. owner = platform-team. Leave empty to keep the current metadata.',
      required: false,
    }),
    metadata_mode: Property.StaticDropdown({
      displayName: 'Metadata Mode',
      description: 'What happens to metadata already on the record set when you fill in Metadata.',
      required: false,
      defaultValue: 'replace',
      options: {
        options: [
          { label: 'Replace all metadata', value: 'replace' },
          { label: 'Add or update these keys, keep the rest', value: 'merge' },
        ],
      },
    }),
  },
  async run(context) {
    const { propsValue, auth } = context;
    const zone = azureDns.parseZoneId(propsValue.zone);
    const type = recordUtils.assertWritableType(propsValue.record_type);
    const ref = { zone, type, name: recordUtils.toRelativeName(propsValue.name, zone.name) };
    const values = recordUtils.toValues(type, propsValue.values);
    const aliasTargetId = propsValue.alias_target_id?.trim() || undefined;
    if (aliasTargetId && values.length > 0) {
      throw new Error('Set either Values or an Alias Target Resource ID, not both.');
    }
    if (aliasTargetId && !['A', 'AAAA', 'CNAME'].includes(type)) {
      throw new Error(`Alias targets are only supported for A, AAAA and CNAME records, not ${type}.`);
    }
    if (!aliasTargetId && values.length === 0) {
      throw new Error('Add at least one value. To remove the record set, use Delete Record Set.');
    }
    const metadata = metadataUtils.toStringMap(propsValue.metadata);

    return await azureDns.withConflictRetry(async () => {
      const existing = await azureDns.findRecordSet(auth, ref);
      if (existing && propsValue.if_exists === 'fail') {
        throw new Error(`${type} record set "${ref.name}" already exists in ${zone.name}. Nothing was changed.`);
      }
      const { created, recordSet } = await azureDns.putRecordSet({
        auth,
        ref,
        values,
        aliasTargetId,
        ttl: azureDns.resolveTtl(propsValue.ttl, existing?.ttl),
        metadata:
          Object.keys(metadata).length > 0 && propsValue.metadata_mode !== 'merge'
            ? metadata
            : metadataUtils.merge(existing?.metadata ?? {}, metadata),
        condition: azureDns.unchangedSince(existing),
      });
      return { created, ...recordSet, previous_values: existing?.values ?? [] };
    });
  },
});
