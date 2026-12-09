import { loadBackend } from './data/index.js';
import { start } from './ui/app.js';

try {
  const api = await loadBackend();
  if (api.kind === 'local') document.getElementById('mode-banner').hidden = false;
  await start(api);
} catch (e) {
  console.error(e);
  document.getElementById('main').textContent = `Couldn’t start the app: ${e.message}`;
}
