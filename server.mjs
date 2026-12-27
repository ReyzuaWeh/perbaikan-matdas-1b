import { pageMap } from './dist/server/entry.mjs';

const loadEmailRoute = pageMap.get('src/pages/api/email/send.ts');
if (loadEmailRoute) {
  await loadEmailRoute();
}
