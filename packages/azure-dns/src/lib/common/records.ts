import { isIPv4, isIPv6 } from 'node:net';

// Values are exchanged as zone-file style text ("10 mail.contoso.com"), one string per
// record, so the output of one step can be used directly as the input of another.

export const WRITABLE_RECORD_TYPES = ['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NS', 'PTR', 'SRV', 'TXT'] as const;
export const RECORD_TYPES = [...WRITABLE_RECORD_TYPES, 'SOA'] as const;

const TXT_STRING_MAX_BYTES = 255;

const CODECS: Record<WritableRecordType, Codec> = {
  A: {
    property: 'ARecords',
    parse: (value) => {
      if (!isIPv4(value)) throw invalid('A', value, 'an IPv4 address such as 203.0.113.10');
      return { ipv4Address: value };
    },
    format: (record) => text(record['ipv4Address']),
    canonical: (value) => value,
  },
  AAAA: {
    property: 'AAAARecords',
    parse: (value) => {
      if (!isIPv6(value) || value.includes('%')) throw invalid('AAAA', value, 'an IPv6 address such as 2001:db8::10');
      return { ipv6Address: value };
    },
    format: (record) => text(record['ipv6Address']),
    canonical: (value) => (isIPv6(value) && !value.includes('%') ? new URL(`http://[${value}]`).hostname : value),
  },
  CAA: {
    property: 'caaRecords',
    parse: (value) => {
      const match = /^(\d+)\s+(\S+)\s+(.+)$/.exec(value);
      if (!match) throw invalid('CAA', value, '"flags tag value", such as 0 issue letsencrypt.org');
      return {
        flags: integer('CAA', value, match[1], 255),
        tag: match[2],
        value: match[3].replace(/^"(.*)"$/, '$1'),
      };
    },
    format: (record) => `${text(record['flags'])} ${text(record['tag'])} ${text(record['value'])}`,
    canonical: (value) => value.replace(/^(\d+)\s+(\S+)\s+/, (_, flags, tag) => `${flags} ${tag.toLowerCase()} `),
  },
  CNAME: hostCodec('CNAME', 'CNAMERecord', 'cname'),
  MX: {
    property: 'MXRecords',
    parse: (value) => {
      const parts = value.split(/\s+/);
      if (parts.length !== 2) throw invalid('MX', value, '"preference mail-server", such as 10 mail.contoso.com');
      return {
        preference: integer('MX', value, parts[0], 65535),
        exchange: parts[1],
      };
    },
    format: (record) => `${text(record['preference'])} ${text(record['exchange'])}`,
    canonical: canonicalHost,
  },
  NS: hostCodec('NS', 'NSRecords', 'nsdname'),
  PTR: hostCodec('PTR', 'PTRRecords', 'ptrdname'),
  SRV: {
    property: 'SRVRecords',
    parse: (value) => {
      const parts = value.split(/\s+/);
      if (parts.length !== 4) throw invalid('SRV', value, '"priority weight port target", such as 10 5 5060 sip.contoso.com');
      return {
        priority: integer('SRV', value, parts[0], 65535),
        weight: integer('SRV', value, parts[1], 65535),
        port: integer('SRV', value, parts[2], 65535),
        target: parts[3],
      };
    },
    format: (record) =>
      `${text(record['priority'])} ${text(record['weight'])} ${text(record['port'])} ${text(record['target'])}`,
    canonical: canonicalHost,
  },
  TXT: {
    property: 'TXTRecords',
    parse: (value) => ({ value: splitTxt(value) }),
    format: (record) => (Array.isArray(record['value']) ? record['value'].join('') : text(record['value'])),
    canonical: (value) => value,
  },
};

function hostCodec(type: string, property: string, key: string): Codec {
  return {
    property,
    parse: (value) => {
      if (/\s/.test(value)) throw invalid(type, value, 'a single host name such as target.contoso.com');
      return { [key]: value };
    },
    format: (record) => text(record[key]),
    canonical: canonicalHost,
  };
}

function canonicalHost(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').replace(/\.$/, '');
}

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

function integer(type: string, value: string, part: string, max: number): number {
  const parsed = /^\d+$/.test(part) ? Number(part) : NaN;
  if (!(parsed <= max)) {
    throw new Error(`Invalid ${type} value "${value}": "${part}" must be a whole number from 0 to ${max}.`);
  }
  return parsed;
}

function invalid(type: string, value: string, expected: string): Error {
  return new Error(`Invalid ${type} value "${value}": expected ${expected}.`);
}

