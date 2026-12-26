import { shell } from './shell.js';
import { kept } from './state.js';

let versions = [];
export const knownVersions = () => versions;

// The releases openclient has a protocol for, newest first.
export async function loadVersions() {
  const address = `${(kept.settings.gamedata || 'https://habbolab.github.io/gamedata/{hotel}').split('{hotel}')[0].replace(/\/$/, '')}/versions.json`;
  const { status, text } = await shell.request('community', { address });
  if (status === 200)
    versions = JSON.parse(text)
      .protocols.map(String)
      .sort((a, b) => b - a);
}
