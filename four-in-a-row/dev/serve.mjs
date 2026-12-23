// The built game against a match server in memory, without the platform:
//
//   npm run build && npm run dev      then open http://localhost:8791/
//
// host.ts lists the URL options. Written to dev/out/, never deployed.

import * as esbuild from 'esbuild';
import { copyFile, cp, mkdir } from 'node:fs/promises';

const out = 'dev/out';
await mkdir(out, { recursive: true });
await Promise.all([
  cp('dist/four-in-a-row', `${out}/four-in-a-row`, { recursive: true }),
  ...['sdk-v1.js', 'leaderboard-v1.css'].map((f) => copyFile(`../dist/${f}`, `${out}/${f}`)),
  copyFile('dev/index.html', `${out}/index.html`),
]);
const context = await esbuild.context({ entryPoints: ['dev/host.ts'], outdir: out, bundle: true, format: 'iife', logLevel: 'warning' });
const { port } = await context.serve({ servedir: out, host: '127.0.0.1', port: Number(process.env.PORT ?? 8791) });
console.log(`http://localhost:${port}/`);
