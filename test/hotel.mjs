// A made-up Habbo inside the launcher: every session it makes gets its answers from here.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

export const LOOKS = [
  'hr-831-45.hd-180-2.ch-215-92.lg-280-82.sh-300-64.ha-1003-85',
  'hr-515-33.hd-600-1.ch-635-70.lg-716-66.sh-735-68',
  'hr-115-42.hd-195-19.ch-255-66.lg-275-110.sh-305-62.ea-1401-62',
  'hr-890-45.hd-629-8.ch-665-76.lg-696-81.sh-730-62.ha-1012-110',
];
export const avatars = (names, more = {}) =>
  names.map((name, index) => ({
    uniqueId: `hhnl-${name}`,
    name,
    figureString: LOOKS[index % LOOKS.length],
    motto: `${name} & co <b>`,
    habboClubMember: index === 0,
    buildersClubMember: false,
    banned: false,
    creationTime: '2014-03-12T10:00:00.000+0000',
    lastWebAccess: new Date(Date.now() - index * 86_400_000).toISOString(),
    ...more,
  }));

const CLIENT = `<!doctype html><title>client</title><script>
const list = [{ id: 'settings', core: true, builtIn: true, name: 'Settings', version: '1' }];
const store = [{ id: 'outfits', name: 'Outfits', description: 'Save the looks you like', version: '1.1.0', source: 's', commit: 'c' }];
globalThis.oc = { extensions: { list: async () => list, store: async () => store, install: async (source, { id }) => list.push({ ...store.find((item) => item.id === id), enabled: true }),
  remove: async (id) => list.splice(list.findIndex((item) => item.id === id), 1), enable: async (id, on) => (list.find((item) => item.id === id).enabled = on), update: async () => null } };
globalThis.given = { launch: globalThis.openclientLaunch?.session, start: localStorage.getItem('openclient.start'), trying: sessionStorage.getItem('openclient.start.trying') };
</script>`;

export async function launch(
  t,
  { state, env = {}, data = mkdtempSync(join(tmpdir(), 'launcher-')), logins = [avatars(['Muts', 'Vlechtje'])] } = {},
) {
  if (state) writeFileSync(join(data, 'state.json'), JSON.stringify(state));
  const program = await _electron.launch({
    args: [join(env.LAUNCHER_ROOT ?? join(import.meta.dirname, '..'), 'test', 'start.mjs')],
    env: {
      ...process.env,
      LAUNCHER_DATA: data,
      LAUNCHER_APP: 'https://none.test/',
      TEST_HOTEL: JSON.stringify({ logins, CLIENT }),
      ...env,
    },
  });
  t?.after(() => program.close().catch(() => {}));
  const page = await program.firstWindow();
  page.setDefaultTimeout(15_000);
  await page.waitForSelector('.top');
  const asked = () => program.evaluate(() => globalThis.asked);
  const tab = (id) =>
    program.evaluate(
      ({ webContents }, part) =>
        webContents.getAllWebContents().find((each) => each.getURL().includes(part))?.id ?? null,
      id,
    );
  return { data, program, page, asked, tab };
}
