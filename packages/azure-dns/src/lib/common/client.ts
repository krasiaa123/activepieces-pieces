import { httpClient, HttpError, HttpMethod } from '@activepieces/pieces-common';

const DNS_API_VERSION = '2018-05-01';
const RESOURCES_API_VERSION = '2021-04-01';
const REQUEST_TIMEOUT_MS = 30000;

const CLOUDS = {
  public: {
    login: 'https://login.microsoftonline.com',
    management: 'https://management.azure.com',
  },
  usgov: {
    login: 'https://login.microsoftonline.us',
    management: 'https://management.usgovcloudapi.net',
  },
  china: {
    login: 'https://login.chinacloudapi.cn',
    management: 'https://management.chinacloudapi.cn',
  },
} as const;

export class AzureApiError extends Error {
  constructor(
    message: string,
    public readonly status: number | undefined,
  ) {
    super(message);
    this.name = 'AzureApiError';
  }
}

function endpoints(credentials: AzureDnsCredentials) {
  return CLOUDS[credentials.cloud as keyof typeof CLOUDS] ?? CLOUDS.public;
}

function managementUrl(credentials: AzureDnsCredentials): string {
  return endpoints(credentials).management;
}

async function getAccessToken(
  credentials: AzureDnsCredentials,
): Promise<{ access_token: string; expires_in: number }> {
  const { login, management } = endpoints(credentials);
  try {
    const response = await httpClient.sendRequest<{
      access_token: string;
      expires_in: number | string;
    }>({
      method: HttpMethod.POST,
      url: `${login}/${encodeURIComponent(credentials.tenantId.trim())}/oauth2/v2.0/token`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: {
        grant_type: 'client_credentials',
        client_id: credentials.clientId.trim(),
        client_secret: credentials.clientSecret.trim(),
        scope: `${management}/.default`,
      },
      timeout: REQUEST_TIMEOUT_MS,
      // Without this the client secret would end up in logged errors.
      redactBodyInErrors: true,
    });
    return {
      access_token: response.body.access_token,
      expires_in: Number(response.body.expires_in),
    };
  } catch (error) {
    throw toAzureError(error, 'Microsoft Entra ID sign-in failed');
  }
}

async function request<T>({
  auth,
  method,
  path,
  apiVersion = DNS_API_VERSION,
  body,
  headers,
}: RequestParams): Promise<{ status: number; body: T }> {
  if (!auth.access_token) {
    throw new AzureApiError(
      'The connection has no access token. Reconnect Azure DNS and try again.',
      undefined,
    );
  }
  const url = new URL(path, managementUrl(auth.props));
  if (url.origin !== managementUrl(auth.props)) {
    // nextLink comes from a response: never send the token to another host.
    throw new AzureApiError(`Refusing to call unexpected host ${url.host}.`, undefined);
  }
  if (!url.searchParams.has('api-version')) {
    url.searchParams.set('api-version', apiVersion);
  }
  try {
    const response = await httpClient.sendRequest<T & object>({
      method,
      url: url.toString(),
      headers: { ...headers, Authorization: `Bearer ${auth.access_token}` },
      body,
      timeout: REQUEST_TIMEOUT_MS,
      // Only reads are retried: a replayed conditional write would report a false conflict.
      retries: method === HttpMethod.GET ? 2 : 0,
    });
    return { status: response.status, body: response.body };
  } catch (error) {
    throw toAzureError(error, 'Azure DNS request failed');
  }
}

async function listAll<T>(
  params: Pick<RequestParams, 'auth' | 'path' | 'apiVersion'>,
): Promise<T[]> {
  const items: T[] = [];
  let next: string | undefined = params.path;
  while (next) {
    const page: { body: { value?: T[]; nextLink?: string } } = await request({
      ...params,
      method: HttpMethod.GET,
      path: next,
    });
    items.push(...(page.body.value ?? []));
    next = page.body.nextLink || undefined;
  }
  return items;
}

function toAzureError(error: unknown, prefix: string): AzureApiError {
  if (!(error instanceof HttpError)) {
    const reason = error instanceof Error ? error.message : String(error);
    return new AzureApiError(`${prefix}: ${reason}`, undefined);
  }
  const { status, body } = error.response;
  return new AzureApiError(
    `${prefix} (HTTP ${status}): ${describeBody(body)}${hint(status)}`,
    status,
  );
}

function describeBody(body: unknown): string {
  if (typeof body !== 'object' || body === null) {
    return typeof body === 'string' && body.length > 0
      ? body.slice(0, 300)
      : 'no details returned.';
  }
  // Entra ID: { error: 'invalid_client', error_description: 'AADSTS...' }
  if ('error_description' in body && typeof body.error_description === 'string') {
    return body.error_description.split(/\r?\n/)[0];
  }
  // Resource Manager: { error: { code, message } }, occasionally without the wrapper.
  const detail = 'error' in body && typeof body.error === 'object' && body.error !== null ? body.error : body;
  const code = 'code' in detail ? String(detail.code) : undefined;
  const message = 'message' in detail ? String(detail.message) : undefined;
  return [code, message].filter(Boolean).join(': ') || JSON.stringify(body).slice(0, 300);
}

function hint(status: number): string {
  switch (status) {
    case 403:
      return ' Check that the app registration has the "DNS Zone Contributor" role on the zone or its resource group.';
    case 429:
      return ' Azure is throttling requests; wait a moment and retry.';
    default:
      return '';
  }
}

export const azureClient = {
  RESOURCES_API_VERSION,
  managementUrl,
  getAccessToken,
  request,
  listAll,
};

export type AzureDnsCredentials = {
  cloud: string;
  tenantId: string;
  clientId: string;
  clientSecret: string;
  subscriptionId: string;
  resourceGroup?: string;
};

export type AzureDnsAuthValue = {
  access_token?: string;
  props: AzureDnsCredentials;
};

type RequestParams = {
  auth: AzureDnsAuthValue;
  method: HttpMethod;
  /** Path below the management endpoint, or an absolute nextLink. */
  path: string;
  apiVersion?: string;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
};
