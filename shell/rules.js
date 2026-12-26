import { matches, withHeaders } from './headers.js';

const active = new WeakMap();

// Changes headers of what a profile sends and gets, by address: [{ match: '*://*.example.com/*', send: {}, get: {} }].
export function applyRules(jar, rules) {
  const started = active.has(jar);
  active.set(jar, rules);
  if (started) return;
  const change = (address, side, headers) =>
    active
      .get(jar)
      .filter((rule) => rule[side] && matches(rule.match, address))
      .reduce((result, rule) => withHeaders(result, rule[side]), headers);
  jar.webRequest.onBeforeSendHeaders((details, done) =>
    done({ requestHeaders: change(details.url, 'send', details.requestHeaders) }),
  );
  jar.webRequest.onHeadersReceived((details, done) =>
    done({ responseHeaders: change(details.url, 'get', details.responseHeaders) }),
  );
}
