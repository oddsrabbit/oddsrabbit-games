// The built game with a stand-in for the platform (mock-host.js takes the SDK's
// place): a signed-in player, storage in this browser, two boards of made-up players.
//
//   npm run build && npm run dev      then open http://localhost:8794/
//
// Written to dev/out/, never deployed.

import * as esbuild from 'esbuild';
import { copyFile, cp, mkdir, writeFile } from 'node:fs/promises';

const out = 'dev/out';
await mkdir(out, { recursive: true });
await Promise.all([
  cp('dist/find-the-rabbit', `${out}/find-the-rabbit`, { recursive: true }),
  copyFile('dev/mock-host.js', `${out}/sdk-v1.js`),
  ...['leaderboard-v1.js', 'leaderboard-v1.css'].map((f) => copyFile(`../dist/${f}`, `${out}/${f}`)),
  writeFile(`${out}/index.html`, '<!doctype html><meta http-equiv="refresh" content="0;url=./find-the-rabbit/index.html">'),
]);
const context = await esbuild.context({});
const { port } = await context.serve({ servedir: out, host: '127.0.0.1', port: Number(process.env.PORT ?? 8794) });
console.log(`http://localhost:${port}/`);
