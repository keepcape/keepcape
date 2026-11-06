import { registerPlugin } from '@capacitor/core';

import type { KeepcapeCapacitorPlugin } from './definitions';

const KeepcapeCapacitor = registerPlugin<KeepcapeCapacitorPlugin>('KeepcapeCapacitor', {
  web: () => import('./web').then((m) => new m.KeepcapeCapacitorWeb()),
});

export * from './definitions';
export { KeepcapeCapacitor };