/** DNS limits each TXT string to 255 bytes; longer values (DKIM keys) are sent as several strings. */
function splitTxt(value: string): string[] {
  const chunks: string[] = [];
  let current = '';
  let bytes = 0;
  for (const char of value) {
    const size = Buffer.byteLength(char);
    if (bytes + size > TXT_STRING_MAX_BYTES) {
      chunks.push(current);
      current = '';
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  return [...chunks, current];
}

function isWritableType(type: string): type is WritableRecordType {
  return WRITABLE_RECORD_TYPES.some((candidate) => candidate === type);
}

function assertWritableType(type: string): WritableRecordType {
  const upper = type.trim().toUpperCase();
  if (!isWritableType(upper)) {
    throw new Error(`Unsupported record type "${type}". Use one of: ${WRITABLE_RECORD_TYPES.join(', ')}.`);
  }
  return upper;
}

/** Accepts the array input, or a single value mapped from another step. */
function toValues(type: WritableRecordType, input: unknown): string[] {
  const list = Array.isArray(input) ? input : input === undefined || input === null ? [] : [input];
  const values: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string' && typeof item !== 'number') {
      throw new Error(`Record values must be text, but received: ${JSON.stringify(item)}.`);
    }
    const value = type === 'TXT' ? String(item) : String(item).trim();
    if (value.trim() === '') continue;
    const key = CODECS[type].canonical(value);
    if (!seen.has(key)) {
      seen.add(key);
      values.push(value);
    }
  }
  return values;
}

function toProperties(type: WritableRecordType, values: string[]): Record<string, unknown> {
  const codec = CODECS[type];
  const records = values.map(codec.parse);
  if (type !== 'CNAME') {
    return { [codec.property]: records };
  }
  if (records.length !== 1) {
    throw new Error(`A CNAME record set holds exactly one value, but ${records.length} were given.`);
  }
  return { [codec.property]: records[0] };
}

function sameValue(type: WritableRecordType, a: string, b: string): boolean {
  // Parsing first makes "0 issue \"ca.org\"" and "0 issue ca.org" equal.
  const { parse, format, canonical } = CODECS[type];
  return canonical(format(parse(a))) === canonical(format(parse(b)));
}

function toRecordSet(resource: RecordSetResource): RecordSet {
  const type = (resource.type.split('/').pop() ?? '').toUpperCase();
  // Azure is not consistent about property casing (TTL, CAARecords / caaRecords).
  const properties = new Map(
    Object.entries(resource.properties ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const values = readValues(type, properties);
  const target = properties.get('targetresource');
  const aliasTarget = isRecord(target) && typeof target['id'] === 'string' ? target['id'] : null;
  const metadata = properties.get('metadata');
  return {
    id: resource.id,
    name: resource.name,
    fqdn: text(properties.get('fqdn')).replace(/\.$/, ''),
    type,
    ttl: typeof properties.get('ttl') === 'number' ? Number(properties.get('ttl')) : null,
    values,
    values_text: values.join('\n'),
    alias_target_id: aliasTarget,
    metadata: isRecord(metadata) ? metadata : {},
    etag: resource.etag ?? null,
  };
}

function readValues(type: string, properties: Map<string, unknown>): string[] {
  if (type === 'SOA') {
    const soa = properties.get('soarecord');
    if (!isRecord(soa)) return [];
    return [
      ['host', 'email', 'serialNumber', 'refreshTime', 'retryTime', 'expireTime', 'minimumTTL']
        .map((key) => text(soa[key]))
        .join(' '),
    ];
  }
  if (!isWritableType(type)) return [];
  const codec = CODECS[type];
  const raw = properties.get(codec.property.toLowerCase());
  const list: unknown[] = Array.isArray(raw) ? raw : [raw];
  return list.filter(isRecord).map(codec.format);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Turns "www.contoso.com", "www" or "" into the name Azure expects, relative to the zone. */
function toRelativeName(name: string | undefined, zoneName: string): string {
  const trimmed = (name ?? '').trim().replace(/\.$/, '');
  const lower = trimmed.toLowerCase();
  const zone = zoneName.toLowerCase();
  if (trimmed === '' || trimmed === '@' || lower === zone) return '@';
  return lower.endsWith(`.${zone}`) ? trimmed.slice(0, -(zone.length + 1)) : trimmed;
}

export const recordUtils = {
  assertWritableType,
  toValues,
  toProperties,
  sameValue,
  toRecordSet,
  toRelativeName,
};

export type WritableRecordType = (typeof WRITABLE_RECORD_TYPES)[number];

export type RecordSetResource = {
  id: string;
  name: string;
  type: string;
  etag?: string;
  properties?: Record<string, unknown>;
};

export type RecordSet = {
  id: string;
  name: string;
  fqdn: string;
  type: string;
  ttl: number | null;
  values: string[];
  values_text: string;
  alias_target_id: string | null;
  metadata: Record<string, unknown>;
  etag: string | null;
};

type Codec = {
  property: string;
  parse: (value: string) => Record<string, unknown>;
  format: (record: Record<string, unknown>) => string;
  canonical: (value: string) => string;
};
