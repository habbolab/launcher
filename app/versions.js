import { shell } from './shell.js';
import { kept, USUAL } from './state.js';

let versions = [];
export const knownVersions = () => versions;

// The releases openclient has a protocol for, newest first.
export async function loadVersions() {
  const [folder] = (kept.settings.gamedata || USUAL.gamedata).split('{hotel}');
  const { status, text } = await shell.request('community', {
    address: `${folder.replace(/\/$/, '')}/versions.json`,
  });
  if (status !== 200) return;
  versions = JSON.parse(text)
    .protocols.map(String)
    .sort((a, b) => b - a);
}
