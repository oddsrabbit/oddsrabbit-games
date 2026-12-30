// The animals: pen drawings on paper (look 3B, picked 2026-12-29), and the same
// ones in color for when the rabbit is found. Each is an SVG, 100 × 124, drawn
// once to a canvas and stamped from there.

import type { Looks } from './rules';

export const PEN = '#26221f';
export const PAPER = '#f7f0df';
const WHITE = '#fffdf6';

const FUR: Record<Looks['kind'], [fur: string, belly: string]> = {
  rabbit: ['#fbf6ec', '#ffffff'], cat: ['#9aa0ab', '#dfe2e8'], bear: ['#9a6a43', '#d9b48c'], mouse: ['#c9c3cf', '#efeaf2'],
  fox: ['#e07b39', '#fff3e2'], pig: ['#f3b0b4', '#fbd6d6'], dog: ['#d9b27a', '#f6e6c8'], frog: ['#7fb45a', '#d6e8b3'],
  chick: ['#f6cf57', '#fbe69a'], panda: ['#f7f4ee', '#ffffff'], donkey: ['#a79a93', '#e3dbd3'],
};
/** Coats for the rabbits you find. None is white: the rest of the crowd's rabbits are. */
export const COATS = ['#c08a5a', '#e3a05c', '#efcf9f', '#a9abb5', '#9a7762', '#d8a48c'];
/** What each pen pattern turns into. */
const DYE = { black: '#c8372d', plain: '#f2b632', striped: '#3b76b8', spotted: '#5c9450' };
const INKED = { black: PEN, plain: WHITE, striped: 'url(#s)', spotted: 'url(#d)' };

const DEFS = `<defs><pattern id="s" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><rect width="7" height="7" fill="${WHITE}"/><rect width="3.6" height="7" fill="${PEN}"/></pattern>`
  + `<pattern id="d" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" fill="${WHITE}"/><circle cx="3.5" cy="3.5" r="1.9" fill="${PEN}"/></pattern></defs>`;

