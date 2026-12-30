// Writes icon/icon.svg from the game's own animals, and the PNGs from that
// (needs Chrome):   node dev/icon.mjs
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

await mkdir('.test-build', { recursive: true });
await esbuild.build({ entryPoints: ['src/art.ts'], bundle: true, format: 'esm', platform: 'node', outfile: '.test-build/art.mjs', logLevel: 'error' });
const { animal, PAPER, PEN } = await import(pathToFileURL(resolve('.test-build/art.mjs')).href);

// A crowd in pen, and a magnifying glass that turns the page to color (icon B,
// picked 2026-12-29). Pattern ids are per drawing.
let n = 0;
const at = (x, y, k, looks, coat) => {
  const id = `p${n++}`;
  const inner = animal({ ears: 'up', wear: null, pattern: 'plain', ...looks }, coat)
    .replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/id="([sd])"/g, `id="${id}$1"`).replace(/url\(#([sd])\)/g, `url(#${id}$1)`);
  return `<g transform="translate(${x - 50 * k} ${y - 124 * k}) scale(${k})">${inner}</g>`;
};
const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="A magnifying glass over a crowd of animals drawn in pen, showing one rabbit in color"><rect width="512" height="512" fill="${PAPER}"/>`
  + at(60, 190, 1.5, { kind: 'bear', wear: 'bow', pattern: 'striped' }) + at(230, 176, 1.5, { kind: 'cat', wear: 'hat', pattern: 'black' }) + at(400, 190, 1.5, { kind: 'frog' })
  + at(50, 372, 1.6, { kind: 'panda' }) + at(420, 372, 1.6, { kind: 'mouse', wear: 'scarf', pattern: 'spotted' })
  + at(130, 540, 1.6, { kind: 'pig' }) + at(330, 540, 1.6, { kind: 'dog' })
  + `<g stroke-linecap="round"><path d="M350 350L470 470" stroke="${PEN}" stroke-width="62"/><path d="M362 362L468 468" stroke="#a9653a" stroke-width="38"/></g>`
  + `<clipPath id="lens"><circle cx="232" cy="236" r="158"/></clipPath><circle cx="232" cy="236" r="168" fill="#b9dc97"/>`
  + `<g clip-path="url(#lens)">${at(232, 384, 2.5, { kind: 'rabbit', ears: 'one', wear: 'scarf', pattern: 'black' }, '#e3a05c')}</g>`
  + `<circle cx="232" cy="236" r="166" fill="none" stroke="${PEN}" stroke-width="30"/><circle cx="232" cy="236" r="166" fill="none" stroke="#fffdf6" stroke-width="11"/></svg>\n`;
await writeFile('icon/icon.svg', s);
await writeFile('.test-build/i.html', `<style>html,body{margin:0}svg{display:block;width:100vw;height:100vw}</style>${s}`);
for (const size of [512, 1024]) {
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${size},${size}`,
    `--screenshot=${resolve(`icon/icon-${size}.png`)}`, pathToFileURL(resolve('.test-build/i.html')).href,
  ], { stdio: 'ignore' });
}
