import { Menu } from 'electron';

// The keys work in every tab, also while a client has the focus.
export function buildMenu(send) {
  const item = (label, accelerator, command = label.toLowerCase()) => ({
    label,
    accelerator,
    click: (_item, focused) => send(command, focused),
  });
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      {
        label: 'Tabs',
        submenu: [
          item('Launcher', 'CmdOrCtrl+0'),
          ...Array.from({ length: 9 }, (_, index) =>
            item(`Tab ${index + 1}`, `CmdOrCtrl+${index + 1}`, `tab ${index + 1}`),
          ),
          { type: 'separator' },
          item('Reload', 'CmdOrCtrl+R'),
          item('Close', 'CmdOrCtrl+W'),
        ],
      },
      {
        label: 'Window',
        submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }, ...(mac ? [] : [{ role: 'quit' }])],
      },
    ]),
  );
}