/** `coat` colors the drawing; without it, it's pen on paper. */
export function animal({ kind, ears, wear, pattern }: Looks, coat?: string | true): string {
  const color = coat !== undefined;
  const line = `stroke="${PEN}" stroke-width="${color ? 4 : 3.4}" stroke-linejoin="round" stroke-linecap="round"`;
  const [ownFur, ownBelly] = FUR[kind];
  const fur = !color ? WHITE : typeof coat === 'string' ? coat : ownFur;
  const belly = color ? ownBelly : WHITE;
  const spot = (cx: number, cy: number, rx: number, ry: number, fill: string, extra = ''): string =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" ${extra}/>`;
  const oval = (cx: number, cy: number, rx: number, ry: number, fill: string, extra = ''): string => spot(cx, cy, rx, ry, fill, `${line} ${extra}`);
  const shape = (d: string, fill: string): string => `<path d="${d}" fill="${fill}" ${line}/>`;
  const turned = (angle: number, x: number, y: number): string => `transform="rotate(${angle} ${x} ${y})"`;
  const both = (draw: (side: 1 | -1) => string): string => draw(-1) + draw(1);
  const pink = '#eda59c';
  let back = '';
  let front = '';
  let eyes = '';

  switch (kind) {
    case 'rabbit': {
      const up = (side: 1 | -1): string => oval(50 + side * 13, 26, 9.5, 25, fur, turned(side * 8, 50 + side * 13, 48))
        + (color ? spot(50 + side * 13, 28, 4.2, 17, pink, turned(side * 8, 50 + side * 13, 48)) : '');
      if (ears === 'both') front += both((side) => oval(50 + side * 30, 40, 9.5, 22, fur, turned(side * -14, 50 + side * 30, 42)));
      else {
        back += up(-1);
        if (ears === 'one') front += oval(76, 46, 9.5, 23, fur, turned(-28, 76, 46));
        else back += up(1);
      }
      break;
    }
    case 'cat': back = shape('M24 56L25 28L45 42ZM76 56L75 28L55 42Z', fur); break;
    case 'fox': back = shape('M20 58L20 22L46 42ZM80 58L80 22L54 42Z', fur) + `<path d="M25 44L25 31L35 40ZM75 44L75 31L65 40Z" fill="${color ? '#4a2c1c' : PEN}"/>`; break;
    case 'bear': back = both((side) => oval(50 + side * 23, 41, 11, 11, fur)); break;
    case 'panda': back = both((side) => oval(50 + side * 23, 41, 11, 11, PEN)); break;
    case 'mouse': back = both((side) => oval(50 + side * 27, 40, 16, 16, fur) + (color ? spot(50 + side * 27, 40, 8, 8, pink) : '')); break;
    case 'pig': back = shape('M26 50L24 32L44 42ZM74 50L76 32L56 42Z', fur); break;
    // Dark ears on these two: in plain pen they passed for a rabbit's.
    case 'dog': front = both((side) => oval(50 + side * 29, 62, 9, 20, color ? '#a9793f' : PEN, turned(side * -10, 50 + side * 29, 62))); break;
    case 'donkey': back = both((side) => oval(50 + side * 17, 28, 8, 22, color ? '#7d716b' : PEN, turned(side * 20, 50 + side * 17, 46))) + shape('M44 40Q50 24 56 40Z', color ? '#5f544f' : PEN); break;
    // Eyes wide apart and drawn last, so a hat or a bow sits between them and not over them.
    case 'frog': eyes = both((side) => oval(50 + side * 21, 44, 11, 11, fur) + spot(50 + side * 21, 44, 6.5, 6.5, '#fff') + spot(50 + side * 21, 44, 3.4, 4, PEN)); break;
    case 'chick': back = shape('M50 40Q40 24 50 26Q54 18 56 28Q64 28 52 40Z', fur); break;
  }

  let s = back + oval(50, 102, 23, 19, fur) + (color ? spot(50, 106, 13, 12, belly) : '') + oval(50, 64, 31, 26, fur);
  if (!color && (kind === 'bear' || kind === 'donkey' || kind === 'mouse' || kind === 'fox')) {
    s += `<path d="M24 58l9 -9M23 67l15 -15M26 74l8 -8M66 88l9 -9M68 80l8 -8" stroke="${PEN}" stroke-width="1.8" fill="none"/>`;
  }
  if (color && kind === 'fox') s += `<path d="M21 68Q34 62 50 74Q66 62 79 68Q72 90 50 90Q28 90 21 68Z" fill="${belly}"/>`;
  if (kind === 'panda') s += both((side) => spot(50 + side * 13, 62, 8, 9, PEN));
  if (color && (kind === 'bear' || kind === 'dog')) s += spot(50, 74, 13, 10, belly);
  if (color && kind === 'donkey') s += spot(50, 77, 17, 11, belly);
  if (kind !== 'frog') s += both((side) => spot(50 + side * 13, 61, 3.6, 4.4, kind === 'panda' ? '#fff' : PEN));

  const thin = `stroke="${PEN}" stroke-width="2.6" fill="none" stroke-linecap="round"`;
  if (kind === 'chick') s += shape('M43 68H57L50 77Z', color ? '#ea8a2c' : WHITE);
  else if (kind === 'pig') s += oval(50, 73, 10, 7, color ? '#e58d95' : WHITE) + both((side) => spot(50 + side * 4, 73, 1.8, 2.6, PEN));
  else if (kind === 'frog') s += `<path d="M34 70Q50 82 66 70" ${thin}/>`;
  else s += spot(50, 69, 3.8, 2.8, color && kind === 'rabbit' ? '#d9776c' : PEN) + `<path d="M50 72V75M43 77Q47 80 50 75Q53 80 57 77" ${thin}/>`;
  if (kind === 'cat' || kind === 'mouse' || kind === 'fox') s += `<path d="M22 70L33 72M22 78L33 76M78 70L67 72M78 78L67 76" stroke="${PEN}" stroke-width="1.6" opacity=".7"/>`;
  if (color && (kind === 'rabbit' || kind === 'pig' || kind === 'mouse')) s += both((side) => spot(50 + side * 22, 72, 4.5, 3.2, '#f0a79d', 'opacity=".7"'));
  s += front;

  const cloth = color ? DYE[pattern] : INKED[pattern];
  if (wear === 'scarf') s += shape('M27 86Q50 98 73 86L74 95Q50 107 26 95Z', cloth) + shape('M62 95L74 116L62 118L55 98Z', cloth);
  const top = kind === 'frog' ? ' transform="translate(50 40) scale(.8) translate(-50 -41)"' : '';
  s += `<g${top}>`;
  if (wear === 'bow') s += shape('M50 42L32 32V52ZM50 42L68 32V52Z', cloth) + oval(50, 42, 5, 5, cloth);
  if (wear === 'hat') s += shape('M36 43Q50 49 64 43L51 15Z', cloth) + oval(51, 13, 4.5, 4.5, WHITE);
  s += `</g>${eyes}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="124" viewBox="0 0 100 124">${color ? '' : DEFS}${s}</svg>`;
}

export const uri = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** The drawing as a canvas this many device pixels wide: stamping an SVG each frame is slow. */
export async function stamp(svg: string, width: number): Promise<HTMLCanvasElement> {
  const w = Math.max(1, Math.round(width));
  const h = Math.round(w * 1.24);
  const image = new Image(w, h);
  image.src = uri(svg.replace('width="100" height="124"', `width="${w}" height="${h}"`));
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(image, 0, 0, w, h);
  return canvas;
}
