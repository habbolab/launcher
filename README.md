# launcher

All your Habbos in one window, playing on [openclient](https://github.com/habbolab/openclient).

Log in once, pick an avatar and press Play. The launcher keeps every account logged in, gets the ticket for you and
opens the hotel in a tab, so there is nothing to copy and you can play on several accounts at once.

![An account with its avatars, and two other accounts playing](docs/images/home.png)

**[Download](https://github.com/habbolab/launcher/releases/latest)** ·
**[openclient](https://github.com/habbolab/openclient)** ·
**[Extension store](https://github.com/habbolab/extensions)**

## Install

|                   | Get                                                   | Then                                                                                                                         |
| ----------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Windows 10 or 11  | `openclient-windows.exe`                              | Open it. If Windows does not know the program: More info, Run anyway                                                         |
| macOS 14 or newer | `openclient-mac.dmg`                                  | Drag openclient to Applications and open it. macOS stops it the first time: System Settings, Privacy & Security, Open Anyway |
| Linux             | `openclient-linux.deb` or `openclient-linux.AppImage` | Install the first on Debian and Ubuntu. Anywhere else, make the second executable and open it                                |

It is a few megabytes, because it uses the browser your system already has: Safari's on a Mac, Edge's on Windows and
WebKitGTK's on Linux. Your system keeps that one up to date.

You install it once. openclient comes from the web, and the launcher fetches new versions of its own screens in the
background, to use from the next start.

## What you get

**Every account, every hotel.** Add as many as you like, from any hotel and the sandbox. Each has its own login and its
own tab, and the ones that are playing have a green light.

![An account that is playing](docs/images/playing.png)

**All your avatars.** Start typing to search, or open the grid. Favourites and the ones you used last come first. One
avatar of an account can be online at a time, so playing another one takes its place.

![The grid with all avatars of an account](docs/images/avatars.png)

**The extensions of openclient.** Install them from the store, a link or a file. They work on all your accounts.

![The extension store](docs/images/extensions.png)

**The rest of Habbo.** News, popular rooms and photos of every hotel, and Habbo's website with your account logged in.

The accounts in these pictures are made up.

## Use

- **+** adds an account: choose the hotel and log in.
- Click the account you are on for its website, its name and version, or to sign out.
- Left and right go through your avatars, up and down through your accounts, and Enter plays.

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

You need [Node 22](https://nodejs.org) or newer, [Rust](https://rustup.rs), and what
[Tauri needs on your system](https://tauri.app/start/prerequisites/).

```sh
npm ci
npm start
npm test
npm run dist
```

`npm start` shows the app/ of this folder, with accounts of its own. `npm test` tries the screens against a made-up
Habbo in a browser without a window (`npx playwright-core install webkit` gets it), and then the shell, also out of
sight. `npm run dist` makes an installer for your system.

| Folder         | What is in it                                                                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [shell](shell) | the program, in Rust: the window, tabs, a login of its own per account, and updating app/. It knows nothing of Habbo                                                                                                                                                                                                |
| [app](app)     | everything else, in JavaScript: the screens ([main.js](app/main.js), [home.js](app/home.js), [pages.js](app/pages.js)), what the buttons do ([actions.js](app/actions.js)), Habbo's website ([habbo.js](app/habbo.js)), the hotels ([hotels.js](app/hotels.js)) and openclient ([openclient.js](app/openclient.js)) |

app/ is what installed launchers fetch, from `https://habbolab.github.io/launcher/app/`. `npm run pack` lists its files
with their hashes in `app.json` and signs that with the key in `APP_KEY`; a launcher only runs files signed for
[app.pub](shell/app.pub), and goes back to the version before when a new one does not come up. So a change in app/
reaches everybody by itself, and only a change in shell/ needs a new download. When app/ starts to need something new
of the shell, raise the number in [shell/api](shell/api): older programs then stay on the last app/ made for them.

## Credits

The launcher is not affiliated with, endorsed or sponsored by Habbo or Sulake. The name Habbo, the avatars and the
currency icons belong to Sulake. The [MIT license](LICENSE) covers the launcher's own code. The fonts are Ubuntu
([Ubuntu font licence](https://ubuntu.com/legal/font-licence)), and Pixelify Sans and Silkscreen
([OFL](https://openfontlicense.org)).
