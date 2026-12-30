import { vi } from 'vitest';

export const SUB = '11111111-1111-1111-1111-111111111111';
export const ZONE_ID = `/subscriptions/${SUB}/resourceGroups/rg-dns/providers/Microsoft.Network/dnszones/contoso.com`;

/** In-memory Azure Resource Manager with the etag rules documented for Azure DNS. */
export function fakeAzure() {
  const sets = new Map<string, any>();
  const calls: { method: string; url: URL; headers: Record<string, string>; body: any }[] = [];
  const state = { version: 0, pageSize: 2, beforeWrite: undefined as undefined | (() => void), zonesStatus: 200, validToken: 'tok', loginFailures: 0, nextLinkHost: 'https://management.azure.com' };

  const put = (type: string, name: string, properties: any) => {
    const key = `${type}/${name}`;
    const resource = {
      id: `${ZONE_ID}/${key}`, name, type: `Microsoft.Network/dnszones/${type}`, etag: `e${++state.version}`,
      properties: { targetResource: {}, ...properties, fqdn: name === '@' ? 'contoso.com.' : `${name}.contoso.com.`, provisioningState: 'Succeeded' },
    };
    sets.set(key, resource);
    return resource;
  };
  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status });
  const fail = (status: number, code: string) => reply(status, { error: { code, message: `${code} message` } });

  vi.stubGlobal('fetch', async (input: string, init: any) => {
    const url = new URL(input);
    const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ method: init.method, url, headers, body: init.body });
    if (url.host === 'login.microsoftonline.com') {
      if (state.loginFailures-- > 0) return reply(503, {});
      return new URLSearchParams(init.body).get('client_secret') === 'good'
        ? reply(200, { access_token: state.validToken, expires_in: 3599 })
        : reply(401, { error: 'invalid_client', error_description: 'AADSTS7000215: Invalid client secret provided.\r\nTrace ID: x' });
    }
    if (headers['authorization'] !== `Bearer ${state.validToken}`) return fail(401, 'ExpiredAuthenticationToken');
    if (!url.searchParams.get('api-version')) return fail(400, 'MissingApiVersionParameter');
    const path = url.pathname.toLowerCase();
    if (/\/dnszones$/.test(path)) {
      return state.zonesStatus === 200 ? reply(200, { value: [{ id: ZONE_ID, name: 'contoso.com', properties: { numberOfRecordSets: 1, nameServers: ['ns1.azure-dns.com.'] } }] }) : fail(state.zonesStatus, 'AuthorizationFailed');
    }
    const zone = ZONE_ID.toLowerCase();
    if (!path.startsWith(zone)) {
      if (init.method === 'PUT') return reply(201, { id: url.pathname, name: 'new.com', tags: JSON.parse(init.body).tags });
      return fail(404, 'ResourceNotFound');
    }
    const rest = url.pathname.slice(ZONE_ID.length + 1);
    if (rest === '') {
      if (init.method === 'DELETE') return reply(202);
      if (init.method === 'PUT') return headers['if-none-match'] === '*' ? fail(412, 'PreconditionFailed') : reply(200, {});
      return reply(200, { id: ZONE_ID, name: 'contoso.com', properties: {} });
    }
    if (rest === 'recordsets') {
      const skip = Number(url.searchParams.get('$skipToken') ?? 0);
      const all = [...sets.values()];
      const next = skip + state.pageSize;
      return reply(200, {
        value: all.slice(skip, next),
        ...(next < all.length ? { nextLink: `${state.nextLinkHost}${ZONE_ID}/recordsets?api-version=2018-05-01&$skipToken=${next}` } : {}),
      });
    }
    const [type, rawName] = rest.split('/');
    const name = decodeURIComponent(rawName);
    if (init.method !== 'GET') {
      const hook = state.beforeWrite;
      state.beforeWrite = undefined;
      hook?.();
    }
    const existing = sets.get(`${type}/${name}`);
    if (init.method === 'GET') return existing ? reply(200, existing) : fail(404, 'NotFound');
    if (headers['if-none-match'] === '*' && existing) return fail(412, 'PreconditionFailed');
    if (headers['if-match'] && headers['if-match'] !== existing?.etag) return fail(412, 'PreconditionFailed');
    if (init.method === 'DELETE') return reply(sets.delete(`${type}/${name}`) ? 200 : 204);
    return reply(existing ? 200 : 201, put(type, name, JSON.parse(init.body).properties));
  });

  return { sets, calls, state, put };
}

export const auth = {
  type: 'CUSTOM_AUTH', access_token: 'expired-token-stored-by-the-server',
  props: { cloud: 'public', tenantId: 't', clientId: 'c', clientSecret: 'good', subscriptionId: SUB },
} as any;

export function memoryStore() {
  const data = new Map<string, any>();
  return {
    get: async (key: string) => data.get(key) ?? null,
    put: async (key: string, value: any) => { data.set(key, JSON.parse(JSON.stringify(value))); return value; },
    delete: async (key: string) => void data.delete(key),
  };
}
