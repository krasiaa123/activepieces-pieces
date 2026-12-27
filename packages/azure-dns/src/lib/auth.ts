import { PieceAuth, Property } from '@activepieces/pieces-framework';
import { azureClient } from './common/client';
import { azureDns } from './common/dns';

export const azureDnsAuth = PieceAuth.CustomAuth({
  displayName: 'Service Principal',
  description: `Connect with a Microsoft Entra ID app registration (service principal). Access tokens are requested and renewed automatically.

1. In the [Azure portal](https://portal.azure.com), open **Microsoft Entra ID → App registrations → New registration** and create an app. No redirect URI is needed.
2. On the app's **Overview** page, copy the **Application (client) ID** and **Directory (tenant) ID**.
3. Under **Certificates & secrets → New client secret**, create a secret and copy its **Value** (not the Secret ID).
4. Open the DNS zone, or the resource group that holds your zones, and go to **Access control (IAM) → Add role assignment**. Assign **DNS Zone Contributor** to the app. For read-only use, **Reader** is enough.
5. Copy the **Subscription ID** from the zone's **Overview** page.`,
  required: true,
  props: {
    tenantId: Property.ShortText({
      displayName: 'Tenant ID',
      description: 'Directory (tenant) ID, e.g. 72f988bf-86f1-41af-91ab-2d7cd011db47, or a verified domain such as contoso.onmicrosoft.com.',
      required: true,
    }),
    clientId: Property.ShortText({
      displayName: 'Client ID',
      description: 'Application (client) ID of the app registration.',
      required: true,
    }),
    clientSecret: PieceAuth.SecretText({
      displayName: 'Client Secret',
      description: 'The Value of the client secret, not the Secret ID.',
      required: true,
    }),
    subscriptionId: Property.ShortText({
      displayName: 'Subscription ID',
      description: 'ID of the Azure subscription that contains your DNS zones.',
      required: true,
    }),
    resourceGroup: Property.ShortText({
      displayName: 'Resource Group',
      description: 'Optional. Lists only the zones in this resource group. Set it when the app only has a role on one resource group and zones do not show up.',
      required: false,
    }),
    cloud: Property.StaticDropdown({
      displayName: 'Azure Cloud',
      required: true,
      defaultValue: 'public',
      options: {
        options: [
          { label: 'Azure (global)', value: 'public' },
          { label: 'Azure US Government', value: 'usgov' },
          { label: 'Azure China (21Vianet)', value: 'china' },
        ],
      },
    }),
  },
  validate: async ({ auth }) => {
    try {
      const { access_token } = await azureClient.getAccessToken(auth);
      await azureDns.listZones({ access_token, props: auth });
      return { valid: true };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
  refresh: {
    generate: async ({ auth }) => azureClient.getAccessToken(auth),
    defaultExpiresIn: 3600,
  },
});
