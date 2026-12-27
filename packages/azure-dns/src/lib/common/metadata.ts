// Azure stores metadata as text pairs. Keys are matched without regard to case, so that
// "Owner" and "owner" never end up side by side on one record set.

const ANY_VALUE = '*';

function findKey(metadata: Record<string, unknown>, key: string): string | undefined {
  const wanted = key.trim().toLowerCase();
  return Object.keys(metadata).find((candidate) => candidate.toLowerCase() === wanted);
}

/** Metadata and tags only accept text values. */
function toStringMap(input: Record<string, unknown> | undefined | null): Record<string, string> {
  return Object.fromEntries(
    Object.entries(input ?? {})
      .filter(([key]) => key.trim() !== '')
      .map(([key, value]) => [key.trim(), typeof value === 'string' ? value : JSON.stringify(value ?? '')]),
  );
}

/** Adds new keys and updates existing ones, keeping their original spelling. */
function merge(current: Record<string, unknown>, changes: Record<string, string>): Record<string, string> {
  const result = toStringMap(current);
  for (const [key, value] of Object.entries(changes)) {
    result[findKey(result, key) ?? key] = value;
  }
  return result;
}

function omit(current: Record<string, unknown>, keys: string[]): Record<string, string> {
  const removed = new Set(keys.map((key) => key.trim().toLowerCase()));
  return Object.fromEntries(Object.entries(toStringMap(current)).filter(([key]) => !removed.has(key.toLowerCase())));
}

function equals(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const left = toStringMap(a);
  const right = toStringMap(b);
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key]);
}

/** True when every pair in the filter is present. An empty value or "*" only requires the key. */
function matches(metadata: Record<string, unknown>, filter: Record<string, string>): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    const found = findKey(metadata, key);
    if (found === undefined) return false;
    const wanted = expected.trim().toLowerCase();
    return wanted === '' || wanted === ANY_VALUE || String(metadata[found]).trim().toLowerCase() === wanted;
  });
}

export const metadataUtils = { toStringMap, merge, omit, equals, matches };
