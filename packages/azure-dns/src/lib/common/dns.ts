import { HttpMethod } from '@activepieces/pieces-common';
import { AzureApiError, azureClient, AzureDnsAuthValue } from './client';
import { RecordSet, RecordSetResource, recordUtils, WritableRecordType } from './records';

const DEFAULT_TTL = 3600;
const MAX_TTL = 2147483647;
const MAX_CONFLICT_RETRIES = 4;

function parseZoneId(zoneId: string): ZoneRef {
  const match =
    /^\/subscriptions\/[^/?#]+\/resourceGroups\/([^/?#]+)\/providers\/Microsoft\.Network\/dnsZones\/([^/?#]+)$/i.exec(
      zoneId.trim(),
    );
  if (!match) {
    throw new Error(
      `"${zoneId}" is not a DNS zone resource ID. Pick a zone from the list, or pass an ID like /subscriptions/.../resourceGroups/my-rg/providers/Microsoft.Network/dnsZones/contoso.com.`,
    );
  }
  return { id: match[0], resourceGroup: match[1], name: match[2] };
}

function resourceGroupPath(auth: AzureDnsAuthValue, resourceGroup: string): string {
  return `${subscriptionPath(auth)}/resourceGroups/${encodeURIComponent(resourceGroup.trim())}`;
}

function subscriptionPath(auth: AzureDnsAuthValue): string {
  return `/subscriptions/${encodeURIComponent(auth.props.subscriptionId.trim())}`;
}

function recordSetPath({ zone, type, name }: RecordSetRef): string {
  return `${zone.id}/${type}/${encodeURIComponent(name)}`;
}

async function listZones(auth: AzureDnsAuthValue): Promise<Zone[]> {
  const resourceGroup = auth.props.resourceGroup?.trim();
  const scope = resourceGroup ? resourceGroupPath(auth, resourceGroup) : subscriptionPath(auth);
  const zones = await azureClient.listAll<ZoneResource>({
    auth,
    path: `${scope}/providers/Microsoft.Network/dnsZones`,
  });
  return zones.map(toZone);
}

async function getZone(auth: AzureDnsAuthValue, zone: ZoneRef): Promise<Zone> {
  const { body } = await azureClient.request<ZoneResource>({
    auth,
    method: HttpMethod.GET,
    path: zone.id,
  });
  return toZone(body);
}

async function createZone({
  auth,
  resourceGroup,
  name,
  tags,
}: {
  auth: AzureDnsAuthValue;
  resourceGroup: string;
  name: string;
  tags: Record<string, string>;
}): Promise<Zone> {
  const zoneName = name.trim().replace(/\.$/, '');
  if (!/^[^\s/?#]+$/.test(zoneName)) {
    throw new Error(`"${name}" is not a valid zone name. Use a domain name such as contoso.com.`);
  }
  try {
    const { body } = await azureClient.request<ZoneResource>({
      auth,
      method: HttpMethod.PUT,
      path: `${resourceGroupPath(auth, resourceGroup)}/providers/Microsoft.Network/dnsZones/${encodeURIComponent(zoneName)}`,
      headers: { 'If-None-Match': '*' },
      body: { location: 'global', tags },
    });
    return toZone(body);
  } catch (error) {
    if (hasStatus(error, 412)) {
      throw new Error(`The zone ${zoneName} already exists in resource group ${resourceGroup}.`);
    }
    throw error;
  }
}

async function deleteZone(auth: AzureDnsAuthValue, zone: ZoneRef): Promise<'in_progress' | 'completed'> {
  const { status } = await azureClient.request<unknown>({
    auth,
    method: HttpMethod.DELETE,
    path: zone.id,
  });
  return status === 202 ? 'in_progress' : 'completed';
}

async function listResourceGroups(auth: AzureDnsAuthValue): Promise<string[]> {
  const pinned = auth.props.resourceGroup?.trim();
  if (pinned) return [pinned];
  const groups = await azureClient.listAll<{ name: string }>({
    auth,
    path: `${subscriptionPath(auth)}/resourcegroups`,
    apiVersion: azureClient.RESOURCES_API_VERSION,
  });
  return groups.map((group) => group.name);
}

async function listRecordSets(auth: AzureDnsAuthValue, zone: ZoneRef): Promise<RecordSet[]> {
  const resources = await azureClient.listAll<RecordSetResource>({
    auth,
    path: `${zone.id}/recordsets`,
  });
  return resources.map(recordUtils.toRecordSet);
}

async function findRecordSet(auth: AzureDnsAuthValue, ref: RecordSetRef): Promise<RecordSet | null> {
  const resource = await findRecordSetResource(auth, ref);
  return resource ? recordUtils.toRecordSet(resource) : null;
}

async function findRecordSetResource(auth: AzureDnsAuthValue, ref: RecordSetRef): Promise<RecordSetResource | null> {
  try {
    const { body } = await azureClient.request<RecordSetResource>({
      auth,
      method: HttpMethod.GET,
      path: recordSetPath(ref),
    });
    return body;
  } catch (error) {
    if (!hasStatus(error, 404)) throw error;
    // A missing zone is also a 404, and must not be mistaken for a missing record set.
    await getZone(auth, ref.zone);
    return null;
  }
}

async function putRecordSet({
  auth,
  ref,
  ttl,
  metadata,
  values,
  aliasTargetId,
  condition,
}: PutRecordSetParams): Promise<{ created: boolean; recordSet: RecordSet }> {
  const { status, body } = await azureClient.request<RecordSetResource>({
    auth,
    method: HttpMethod.PUT,
    path: recordSetPath(ref),
    headers: conditionHeaders(condition),
    body: {
      properties: {
        TTL: ttl,
        metadata,
        ...(aliasTargetId
          ? { targetResource: { id: aliasTargetId } }
          : recordUtils.toProperties(ref.type, values)),
      },
    },
  });
  return { created: status === 201, recordSet: recordUtils.toRecordSet(body) };
}

/** Writes back the properties exactly as Azure returned them, with only the metadata changed. */
async function putMetadata({
  auth,
  ref,
  resource,
  metadata,
}: {
  auth: AzureDnsAuthValue;
  ref: RecordSetRef;
  resource: RecordSetResource;
  metadata: Record<string, string>;
}): Promise<RecordSet> {
  const isAlias = recordUtils.toRecordSet(resource).alias_target_id !== null;
  const dropped = ['fqdn', 'provisioningstate', 'metadata', ...(isAlias ? [] : ['targetresource'])];
  const kept = Object.entries(resource.properties ?? {}).filter(([key]) => !dropped.includes(key.toLowerCase()));
  const { body } = await azureClient.request<RecordSetResource>({
    auth,
    method: HttpMethod.PUT,
    path: recordSetPath(ref),
    headers: resource.etag ? { 'If-Match': resource.etag } : {},
    body: { properties: { ...Object.fromEntries(kept), metadata } },
  });
  return recordUtils.toRecordSet(body);
}

async function deleteRecordSet(
  auth: AzureDnsAuthValue,
  ref: Omit<RecordSetRef, 'type'> & { type: string },
  etag?: string,
): Promise<void> {
  await azureClient.request<unknown>({
    auth,
    method: HttpMethod.DELETE,
    path: `${ref.zone.id}/${ref.type}/${encodeURIComponent(ref.name)}`,
    headers: etag ? { 'If-Match': etag } : {},
  });
}

/**
 * Re-runs a read-modify-write when another writer changed the record set in between,
 * which Azure reports as 412 because the write is conditional on the etag that was read.
 */
async function withConflictRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!hasStatus(error, 412) || attempt > MAX_CONFLICT_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100 * attempt + Math.random() * 100));
    }
  }
}

