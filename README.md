# launcher

All your Habbos in one window, playing on [openclient](https://github.com/habbolab/openclient).

Log in once per account on Habbo's own website, and the launcher keeps you logged in. Pick one of your avatars, press
Play and you are in the hotel, without a ticket to copy. Every account has a tab of its own, so you can be online with
several at once, on any hotel.

## Install

|         |                                                                                                                                                           |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows | open `openclient-win-x64.exe`. Windows may say it does not know the program: More info, Run anyway                                                        |
| macOS   | open `openclient-mac-universal.dmg` and drag openclient to Applications. The first time, macOS stops it: System Settings, Privacy & Security, Open Anyway |
| Linux   | make `openclient-linux-x86_64.AppImage` executable and open it                                                                                            |

You install it once. openclient itself comes from the web, and the launcher fetches new versions of its own screens in
the background, to use from the next start.

## Use

- **+** adds an account: choose the hotel and log in.
- Click the account you are on for its website, its name and version, or to sign out.
- Start typing to search your avatars. The arrow keys go through them, up and down to the next account, Enter plays.
- One avatar of an account can be online at a time. Playing another one takes its place.
- Extensions and their settings are shared by all your accounts.

| Keys               |                                |
| ------------------ | ------------------------------ |
| Ctrl or Cmd+0      | the launcher                   |
| Ctrl or Cmd+1 to 9 | a tab                          |
| Ctrl or Cmd+R      | reload; a client logs in again |
| Ctrl or Cmd+W      | close the tab                  |

Settings has the address of openclient, its version, the gamedata and the hotel host. Left as they are, every hotel gets
the version it runs, and the sandbox the beta.

## Your account

You log in on Habbo's website, in a browser of its own for each account. The launcher does not see or keep your
password. It asks Habbo's website for your avatars and for a ticket when you press Play, and does not write the ticket
down. What it keeps is on your computer only.

## For developers

You need [Node 22](https://nodejs.org) or newer.

```sh
npm ci
npm start
npm test
npm run dist
```

`npm test` runs the launcher against a made-up Habbo. `npm run dist` puts an installer for your system in dist/.

| Folder         | What is in it                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [shell](shell) | the program: the window, tabs, a cookie jar per account, and updating app/. It knows nothing of Habbo                                                                 |
| [app](app)     | everything else: the screens, Habbo's website ([habbo.js](app/habbo.js)), the hotels ([hotels.js](app/hotels.js)) and openclient ([openclient.js](app/openclient.js)) |

app/ is what installed launchers fetch, from `https://habbolab.github.io/launcher/app/`. `npm run pack` lists its files
with their hashes in `app.json` and signs that with the key in `APP_KEY`; a launcher only runs files signed for
[app.pub](shell/app.pub), and goes back to the version before when a new one does not come up. So a change in app/
reaches everybody by itself, and only a change in shell/ needs a new download. When app/ starts to need something new
of the shell, raise `API` in shell/main.js and tools/pack-app.mjs: older programs then stay on the last app/ made for
them.

## Credits

The launcher is not affiliated with, endorsed or sponsored by Habbo or Sulake. The name Habbo, the avatars and the
currency icons belong to Sulake. The [MIT license](LICENSE) covers the launcher's own code. The fonts are Ubuntu
([Ubuntu font licence](https://ubuntu.com/legal/font-licence)), and Pixelify Sans and Silkscreen
([OFL](https://openfontlicense.org)).
