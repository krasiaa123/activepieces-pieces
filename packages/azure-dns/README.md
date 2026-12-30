# Azure DNS piece for Activepieces

Manage public DNS zones and records in Azure DNS from Activepieces flows.

Supported record types: A, AAAA, CAA, CNAME, MX, NS, PTR, SRV and TXT. Azure Private DNS zones are not supported.

Requires Activepieces 0.86.0 or later.

## Install

In Activepieces, open the piece management page, click Install Piece and enter:

- Package Type: NPM Registry
- Piece Name: `@krasiaa123/piece-azure-dns`
- Piece Version: the latest version shown on npm

## Connection

The piece signs in with a service principal. To create one with the Azure CLI:

```bash
az ad sp create-for-rbac --name activepieces-dns \
  --role "DNS Zone Contributor" \
  --scopes /subscriptions/<subscription-id>/resourceGroups/<resource-group>
```

| Field | Value |
|---|---|
| Tenant ID | `tenant` from the output |
| Client ID | `appId` from the output |
| Client Secret | `password` from the output |
| Subscription ID | The subscription that contains the zones |
| Resource Group | Optional. Set it if the role covers a single resource group |
| Azure Cloud | Global, US Government or China |

The Reader role is enough if you only read records.

## Actions

| Action | Description |
|---|---|
| Create or Replace Record Set | Sets all values of a record set. Creates it if needed |
| Add Record | Adds one value and keeps the others |
| Remove Record | Removes one value. Removing the last one deletes the record set |
| Update Record Set Metadata | Adds, updates or removes metadata. Values and TTL stay the same |
| Delete Record Set | Deletes a record set with all its values |
| Get Record Set | Gets one record set by name and type |
| List Record Sets | Lists record sets, with filters for type, name, value and metadata |
| List DNS Zones | Lists the zones the connection can see |
| Get DNS Zone | Gets one zone and its name servers |
| Create DNS Zone | Creates a zone in an existing resource group |
| Delete DNS Zone | Deletes a zone and all its records. The zone name must be typed again to confirm |
| Custom API Call | Calls any Azure Resource Manager endpoint |

## Trigger

Record Set Changed starts a flow when a record set is created, updated or deleted. It polls the zone and compares it with the previous state. Several changes to the same record set between two polls arrive as one event.

## Record values

Each value is one line of text. Actions return values in the same format.

| Type | Example |
|---|---|
| A | `203.0.113.10` |
| AAAA | `2001:db8::10` |
| CNAME, NS, PTR | `target.contoso.com` |
| MX | `10 mail.contoso.com` |
| SRV | `10 5 5060 sip.contoso.com` |
| CAA | `0 issue letsencrypt.org` |
| TXT | `v=spf1 -all` |

Do not put quotes around TXT values. Values over 255 characters are split automatically.

For the record name, use `www`, `www.contoso.com`, or `@` for the zone itself.

## Metadata filter

In List Record Sets, all metadata pairs must match. Use `*` as the value to match any value of a key. Case is ignored.

## Concurrent changes

Record updates use etags. If a record set changes while a step is updating it, the step reads it again and retries.

## Disclaimer

This is a community piece. It is not made or endorsed by Microsoft or Activepieces. Azure and the Azure DNS icon belong to Microsoft.
