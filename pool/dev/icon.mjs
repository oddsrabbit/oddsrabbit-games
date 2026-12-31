// Writes icon/icon.svg, and the PNGs from it (needs Chrome):
//
//   node dev/icon.mjs
//
// The 8 on green cloth (icon B, picked 2026-12-30).
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="An 8-ball on green cloth">
<defs>
<radialGradient id="felt" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="#2f9a6e"/><stop offset="1" stop-color="#12573a"/></radialGradient>
<radialGradient id="shade" cx=".36" cy=".3" r=".78"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></radialGradient>
<radialGradient id="shine"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="512" height="512" fill="url(#felt)"/>
<ellipse cx="274.8" cy="289.6" rx="188" ry="180.5" opacity=".3"/>
<circle cx="256" cy="252" r="188" fill="#17161a"/>
<circle cx="256" cy="252" r="97.8" fill="#fbf6e8"/>
<text x="256" y="302.8" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="146.6" text-anchor="middle" fill="#17161a">8</text>
<circle cx="256" cy="252" r="188" fill="url(#shade)"/>
<ellipse cx="188.3" cy="158" rx="45.1" ry="30.1" fill="url(#shine)" transform="rotate(-32 188.3 158)"/>
</svg>
`;
await mkdir('icon', { recursive: true });
await writeFile('icon/icon.svg', svg);
const page = join(await mkdtemp(join(tmpdir(), 'pool-icon-')), 'icon.html');
await writeFile(page, `<style>html,body{margin:0}svg{display:block;width:100vw;height:100vw}</style>${svg}`);
for (const size of [512, 1024]) {
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${size},${size}`,
    `--screenshot=${resolve(`icon/icon-${size}.png`)}`, pathToFileURL(page).href,
  ], { stdio: 'ignore' });
}
