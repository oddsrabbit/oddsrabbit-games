// Writes icon/icon.svg from the game's own chart and ships, and the PNGs from
// that (needs Chrome):   node dev/icon.mjs
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

await mkdir('.test-build', { recursive: true });
await esbuild.build({ entryPoints: ['src/art.ts'], bundle: true, format: 'esm', platform: 'node', outfile: '.test-build/art.mjs', logLevel: 'error' });
const { chart, marks, shipAt } = await import(pathToFileURL(resolve('.test-build/art.mjs')).href);

// A frigate on the chart with a hit and a miss beside it, close up.
const C = 150;
const at = (col, row, hit) => `<g transform="translate(${col * C} ${row * C})">${marks([[0, hit]], C)}</g>`;
const s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="A tall ship on a sea chart, with a hit and a miss">'
  + `<rect width="512" height="512" fill="#f3e6c8"/><g transform="translate(256 256) rotate(-10) translate(${-C * 3.5} ${-C * 3.5})">${chart(C)}`
  + `${shipAt(C * 2, C * 3, 3, false, C)}${at(4, 2, true)}${at(2, 4, false)}</g></svg>\n`;
await writeFile('icon/icon.svg', s);
await writeFile('.test-build/i.html', `<style>html,body{margin:0}svg{display:block;width:100vw;height:100vw}</style>${s}`);
for (const size of [512, 1024]) {
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${size},${size}`,
    `--screenshot=${resolve(`icon/icon-${size}.png`)}`, pathToFileURL(resolve('.test-build/i.html')).href,
  ], { stdio: 'ignore' });
}
