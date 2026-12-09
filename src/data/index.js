import { config } from '../config.js';

export function chosenBackend() {
  if (config.backend !== 'auto') return config.backend;
  return config.firebase?.apiKey && config.firebase?.projectId ? 'firebase' : 'local';
}

export async function loadBackend() {
  const kind = chosenBackend();
  if (kind === 'firebase') {
    const { createFirebaseBackend } = await import('./firebase.js');
    return createFirebaseBackend(config);
  }
  const { createLocalBackend } = await import('./local.js');
  return createLocalBackend();
}
