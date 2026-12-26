#!/usr/bin/env node
// Lists and signs the files of app/. The key comes from APP_KEY, or from the file it names.
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = join(import.meta.dirname, '..', 'app');
const api = Number(readFileSync(join(import.meta.dirname, '..', 'shell', 'api'), 'utf8'));
const given = process.env.APP_KEY ?? '';
if (!given) throw new Error('APP_KEY is not set');
const key = createPrivateKey(existsSync(given) ? readFileSync(given) : given);
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && !/^(app\.(json|sig)|\..*)$/.test(entry.name))
  .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();
const hash = (file) =>
  createHash('sha256')
    .update(readFileSync(join(root, file)))
    .digest('hex');
const version = Number(process.argv[2] ?? Math.floor(Date.now() / 1000));
const text = JSON.stringify(
  { version, api, files: Object.fromEntries(files.map((file) => [file, hash(file)])) },
  null,
  1,
);
writeFileSync(join(root, 'app.json'), text);
writeFileSync(join(root, 'app.sig'), sign(null, Buffer.from(text), key).toString('base64'));
console.log(`${files.length} files, version ${version}`);
