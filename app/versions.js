import { html } from './dom.js';
import { ask } from './shell.js';
import { kept, USUAL } from './state.js';

let versions = [];
// The one that is chosen is always among them, also when the list is not there.
export const versionOptions = (chosen) =>
  html`<option value="">Latest</option>
    ${[...new Set([chosen, ...versions])].filter(Boolean).map((version) => html`<option ${version === chosen && 'selected'}>${version}</option>`)}`;

// The releases openclient has a protocol for, newest first.
export async function loadVersions() {
  const [folder] = (kept.settings.gamedata || USUAL.gamedata).split('{hotel}');
  const list = JSON.parse(await ask(`${folder.replace(/\/$/, '')}/versions.json`));
  versions = list.protocols.map(String).sort((a, b) => b - a);
}
