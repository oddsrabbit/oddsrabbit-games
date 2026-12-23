// The shared match screens around Connect Four, against a match server in
// memory. Built into .match-demo/, not dist/: everything in dist/ is deployed.
//
//   npm run match:demo      then open http://localhost:8790/
//
// dev-host.ts lists the URL options.

import * as esbuild from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

const out = '.match-demo';
await mkdir(out, { recursive: true });
await Promise.all([
  copyFile('src/match/dev/index.html', `${out}/index.html`),
  copyFile('src/match/dev/game.html', `${out}/game.html`),
  copyFile('src/match/match.css', `${out}/match.css`),
  copyFile('src/ui/leaderboard.css', `${out}/leaderboard.css`),
]);
const context = await esbuild.context({
  entryPoints: ['src/match/dev/game.ts', 'src/match/dev/host.ts'],
  outdir: out,
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  logLevel: 'warning',
});
const { port } = await context.serve({ servedir: out, host: '127.0.0.1', port: Number(process.env.PORT ?? 8790) });
console.log(`http://localhost:${port}/`);
