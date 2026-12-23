// Writes icon/icon.svg from the game's own counters, and the PNGs from that
// (needs Chrome):   node dev/icon.mjs
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

await mkdir('.icon', { recursive: true });
await esbuild.build({ entryPoints: ['src/board.ts'], bundle: true, format: 'esm', platform: 'node', outfile: '.icon/board.mjs', logLevel: 'error' });
const { piece } = await import(pathToFileURL(resolve('.icon/board.mjs')).href);

// The board as a rabbit (icon D, picked 2026-12-22): ears on top, and four
// walnut rabbits up the slant, lit as a win is in the game.
const INK = '#3b2413';
const COLUMNS = ['0', '10', '110', '1010']; // from the bottom up
const x = (col) => 129 + col * 84.7;
const y = (row) => 435 - row * 84.7;
let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="A maple board with rabbit ears and four rabbit counters in a row">'
  + '<rect width="512" height="512" fill="#2b6b4c"/><g transform="translate(256 262) scale(.87) rotate(-6) translate(-256 -262)">';
for (const [cx, turn] of [[182, -9], [330, 9]]) {
  s += `<g transform="translate(${cx} 112) rotate(${turn})"><ellipse rx="41" ry="100" fill="#fdf3df" stroke="${INK}" stroke-width="12"/><ellipse cy="10" rx="18" ry="66" fill="#efa58f"/></g>`;
}
s += `<rect x="75" y="140" width="362" height="362" rx="36" fill="#8a6038" stroke="${INK}" stroke-width="12"/>`
  + `<rect x="75" y="127" width="362" height="362" rx="36" fill="#e9c98f" stroke="${INK}" stroke-width="12"/>`;
for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) s += `<circle cx="${x(c)}" cy="${y(r)}" r="37" fill="#d6ae70"/>`;
s += `<path d="M${x(0)} ${y(0)}L${x(3)} ${y(3)}" stroke="#fffaf0" stroke-width="84" stroke-linecap="round"/>`;
COLUMNS.forEach((seats, c) => [...seats].forEach((seat, r) => {
  s += `<g transform="translate(${x(c)} ${y(r)}) scale(1.95)">${piece(Number(seat))}</g>`;
}));
s += '</g>';
await writeFile('icon/icon.svg', `${s}</svg>\n`);
await writeFile('.icon/i.html', `<style>html,body{margin:0}svg{display:block;width:100vw;height:100vw}</style>${s}</svg>`);
for (const size of [512, 1024]) {
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${size},${size}`,
    `--screenshot=${resolve(`icon/icon-${size}.png`)}`, pathToFileURL(resolve('.icon/i.html')).href,
  ], { stdio: 'ignore' });
}
await rm('.icon', { recursive: true, force: true });
