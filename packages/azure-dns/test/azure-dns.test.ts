import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auth, fakeAzure, memoryStore, SUB, ZONE_ID } from './fake-azure';

// PIECE_ENTRY lets the same tests run against the packaged bundle.
const { azureDns: piece } = await import(process.env['PIECE_ENTRY'] ?? '../src/index');

let azure: ReturnType<typeof fakeAzure>;
beforeEach(() => {
  azure = fakeAzure();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllGlobals());

const run = (name: string, propsValue: any = {}, withAuth = auth): Promise<any> =>
  piece.getAction(name).run({ auth: withAuth, propsValue: { zone: ZONE_ID, ...propsValue } });
const upsert = (props: any) => run('upsert_record_set', { if_exists: 'replace', ...props });

describe('record formats', () => {
  it.each([
    ['A', ['203.0.113.10', '203.0.113.11'], { ARecords: [{ ipv4Address: '203.0.113.10' }, { ipv4Address: '203.0.113.11' }] }],
    ['AAAA', ['2001:db8::1'], { AAAARecords: [{ ipv6Address: '2001:db8::1' }] }],
    ['CAA', ['0 issue letsencrypt.org'], { caaRecords: [{ flags: 0, tag: 'issue', value: 'letsencrypt.org' }] }],
    ['CNAME', ['t.example.com'], { CNAMERecord: { cname: 't.example.com' } }],
    ['MX', ['10 mail.example.com'], { MXRecords: [{ preference: 10, exchange: 'mail.example.com' }] }],
    ['NS', ['ns1.example.com'], { NSRecords: [{ nsdname: 'ns1.example.com' }] }],
    ['PTR', ['h.example.com'], { PTRRecords: [{ ptrdname: 'h.example.com' }] }],
    ['SRV', ['10 5 5060 sip.example.com'], { SRVRecords: [{ priority: 10, weight: 5, port: 5060, target: 'sip.example.com' }] }],
    ['TXT', ['v=spf1 -all'], { TXTRecords: [{ value: ['v=spf1 -all'] }] }],
  ])('%s is sent as documented and reads back unchanged', async (record_type, values, expected) => {
    const result = await upsert({ record_type, name: 'x', values });
    expect(JSON.parse(azure.calls.at(-1)!.body).properties).toEqual({ TTL: 3600, metadata: {}, ...expected });
    expect(result).toMatchObject({ created: true, values, type: record_type, fqdn: 'x.contoso.com' });
  });

  it('splits long TXT values and joins them again', async () => {
    const long = 'k'.repeat(600);
    const result = await upsert({ record_type: 'TXT', name: 'dkim', values: [long] });
    expect(azure.sets.get('TXT/dkim').properties.TXTRecords[0].value.map((s: string) => s.length)).toEqual([255, 255, 90]);
    expect(result.values).toEqual([long]);
  });

  it.each([
    ['A', '300.1.1.1'], ['A', 'host.example.com'], ['AAAA', '203.0.113.1'], ['MX', 'mail.example.com'],
    ['MX', '70000 mail.example.com'], ['SRV', '1 2 sip.example.com'], ['CAA', 'issue ca.org'], ['CNAME', 'a b'],
  ])('rejects a bad %s value "%s" without writing', async (record_type, value) => {
    await expect(upsert({ record_type, name: 'x', values: [value] })).rejects.toThrow(`Invalid ${record_type} value`);
    expect(azure.calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});

describe('names', () => {
  it.each([['www', 'www'], ['www.contoso.com', 'www'], ['WWW.Contoso.com.', 'WWW'], ['contoso.com', '@'], ['@', '@'], ['*.apps', '*.apps']])(
    '%s becomes %s', async (name, expected) => {
      expect((await upsert({ record_type: 'A', name, values: ['203.0.113.1'] })).name).toBe(expected);
    });
});

describe('create or replace', () => {
  it('keeps TTL and metadata when they are not given, and reports previous values', async () => {
    azure.put('A', 'www', { TTL: 60, metadata: { owner: 'net' }, ARecords: [{ ipv4Address: '203.0.113.1' }] });
    const result = await upsert({ record_type: 'A', name: 'www', values: ['203.0.113.2'] });
    expect(result).toMatchObject({ created: false, ttl: 60, metadata: { owner: 'net' }, values: ['203.0.113.2'], previous_values: ['203.0.113.1'] });
  });
  it('can refuse to touch an existing set', async () => {
    azure.put('A', 'www', { TTL: 60, ARecords: [{ ipv4Address: '203.0.113.1' }] });
    await expect(upsert({ record_type: 'A', name: 'www', values: ['203.0.113.2'], if_exists: 'fail' })).rejects.toThrow('already exists');
  });
  it('writes alias records, and rejects ambiguous or empty input', async () => {
    const alias_target_id = `/subscriptions/${SUB}/resourceGroups/rg/providers/Microsoft.Network/publicIPAddresses/ip`;
    expect(await upsert({ record_type: 'A', name: '@', alias_target_id })).toMatchObject({ alias_target_id, values: [] });
    await expect(upsert({ record_type: 'A', name: '@', alias_target_id, values: ['203.0.113.1'] })).rejects.toThrow('not both');
    await expect(upsert({ record_type: 'MX', name: '@', alias_target_id })).rejects.toThrow('only supported');
    await expect(upsert({ record_type: 'A', name: 'x', values: [] })).rejects.toThrow('at least one value');
    await expect(upsert({ record_type: 'CNAME', name: 'x', values: ['a.com', 'b.com'] })).rejects.toThrow('exactly one');
    await expect(upsert({ record_type: 'A', name: 'x', values: ['203.0.113.1'], ttl: 0 })).rejects.toThrow('TTL');
  });
});

describe('add and remove', () => {
  const txt = (value: string) => ({ record_type: 'TXT', name: '@', value });

  it('adds next to existing values and is a no-op when repeated', async () => {
    azure.put('TXT', '@', { TTL: 300, metadata: { a: 'b' }, TXTRecords: [{ value: ['one'] }] });
    expect(await run('add_record', txt('two'))).toMatchObject({ changed: true, values: ['one', 'two'], ttl: 300, metadata: { a: 'b' } });
    expect(await run('add_record', txt('two'))).toMatchObject({ changed: false, values: ['one', 'two'] });
  });

  it('does not lose a value written by someone else at the same moment', async () => {
    azure.put('TXT', '@', { TTL: 300, TXTRecords: [{ value: ['one'] }] });
    azure.state.beforeWrite = () => azure.put('TXT', '@', { TTL: 300, TXTRecords: [{ value: ['one'] }, { value: ['theirs'] }] });
    expect((await run('add_record', txt('ours'))).values).toEqual(['one', 'theirs', 'ours']);
  });

  it('survives a set being created between the read and the write', async () => {
    azure.state.beforeWrite = () => azure.put('TXT', '@', { TTL: 300, TXTRecords: [{ value: ['theirs'] }] });
    expect((await run('add_record', txt('ours'))).values).toEqual(['theirs', 'ours']);
  });

  it('refuses a second CNAME value and values on an alias', async () => {
    azure.put('CNAME', 'x', { TTL: 1, CNAMERecord: { cname: 'a.com' } });
    await expect(run('add_record', { record_type: 'CNAME', name: 'x', value: 'b.com' })).rejects.toThrow('already points to a.com');
    azure.put('A', 'x', { TTL: 1, targetResource: { id: '/some/ip' } });
    await expect(run('add_record', { record_type: 'A', name: 'x', value: '203.0.113.1' })).rejects.toThrow('is an alias');
  });

  it('removes one value, then deletes the set with the last one', async () => {
    azure.put('MX', '@', { TTL: 300, MXRecords: [{ preference: 10, exchange: 'Mail.a.com.' }, { preference: 20, exchange: 'b.com' }] });
    const remove = (value: string) => run('remove_record', { record_type: 'MX', name: '@', value });
    expect(await remove('99 none.com')).toMatchObject({ changed: false });
    expect(await remove('10 mail.a.com')).toEqual({ changed: true, record_set_deleted: false, remaining_values: ['20 b.com'] });
    expect(await remove('20 b.com')).toMatchObject({ record_set_deleted: true });
    expect(azure.sets.size).toBe(0);
  });

  it('matches equivalent IPv6 and quoted CAA spellings', async () => {
    azure.put('AAAA', 'x', { TTL: 3600, AAAARecords: [{ ipv6Address: '2001:db8:0:0:0:0:0:1' }] });
    expect(await run('add_record', { record_type: 'AAAA', name: 'x', value: '2001:DB8::1' })).toMatchObject({ changed: false });
    azure.put('CAA', 'x', { TTL: 3600, CAARecords: [{ flags: 0, tag: 'issue', value: 'ca.org' }] });
    expect(await run('add_record', { record_type: 'CAA', name: 'x', value: '0 issue "ca.org"' })).toMatchObject({ changed: false });
  });
});

describe('metadata', () => {
  const update = (props: any) => run('update_record_set_metadata', { record_type: 'A', name: 'www', mode: 'merge', ...props });
  const www = (metadata: any, extra: any = {}) =>
    azure.put('A', 'www', { TTL: 60, metadata, ARecords: [{ ipv4Address: '203.0.113.1' }], ...extra });

  it('adds, updates and removes keys and leaves the rest alone', async () => {
    www({ Owner: 'net', env: 'prod', ticket: '1' });
    expect(await update({ metadata: { owner: 'dns', cost: 42 }, remove_keys: ['TICKET', 'nope'] })).toMatchObject({
      changed: true, metadata: { Owner: 'dns', env: 'prod', cost: '42' }, previous_metadata: { ticket: '1' }, ttl: 60, values: ['203.0.113.1'],
    });
    expect(azure.sets.get('A/www').properties.metadata).toEqual({ Owner: 'dns', env: 'prod', cost: '42' });
    const sent = JSON.parse(azure.calls.at(-1)!.body).properties;
    expect(Object.keys(sent).sort()).toEqual(['ARecords', 'TTL', 'metadata']);
    const writes = azure.calls.length;
    expect(await update({ metadata: { owner: 'dns' } })).toMatchObject({ changed: false });
    expect(azure.calls.slice(writes).some((c) => c.method === 'PUT')).toBe(false);
  });

  it('replaces or clears everything', async () => {
    www({ a: '1', b: '2' });
    expect((await update({ mode: 'replace', metadata: { c: '3' } })).metadata).toEqual({ c: '3' });
    expect((await update({ mode: 'replace' })).metadata).toEqual({});
  });

  it('keeps alias targets and concurrent value changes', async () => {
    www({}, { ARecords: undefined, targetResource: { id: '/some/ip' } });
    expect(await update({ metadata: { a: '1' } })).toMatchObject({ alias_target_id: '/some/ip', metadata: { a: '1' } });
    www({});
    azure.state.beforeWrite = () => www({ theirs: 'x' }, { ARecords: [{ ipv4Address: '203.0.113.99' }] });
    expect(await update({ metadata: { ours: 'y' } })).toMatchObject({ values: ['203.0.113.99'], metadata: { theirs: 'x', ours: 'y' } });
  });

  it('rejects unusable input', async () => {
    await expect(update({ metadata: { a: '1' } })).rejects.toThrow('does not exist');
    await expect(update({})).rejects.toThrow('Nothing to change');
    await expect(update({ metadata: { a: '1' }, remove_keys: ['A'] })).rejects.toThrow('both set and removed');
  });

  it('can be set while writing records', async () => {
    www({ a: '1' });
    const write = { record_type: 'A', name: 'www', values: ['203.0.113.1'], metadata: { b: '2' } };
    expect((await upsert({ ...write, metadata_mode: 'merge' })).metadata).toEqual({ a: '1', b: '2' });
    expect((await upsert(write)).metadata).toEqual({ b: '2' });
    const add = { record_type: 'A', name: 'www', value: '203.0.113.1', metadata: { c: '3' } };
    expect(await run('add_record', add)).toMatchObject({ changed: true, values: ['203.0.113.1'], metadata: { b: '2', c: '3' } });
    expect(await run('add_record', add)).toMatchObject({ changed: false });
  });

  it('filters the list', async () => {
    www({ Owner: 'Net', env: 'prod' });
    azure.put('A', 'b', { TTL: 1, metadata: { owner: 'net', env: 'test' }, ARecords: [] });
    azure.put('A', 'c', { TTL: 1, ARecords: [] });
    const names = async (metadata: any) => (await run('list_record_sets', { metadata })).map((r: any) => r.name);
    expect(await names({ owner: 'net' })).toEqual(['www', 'b']);
    expect(await names({ owner: 'net', env: 'prod' })).toEqual(['www']);
    expect(await names({ env: '*' })).toEqual(['www', 'b']);
    expect(await names({ missing: '*' })).toEqual([]);
    expect(await names({})).toHaveLength(3);
  });
});

describe('reading and deleting', () => {
  it('follows paging and filters', async () => {
    for (let i = 1; i <= 5; i++) azure.put('A', `h${i}`, { TTL: 1, ARecords: [{ ipv4Address: `203.0.113.${i}` }] });
    azure.put('TXT', 'h1', { TTL: 1, TXTRecords: [{ value: ['x'] }] });
    expect(await run('list_record_sets')).toHaveLength(6);
    expect(await run('list_record_sets', { record_types: ['TXT'] })).toHaveLength(1);
    expect((await run('list_record_sets', { value_contains: '113.4' })).map((r: any) => r.name)).toEqual(['h4']);
  });
  it('separates a missing record from a missing zone', async () => {
    expect(await run('get_record_set', { record_type: 'A', name: 'none' })).toEqual({ found: false });
    await expect(run('get_record_set', { record_type: 'A', name: 'none', zone: ZONE_ID.replace('contoso', 'gone') })).rejects.toThrow('ResourceNotFound');
  });
  it('deletes a record set once', async () => {
    azure.put('A', 'x', { TTL: 1, ARecords: [{ ipv4Address: '203.0.113.1' }] });
    expect(await run('delete_record_set', { record_type: 'A', name: 'x' })).toMatchObject({ deleted: true, values: ['203.0.113.1'] });
    expect(await run('delete_record_set', { record_type: 'A', name: 'x' })).toEqual({ deleted: false });
  });
  it('guards zone creation and deletion', async () => {
    expect(await run('list_zones')).toMatchObject([{ name: 'contoso.com', resource_group: 'rg-dns', name_servers: ['ns1.azure-dns.com'] }]);
    await expect(run('create_zone', { resource_group: 'rg-dns', name: 'contoso.com' })).rejects.toThrow('already exists');
    expect(await run('create_zone', { resource_group: 'rg-dns', name: 'new.com', tags: { n: 1 } })).toMatchObject({ tags: { n: '1' } });
    await expect(run('delete_zone', { confirm_name: 'other.com' })).rejects.toThrow('Nothing was deleted');
    expect(azure.calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(await run('delete_zone', { confirm_name: 'contoso.com' })).toMatchObject({ status: 'in_progress' });
    await expect(run('get_zone', { zone: 'contoso.com' })).rejects.toThrow('not a DNS zone resource ID');
  });
});

describe('connection', () => {
  it('validates, and explains failures without leaking the secret', async () => {
    const validate = (props: any) => piece.auth.validate({ auth: { ...auth.props, ...props } });
    expect(await validate({})).toEqual({ valid: true });
    const bad = await validate({ clientSecret: 'hunter2' });
    expect(bad.error).toContain('AADSTS7000215');
    expect(JSON.stringify([bad, vi.mocked(console.error).mock.calls.map((c) => String(c[1]))])).not.toContain('hunter2');
    azure.state.zonesStatus = 403;
    expect((await validate({})).error).toContain('DNS Zone Contributor');
  });
  describe('tokens', () => {
    // A distinct client per test keeps the module-level token cache out of the way.
    const fresh = (clientId: string) => ({ ...auth, props: { ...auth.props, clientId } });
    const logins = () => azure.calls.filter((c) => c.url.host === 'login.microsoftonline.com').length;

    it('ignores an expired token handed over by the server, and reuses its own', async () => {
      await run('list_record_sets', {}, fresh('a'));
      await run('list_record_sets', {}, fresh('a'));
      expect(logins()).toBe(1);
      expect(azure.calls.some((c) => c.headers['authorization']?.includes('expired-token'))).toBe(false);
      expect(piece.auth.refresh).toBeUndefined();
    });
    it('renews before expiry', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        await run('list_record_sets', {}, fresh('b'));
        vi.setSystemTime(Date.now() + 56 * 60_000);
        await run('list_record_sets', {}, fresh('b'));
        expect(logins()).toBe(2);
      } finally {
        vi.useRealTimers();
      }
    });
    it('recovers from a 401', async () => {
      await run('list_record_sets', {}, fresh('rotating'));
      azure.state.validToken = 'rotated';
      const write = { record_type: 'A', name: 'x', values: ['203.0.113.1'], if_exists: 'replace' };
      expect(await run('upsert_record_set', write, fresh('rotating'))).toMatchObject({ created: true });
      expect(logins()).toBe(2);
    });
    it('survives a brief sign-in outage', async () => {
      azure.state.loginFailures = 1;
      expect(await run('list_record_sets', {}, fresh('d'))).toEqual([]);
    });
    it('reports a sign-in failure as such', async () => {
      const bad = { ...auth, props: { ...auth.props, clientSecret: 'nope' } };
      await expect(run('list_record_sets', {}, bad)).rejects.toThrow(/^Microsoft Entra ID sign-in failed \(HTTP 401\): AADSTS7000215/);
    });
    it('is used by the custom API call too', async () => {
      const result = await piece.getAction('custom_api_call').run({
        auth: fresh('e'), propsValue: { url: { url: `${ZONE_ID}?api-version=2018-05-01` }, method: 'GET', headers: {}, queryParams: {} },
      });
      expect(result.status).toBe(200);
    });
  });
  it('never sends the token to a host other than Azure', async () => {
    azure.state.nextLinkHost = 'https://evil.example';
    for (const name of ['a', 'b', 'c']) azure.put('A', name, { TTL: 1, ARecords: [] });
    await expect(run('list_record_sets')).rejects.toThrow('unexpected host evil.example');
    expect(azure.calls.every((c) => c.url.host !== 'evil.example')).toBe(true);
  });
});

describe('record_set_changed trigger', () => {
  const trigger = () => piece.getTrigger('record_set_changed');
  const context = (propsValue: any = {}) => ({ auth, store: memoryStore(), propsValue: { zone: ZONE_ID, ...propsValue } }) as any;

  it('reports created, updated and deleted sets once', async () => {
    azure.put('A', 'keep', { TTL: 1, ARecords: [{ ipv4Address: '203.0.113.1' }] });
    azure.put('A', 'edit', { TTL: 1, ARecords: [{ ipv4Address: '203.0.113.2' }] });
    azure.put('A', 'gone', { TTL: 1, ARecords: [{ ipv4Address: '203.0.113.3' }] });
    const ctx = context();
    await trigger().onEnable(ctx);
    expect(await trigger().run(ctx)).toEqual([]);

    azure.put('A', 'keep', { TTL: 1, ARecords: [{ ipv4Address: '203.0.113.1' }] }); // new etag, same content
    azure.put('A', 'edit', { TTL: 1, ARecords: [{ ipv4Address: '203.0.113.9' }] });
    azure.put('TXT', 'new', { TTL: 1, TXTRecords: [{ value: ['x'] }] });
    azure.sets.delete('A/gone');
    const events = await trigger().run(ctx);
    expect(events.map((e: any) => [e.change, e.fqdn]).sort()).toEqual([
      ['created', 'new.contoso.com'], ['deleted', 'gone.contoso.com'], ['updated', 'edit.contoso.com'],
    ]);
    expect(await trigger().run(ctx)).toEqual([]);
  });

  it('applies filters and keeps the snapshot on a piece upgrade', async () => {
    const ctx = context({ change_types: ['deleted'], record_types: ['A'] });
    azure.put('A', 'x', { TTL: 1, ARecords: [{ ipv4Address: '203.0.113.1' }] });
    await trigger().onEnable(ctx);
    azure.put('A', 'y', { TTL: 1, ARecords: [{ ipv4Address: '203.0.113.1' }] });
    azure.sets.delete('A/x');
    await trigger().onEnable({ ...ctx, isRepublish: true });
    expect((await trigger().run(ctx)).map((e: any) => e.name)).toEqual(['x']);
  });

  it('fits a full 10,000 record zone in the 512 KB storage limit', async () => {
    azure.state.pageSize = 1000;
    for (let i = 0; i < 10000; i++) azure.put('CNAME', `host-${i}.region.apps`, { TTL: 1, CNAMERecord: { cname: 'a.com' } });
    const ctx = context();
    await trigger().onEnable(ctx);
    expect(JSON.stringify(await ctx.store.get('snapshot')).length).toBeLessThan(512 * 1024);
  });
});

it('ships complete metadata', () => {
  const metadata = piece.metadata();
  expect(Object.keys(metadata.actions)).toHaveLength(12);
  for (const action of Object.values<any>(metadata.actions)) expect(action.classification && action.audience).toBeTruthy();
});
