import { createAction, Property } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { metadataUtils } from '../common/metadata';
import { dnsProps } from '../common/props';
import { recordUtils } from '../common/records';

export const updateMetadataAction = createAction({
  auth: azureDnsAuth,
  name: 'update_record_set_metadata',
  classification: 'WRITE',
  displayName: 'Update Record Set Metadata',
  description: 'Adds, updates or removes metadata on a record set without touching its values or TTL.',
  audience: 'both',
  aiMetadata: {
    description:
      'Add, update or remove key-value metadata on an existing Azure DNS record set, leaving its DNS values, TTL and alias target alone. By default other metadata keys are kept; the "replace" mode discards every key that is not given. Fails if the record set does not exist. Safe to retry.',
    idempotent: true,
  },
  props: {
    zone: dnsProps.zone(),
    record_type: dnsProps.recordType(),
    name: dnsProps.recordName(),
    mode: Property.StaticDropdown({
      displayName: 'Mode',
      required: true,
      defaultValue: 'merge',
      options: {
        options: [
          { label: 'Add or update these keys, keep the rest', value: 'merge' },
          { label: 'Replace all metadata', value: 'replace' },
        ],
      },
    }),
    metadata: Property.Object({
      displayName: 'Metadata',
      description: 'Keys and values to set, e.g. owner = platform-team. In Replace mode, leave empty to clear all metadata.',
      required: false,
    }),
    remove_keys: Property.Array({
      displayName: 'Keys to Remove',
      description: 'Metadata keys to delete, one per entry, e.g. ticket. Keys that are not there are ignored.',
      required: false,
    }),
  },
  async run(context) {
    const { propsValue, auth } = context;
    const zone = azureDns.parseZoneId(propsValue.zone);
    const type = recordUtils.assertWritableType(propsValue.record_type);
    const ref = { zone, type, name: recordUtils.toRelativeName(propsValue.name, zone.name) };
    const changes = metadataUtils.toStringMap(propsValue.metadata);
    const removeKeys = (propsValue.remove_keys ?? []).map(String).filter((key) => key.trim() !== '');
    const replace = propsValue.mode === 'replace';
    if (!replace && Object.keys(changes).length === 0 && removeKeys.length === 0) {
      throw new Error('Nothing to change: set Metadata or Keys to Remove.');
    }
    const both = Object.keys(changes).filter((key) => removeKeys.some((item) => item.trim().toLowerCase() === key.toLowerCase()));
    if (both.length > 0) {
      throw new Error(`These keys are both set and removed: ${both.join(', ')}.`);
    }

    return await azureDns.withConflictRetry(async () => {
      const resource = await azureDns.findRecordSetResource(auth, ref);
      if (!resource) {
        throw new Error(`${type} record set "${ref.name}" does not exist in ${zone.name}.`);
      }
      const existing = recordUtils.toRecordSet(resource);
      const metadata = replace ? changes : metadataUtils.omit(metadataUtils.merge(existing.metadata, changes), removeKeys);
      if (metadataUtils.equals(existing.metadata, metadata)) {
        return { changed: false, ...existing, previous_metadata: existing.metadata };
      }
      const updated = await azureDns.putMetadata({ auth, ref, resource, metadata });
      return { changed: true, ...updated, previous_metadata: existing.metadata };
    });
  },
});
