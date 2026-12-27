import { createPiece, PieceAuth, PieceCategory } from '@activepieces/pieces-framework';
import { waitForSecondAction } from './lib/actions/wait-for-second';
import { cronWithSecondsTrigger } from './lib/triggers/cron-with-seconds';
import { everyXSecondsTrigger } from './lib/triggers/every-x-seconds';

const LOGO =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTQiIGZpbGw9IiM1YjNmZDYiLz48ZyBmaWxsPSJub25lIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMy41IiBzdHJva2UtbGluZWNhcD0icm91bmQiPjxjaXJjbGUgY3g9IjMyIiBjeT0iMzUiIHI9IjE3Ii8+PHBhdGggZD0iTTI3IDEwaDEwTTMyIDEwdjhNMzIgMzVWMjRNNDYgMTlsMy0zIi8+PC9nPjwvc3ZnPg==';

export const scheduleSeconds = createPiece({
  displayName: 'Schedule (Seconds)',
  description: 'Run flows on intervals shorter than a minute.',
  minimumSupportedRelease: '0.82.0',
  logoUrl: LOGO,
  categories: [PieceCategory.CORE],
  authors: ['krasiaa123'],
  auth: PieceAuth.None(),
  actions: [waitForSecondAction],
  triggers: [everyXSecondsTrigger, cronWithSecondsTrigger],
});
