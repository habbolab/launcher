export const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

// html`<b>${text}</b>`: what is put in is text, unless it is html itself.
class Html {
  constructor(text) {
    this.text = text;
  }
}
const part = (value) =>
  Array.isArray(value)
    ? value.map(part).join('')
    : value instanceof Html
      ? value.text
      : value === false || value == null
        ? ''
        : escape(value);
export const html = (strings, ...values) => new Html(String.raw({ raw: strings }, ...values.map(part)));

export function el(markup) {
  const box = document.createElement('template');
  box.innerHTML = markup.text.trim();
  return box.content.firstElementChild;
}
export function box(cls, ...children) {
  const node = document.createElement('div');
  node.className = cls;
  node.append(...children.filter(Boolean));
  return node;
}
export const on = (node, selector, action) =>
  node.querySelectorAll(selector).forEach((each) => (each.onclick = (event) => action(each, event)));

const PIXELS = {
  star: [9, 'M4 0h1v1h1v2h3v1H8v1H7v1h1v3H7V8H6V7H3v1H2v1H1V6h1V5H1V4H0V3h3V1h1z'],
  find: [
    9,
    'M2 0h3v1H2zM1 1h1v1H1zM5 1h1v1H5zM0 2h1v3H0zM6 2h1v3H6zM1 5h1v1H1zM5 5h1v1H5zM2 6h3v1H2zM6 6h1v1H6zM7 7h1v1H7zM8 8h1v1H8z',
  ],
  grid: [8, 'M0 0h2v2H0zM3 0h2v2H3zM6 0h2v2H6zM0 3h2v2H0zM3 3h2v2H3zM6 3h2v2H6zM0 6h2v2H0zM3 6h2v2H3zM6 6h2v2H6z'],
  down: [7, 'M0 1h7v1H0zM1 2h5v1H1zM2 3h3v1H2zM3 4h1v1H3z'],
  close: [7, 'M0 0h2v1h1v1h1V1h1V0h2v2H6v1H5v1h1v1h1v2H5V6H4V5H3v1H2v1H0V5h1V4h1V3H1V2H0z'],
  minimize: [10, 'M0 5h10v1H0z'],
  maximize: [10, 'M0 0h10v10H0zM1 1v8h8V1z'],
  leave: [
    10,
    'M0 0h1v1h1v1h1v1h1v1h2V3h1V2h1V1h1V0h1v1H9v1H8v1H7v1H6v2h1v1h1v1h1v1h1v1H9V9H8V8H7V7H6V6H4v1H3v1H2v1H1v1H0V9h1V8h1V7h1V6h1V4H3V3H2V2H1V1H0z',
  ],
  plus: [8, 'M3 0h2v3h3v2H5v3H3V5H0V3h3z'],
  left: [7, 'M3 0h1v1H3zM2 1h2v1H2zM1 2h6v3H1zM0 3h1v1H0zM2 5h2v1H2zM3 6h1v1H3z'],
  right: [7, 'M3 0h1v1H3zM3 1h2v1H3zM0 2h6v3H0zM6 3h1v1H6zM3 5h2v1H3zM3 6h1v1H3z'],
  again: [7, 'M2 0h3v1H2zM1 1h1v1H1zM5 1h1v1H5zM0 2h1v3H0zM6 0h1v4H4V3h2zM1 5h1v1H1zM5 5h1v1H5zM2 6h3v1H2z'],
};
export function pixels(name, scale = 3) {
  const [size, path] = PIXELS[name];
  return html`<svg
    viewBox="0 0 ${size} ${size}"
    width="${size * scale}"
    height="${size * scale}"
    shape-rendering="crispEdges"
    aria-hidden="true"
  >
    <path d="${path}" fill="currentColor" fill-rule="evenodd" />
  </svg>`;
}
export const CUBE = html`<svg viewBox="0 0 64 64" width="20" height="20" aria-hidden="true">
  <g stroke="#0b0b0b" stroke-width="5" stroke-linejoin="round">
    <path d="M32 5 58 18 32 31 6 18Z" fill="#f3f3ee" />
    <path d="M6 18 32 31V60L6 47Z" fill="#9fc2d6" />
    <path d="M58 18 32 31V60L58 47Z" fill="#377998" />
  </g>
</svg>`;

// A list under a button. Gives a function that closes it.
export function popover(button, items) {
  document.querySelector('[popover]')?.remove();
  const node = el(
    html`<div class="list" popover="auto">${items.map(([label]) => html`<button>${label}</button>`)}</div>`,
  );
  node.querySelectorAll('button').forEach((each, index) => {
    each.onclick = () => {
      node.hidePopover();
      items[index][1]();
    };
  });
  document.body.append(node);
  const at = button.getBoundingClientRect();
  node.style.left = `${Math.min(at.left, innerWidth - 220)}px`;
  node.style.top = `${at.bottom}px`;
  node.ontoggle = (event) => event.newState === 'closed' && node.remove();
  node.showPopover();
}

// Asks something on top of the page: gives the button pressed and the values, or null.
export function sheet(content) {
  const node = el(html`<dialog class="sheet"><form method="dialog">${content}</form></dialog>`);
  document.body.append(node);
  node.showModal();
  return new Promise((done) => {
    node.onclose = () => {
      const values = Object.fromEntries(new FormData(node.querySelector('form')));
      node.remove();
      done(node.returnValue ? { pressed: node.returnValue, ...values } : null);
    };
  });
}