function conditionHeaders(condition: WriteCondition | undefined): Record<string, string> {
  if (condition === undefined) return {};
  return condition === 'must-not-exist' ? { 'If-None-Match': '*' } : { 'If-Match': condition.etag };
}

/** Makes a write conditional on the state that was just read. */
function unchangedSince(existing: RecordSet | null): WriteCondition | undefined {
  if (!existing) return 'must-not-exist';
  return existing.etag ? { etag: existing.etag } : undefined;
}

function resolveTtl(input: number | undefined | null, fallback?: number | null): number {
  const ttl = Number(input ?? fallback ?? DEFAULT_TTL);
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > MAX_TTL) {
    throw new Error(`TTL must be a whole number of seconds from 1 to ${MAX_TTL}, but received "${input}".`);
  }
  return ttl;
}

function hasStatus(error: unknown, status: number): boolean {
  return error instanceof AzureApiError && error.status === status;
}

function toZone(resource: ZoneResource): Zone {
  return {
    id: resource.id,
    name: resource.name,
    resource_group: /\/resourceGroups\/([^/]+)/i.exec(resource.id)?.[1] ?? null,
    record_set_count: resource.properties?.numberOfRecordSets ?? null,
    max_record_set_count: resource.properties?.maxNumberOfRecordSets ?? null,
    name_servers: (resource.properties?.nameServers ?? []).map((server) => server.replace(/\.$/, '')),
    tags: resource.tags ?? {},
    etag: resource.etag ?? null,
  };
}

export const azureDns = {
  parseZoneId,
  listZones,
  getZone,
  createZone,
  deleteZone,
  listResourceGroups,
  listRecordSets,
  findRecordSet,
  findRecordSetResource,
  putRecordSet,
  putMetadata,
  deleteRecordSet,
  withConflictRetry,
  unchangedSince,
  resolveTtl,
  hasStatus,
};

export type ZoneRef = { id: string; resourceGroup: string; name: string };

export type RecordSetRef = { zone: ZoneRef; type: WritableRecordType; name: string };

export type Zone = {
  id: string;
  name: string;
  resource_group: string | null;
  record_set_count: number | null;
  max_record_set_count: number | null;
  name_servers: string[];
  tags: Record<string, string>;
  etag: string | null;
};

type WriteCondition = 'must-not-exist' | { etag: string };

type PutRecordSetParams = {
  auth: AzureDnsAuthValue;
  ref: RecordSetRef;
  ttl: number;
  metadata: Record<string, unknown>;
  values: string[];
  aliasTargetId?: string;
  condition?: WriteCondition;
};

type ZoneResource = {
  id: string;
  name: string;
  etag?: string;
  tags?: Record<string, string>;
  properties?: {
    numberOfRecordSets?: number;
    maxNumberOfRecordSets?: number;
    nameServers?: string[];
  };
};
