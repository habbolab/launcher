const MOST = 8 * 1024 * 1024;
const WAIT = 20_000;

// A request with the cookies of one profile. The answer is text, whatever the status.
export async function request(jar, { address, method = 'GET', headers = {}, body }) {
  if (new URL(address).protocol !== 'https:') throw new Error('only https');
  const response = await jar.fetch(address, {
    method,
    headers,
    body,
    credentials: 'include',
    signal: AbortSignal.timeout(WAIT),
  });
  if (Number(response.headers.get('content-length')) > MOST) throw new Error('the answer is too big');
  const text = await response.text();
  if (text.length > MOST) throw new Error('the answer is too big');
  return { status: response.status, headers: Object.fromEntries(response.headers), text };
}
