// Build for Four in a Row. Produces dist/four-in-a-row/, uploaded to
// apps.oddsrabbit.com/four-in-a-row/ next to the SDK's own dist.
//
// The game loads the shared SDK and the leaderboard's stylesheet from the host
// (../sdk-v1.js, ../leaderboard-v1.css), stamped with the same content hashes
// the root build gives its own games. The shared match screens (../src/match)
// are bundled. Run `npm run build` at the repo root first.

import * as esbuild from 'esbuild';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const BUILD_ID = process.env.BUILD_ID || String(Date.now());
const SDK_DIST = process.env.SDK_DIST || '../dist';
const OUT = 'dist/four-in-a-row';

async function stamp(files) {
  const found = await Promise.all(files.map((f) => readFile(`${SDK_DIST}/${f}`))).catch(() => null);
  if (!found) {
    console.warn(`${SDK_DIST}/${files[0]} not found; run npm run build at the repo root first. Using BUILD_ID for its stamp.`);
    return BUILD_ID;
  }
  const hash = createHash('sha256');
  for (const bytes of found) hash.update(bytes);
  return hash.digest('hex').slice(0, 12);
}
const SDK_VERSION = await stamp(['sdk-v1.js']);
const UI_VERSION = await stamp(['leaderboard-v1.js', 'leaderboard-v1.css']);

await rm('dist', { recursive: true, force: true });
await mkdir(`${OUT}/fonts`, { recursive: true });
await esbuild.build({
  entryPoints: ['src/main.ts'],
  outfile: `${OUT}/main.js`,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  logLevel: 'info',
});
const html = await readFile('index.html', 'utf8');
await Promise.all([
  writeFile(`${OUT}/index.html`, html.replaceAll('__BUILD_ID__', BUILD_ID).replaceAll('__SDK_VERSION__', SDK_VERSION).replaceAll('__UI_VERSION__', UI_VERSION)),
  copyFile('styles.css', `${OUT}/styles.css`),
  copyFile('../src/match/match.css', `${OUT}/match.css`),
  // The platform manifest points at <slug>/icon-512.png.
  copyFile('icon/icon-512.png', `${OUT}/icon-512.png`),
  // Bricolage Grotesque 800 (OFL 1.1), Word Battle's copy, with its licence.
  copyFile('../word-battle/fonts/bricolage-grotesque-800-latin.woff2', `${OUT}/fonts/bricolage-grotesque-800-latin.woff2`),
  copyFile('../word-battle/fonts/OFL.txt', `${OUT}/fonts/OFL.txt`),
]);
console.log('Build complete.');
