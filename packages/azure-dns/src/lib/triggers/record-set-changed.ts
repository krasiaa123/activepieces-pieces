import { createHash } from 'node:crypto';
import { createTrigger, Property, TriggerStrategy } from '@activepieces/pieces-framework';
import { azureDnsAuth } from '../auth';
import { azureDns } from '../common/dns';
import { dnsProps } from '../common/props';
import { RecordSet } from '../common/records';

const SNAPSHOT_KEY = 'snapshot';

// Azure DNS offers no change feed, so each poll is compared with a fingerprint per record set.
export const recordSetChangedTrigger = createTrigger({
  auth: azureDnsAuth,
  name: 'record_set_changed',
  classification: 'READ',
  displayName: 'Record Set Changed',
  description: 'Triggers when a record set in a zone is created, updated or deleted.',
  aiMetadata: {
    description:
      'Fires once per record set that was created, updated or deleted in an Azure DNS zone since the last check, whoever made the change. Several changes to the same record set between two checks arrive as one event.',
  },
  props: {
    zone: dnsProps.zone(),
    change_types: Property.StaticMultiSelectDropdown({
      displayName: 'Changes',
      description: 'Which changes start the flow. Leave empty for all.',
      required: false,
      options: {
        options: [
          { label: 'Created', value: 'created' },
          { label: 'Updated', value: 'updated' },
          { label: 'Deleted', value: 'deleted' },
        ],
      },
    }),
    record_types: dnsProps.anyRecordTypes('Only watch these types. Leave empty for all types.'),
  },
  sampleData: {
    change: 'updated',
    id: '/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-dns/providers/Microsoft.Network/dnszones/contoso.com/A/www',
    name: 'www',
    fqdn: 'www.contoso.com',
    type: 'A',
    ttl: 3600,
    values: ['203.0.113.10', '203.0.113.11'],
    values_text: '203.0.113.10\n203.0.113.11',
    alias_target_id: null,
    metadata: {},
    etag: '00000000-0000-0000-0000-000000000000',
  },
  type: TriggerStrategy.POLLING,
  async onEnable(context) {
    // On a piece upgrade the old snapshot stays valid; replacing it would lose pending changes.
    if (context.isRepublish && (await context.store.get<Snapshot>(SNAPSHOT_KEY))) return;
    const zone = azureDns.parseZoneId(context.propsValue.zone);
    await context.store.put(SNAPSHOT_KEY, toSnapshot(await azureDns.listRecordSets(context.auth, zone)));
  },
  async onDisable(context) {
    await context.store.delete(SNAPSHOT_KEY);
  },
  async run(context) {
    const { zone: zoneId, change_types, record_types } = context.propsValue;
    const zone = azureDns.parseZoneId(zoneId);
    const recordSets = await azureDns.listRecordSets(context.auth, zone);
    const previous = await context.store.get<Snapshot>(SNAPSHOT_KEY);
    const current = toSnapshot(recordSets);
    const changes = previous ? diff({ previous, current, recordSets, zoneName: zone.name }) : [];
    if (!previous || changes.length > 0) {
      await context.store.put(SNAPSHOT_KEY, current);
    }
    return changes.filter(
      (item) =>
        (!change_types?.length || change_types.includes(item.change)) &&
        (!record_types?.length || record_types.includes(item.type)),
    );
  },
  async test(context) {
    const { zone, record_types } = context.propsValue;
    const recordSets = await azureDns.listRecordSets(context.auth, azureDns.parseZoneId(zone));
    return recordSets
      .filter((recordSet) => !record_types?.length || record_types.includes(recordSet.type))
      .slice(0, 5)
      .map((recordSet) => ({ change: 'updated', ...recordSet }));
  },
});

function diff({ previous, current, recordSets, zoneName }: DiffParams): Change[] {
  const changes: Change[] = [];
  for (const recordSet of recordSets) {
    const key = keyOf(recordSet);
    const before = previous[key];
    if (before !== current[key]) {
      changes.push({ change: before === undefined ? 'created' : 'updated', ...recordSet });
    }
  }
  for (const key of Object.keys(previous)) {
    if (current[key] === undefined) {
      const separator = key.indexOf('/');
      const name = key.slice(separator + 1);
      changes.push({
        change: 'deleted',
        id: null,
        name,
        fqdn: name === '@' ? zoneName : `${name}.${zoneName}`,
        type: key.slice(0, separator),
        ttl: null,
        values: [],
        values_text: '',
        alias_target_id: null,
        metadata: {},
        etag: null,
      });
    }
  }
  return changes;
}

function toSnapshot(recordSets: RecordSet[]): Snapshot {
  return Object.fromEntries(recordSets.map((recordSet) => [keyOf(recordSet), fingerprint(recordSet)]));
}

function keyOf(recordSet: RecordSet): string {
  return `${recordSet.type}/${recordSet.name.toLowerCase()}`;
}

/** Short on purpose: a zone can hold 10,000 record sets and a stored value is limited to 512 KB. */
function fingerprint({ ttl, values, alias_target_id, metadata }: RecordSet): string {
  const content = [ttl, [...values].sort(), alias_target_id, Object.entries(metadata).sort(([a], [b]) => (a < b ? -1 : 1))];
  return createHash('sha256').update(JSON.stringify(content)).digest('base64url').slice(0, 10);
}

type Snapshot = Record<string, string>;

type Change = Omit<RecordSet, 'id'> & {
  id: string | null;
  change: 'created' | 'updated' | 'deleted';
};

type DiffParams = {
  previous: Snapshot;
  current: Snapshot;
  recordSets: RecordSet[];
  zoneName: string;
};
