import { createHash, verify } from 'node:crypto';

// What app/ can call. It goes up when app/ needs something new of the shell.
export const API = 1;
const FILE = /^[\w-]+([./][\w-]+)*$/;

// The list of a version: { version, api, files: { <path>: <sha256> } }, signed with the key of this project.
export function readList(text, signature, key) {
  if (!verify(null, text, key, Buffer.from(signature.trim(), 'base64'))) throw new Error('the app is not signed');
  const list = JSON.parse(text);
  if (!Number.isSafeInteger(list.version) || !Number.isSafeInteger(list.api))
    throw new Error('the list has no version');
  for (const file of Object.keys(list.files)) if (!FILE.test(file)) throw new Error(`${file} is not a file name`);
  return list;
}

export function checkFile(list, file, data) {
  if (createHash('sha256').update(data).digest('hex') !== list.files[file])
    throw new Error(`${file} is not the signed one`);
  return data;
}
