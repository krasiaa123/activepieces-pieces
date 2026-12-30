import { createCustomApiCallAction } from '@activepieces/pieces-common';
import { createPiece, PieceCategory } from '@activepieces/pieces-framework';
import { addRecordAction } from './lib/actions/add-record';
import { createZoneAction } from './lib/actions/create-zone';
import { deleteRecordSetAction } from './lib/actions/delete-record-set';
import { deleteZoneAction } from './lib/actions/delete-zone';
import { getRecordSetAction } from './lib/actions/get-record-set';
import { getZoneAction } from './lib/actions/get-zone';
import { listRecordSetsAction } from './lib/actions/list-record-sets';
import { listZonesAction } from './lib/actions/list-zones';
import { removeRecordAction } from './lib/actions/remove-record';
import { updateMetadataAction } from './lib/actions/update-metadata';
import { upsertRecordSetAction } from './lib/actions/upsert-record-set';
import { azureDnsAuth } from './lib/auth';
import { azureClient } from './lib/common/client';
import { recordSetChangedTrigger } from './lib/triggers/record-set-changed';

// Embedded so the piece also shows its icon on servers without internet access.
const LOGO =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTQiIGZpbGw9IiMwYjVjYWQiLz48ZyBmaWxsPSJub25lIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMyI+PGNpcmNsZSBjeD0iMzIiIGN5PSIyNSIgcj0iMTUiLz48ZWxsaXBzZSBjeD0iMzIiIGN5PSIyNSIgcng9IjYuNSIgcnk9IjE1Ii8+PHBhdGggZD0iTTE3IDI1aDMwIi8+PC9nPjx0ZXh0IHg9IjMyIiB5PSI1NSIgZm9udC1mYW1pbHk9IkFyaWFsLHNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMTIiIGZvbnQtd2VpZ2h0PSI3MDAiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZpbGw9IiNmZmYiPkROUzwvdGV4dD48L3N2Zz4=';

export const azureDns = createPiece({
  displayName: 'Azure DNS',
  description: 'Manage public DNS zones and records hosted in Azure DNS.',
  minimumSupportedRelease: '0.86.0',
  logoUrl: LOGO,
  categories: [PieceCategory.DEVELOPER_TOOLS],
  authors: ['krasiaa123'],
  auth: azureDnsAuth,
  actions: [
    upsertRecordSetAction,
    addRecordAction,
    removeRecordAction,
    updateMetadataAction,
    deleteRecordSetAction,
    getRecordSetAction,
    listRecordSetsAction,
    listZonesAction,
    getZoneAction,
    createZoneAction,
    deleteZoneAction,
    createCustomApiCallAction({
      auth: azureDnsAuth,
      description: 'Call any Azure Resource Manager endpoint. Add the api-version query parameter, e.g. 2018-05-01 for Azure DNS.',
      baseUrl: (auth) => (auth ? azureClient.managementUrl(auth.props) : 'https://management.azure.com'),
      authMapping: async (auth) => ({ Authorization: `Bearer ${await azureClient.getAccessToken(auth.props)}` }),
    }),
  ],
  triggers: [recordSetChangedTrigger],
});
