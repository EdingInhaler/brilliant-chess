// Authentic flat-modern Chess.com "Neo"-style SVG pieces (unified 100x100 viewBox)
const PALETTE = {
  w: {
    fill: '#ffffff',
    shade: '#d8dadb',
    stroke: '#434240',
    inner: '#434240'
  },
  b: {
    fill: '#555351',
    shade: '#403e3c',
    stroke: '#2a2927',
    inner: '#353331'
  }
};

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" shape-rendering="geometricPrecision">${body}</svg>`;

function buildPawn(side) {
  const c = PALETTE[side];
  const id = `neo-p-${side}`;
  const head = `<circle cx="50" cy="27" r="12.5"/>`;
  const body = `<path d="M36 45c0-3 2.5-5 6-5h16c3.5 0 6 2 6 5 0 2.5-1.8 4.4-4.5 5 2.4 7.5 6.8 14.5 13 21 3 3.2 4.8 6.8 4.8 10.6 0 3.2-2.2 5.4-5.6 5.4H28.3c-3.4 0-5.6-2.2-5.6-5.4 0-3.8 1.8-7.4 4.8-10.6 6.2-6.5 10.6-13.5 13-21-2.7-.6-4.5-2.5-4.5-5Z"/>`;
  return svg(`
    <defs>
      <clipPath id="${id}-h">${head}</clipPath>
      <clipPath id="${id}-b">${body}</clipPath>
    </defs>
    <g fill="${c.fill}">${body}</g>
    <g clip-path="url(#${id}-b)" fill="${c.shade}">
      <path d="M51 39h30v50H56c4-9 1-24-5-50Z"/>
    </g>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${body}</g>
    <g fill="${c.fill}">${head}</g>
    <g clip-path="url(#${id}-h)" fill="${c.shade}">
      <path d="M55 12c6 4 9 11 8 19-1 7-6 12-13 13h16V12Z"/>
    </g>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${head}</g>
    <path d="M27.5 79.5h45" fill="none" stroke="${c.inner}" stroke-width="2" stroke-linecap="round" opacity="0.28"/>
  `);
}

function buildRook(side) {
  const c = PALETTE[side];
  const id = `neo-r-${side}`;
  const shape = `<path d="M24 18h10.5v9h10.2V18h10.6v9h10.2V18H76v16.5c0 2.5-1.2 4.6-3.4 6l-5.6 3.5v22l6.2 5.4c2.4 2.1 3.8 4.8 3.8 8V83c0 2.3-1.8 4-4.2 4H27.2c-2.4 0-4.2-1.7-4.2-4v-3.6c0-3.2 1.4-5.9 3.8-8L33 66V44l-5.6-3.5c-2.2-1.4-3.4-3.5-3.4-6V18Z"/>`;
  return svg(`
    <defs><clipPath id="${id}">${shape}</clipPath></defs>
    <g fill="${c.fill}">${shape}</g>
    <g clip-path="url(#${id})" fill="${c.shade}">
      <path d="M58 14h24v76H57V43l1-29Z"/>
    </g>
    <path d="M26 36.5h48M33 44h34M31.5 66h37M26 78.5h48" fill="none" stroke="${c.inner}" stroke-width="2.2" stroke-linecap="round" opacity="${side === 'w' ? '0.65' : '0.85'}"/>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${shape}</g>
  `);
}

function buildKnight(side) {
  const c = PALETTE[side];
  const id = `neo-n-${side}`;
  const shape = `<path d="M22 87c-2.4 0-4.2-1.8-4.2-4.3 0-3.9 1.9-7.4 5.4-9.8l5-3.4c5.9-4.1 10.6-8.7 13.3-15.4.8-2 .9-4 .4-5.9-3.6 2.3-7.9 4.5-12.3 5.5-3.4.8-7.1-.7-8.4-3.8-.9-2.2-.5-4.7 1-6.6l6.7-8.2c2.2-2.7 3.8-5.7 5.2-9 1.8-4.2 4.5-7.6 8.3-9.8l-1.9-4.7c-.4-1 .5-1.9 1.5-1.5l7.2 2.7c1.4.5 3 .5 4.4 0l4.2-1.4c1-.3 1.9.6 1.5 1.6l-1.5 3.9c8.6 2.9 14.9 9.7 18 19.3 3.2 10 3.7 21.8 1.5 35.1 2.9 2.4 4.7 5.9 4.7 9.9 0 2.5-1.8 4.3-4.2 4.3H22Z"/>`;
  return svg(`
    <defs><clipPath id="${id}">${shape}</clipPath></defs>
    <g fill="${c.fill}">${shape}</g>
    <g clip-path="url(#${id})" fill="${c.shade}">
      <path d="M55 12c14 6 24 22 21 57l6 19H62c4-18 5-35 2-49-2-10-6-18-9-27Z"/>
      <path d="M20 77h66v12H20Z"/>
    </g>
    <path d="M26 76.5h49" fill="none" stroke="${c.inner}" stroke-width="2.2" stroke-linecap="round" opacity="${side === 'w' ? '0.6' : '0.85'}"/>
    <path d="M24.5 45c2 .6 4.2-.2 5.4-1.8" fill="none" stroke="${c.stroke}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M39 28.5c-2 1.2-3.5 2.5-4.3 4" fill="none" stroke="${c.stroke}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M53.5 22.5c8.4 3.4 14.2 10.6 16.2 21.2 1.3 6.8 1.1 14.8-.6 23.8" fill="none" stroke="${c.inner}" stroke-width="2" stroke-linecap="round" opacity="${side === 'w' ? '0.35' : '0.75'}"/>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${shape}</g>
  `);
}

function buildBishop(side) {
  const c = PALETTE[side];
  const id = `neo-b-${side}`;
  const mitre = `<path d="M50 22c-11.2 7.8-18.8 19.6-18.8 31.2 0 6.8 3.4 12.1 8.8 14.8l-1.8 4.4h23.6L60 68c5.4-2.7 8.8-8 8.8-14.8C68.8 41.6 61.2 29.8 50 22Z"/>`;
  const base = `<path d="M24 87c-2.3 0-4-1.8-4-4.2 0-5.1 4-9.2 11.4-10.9 4.8-1.1 11.3-1.6 18.6-1.6s13.8.5 18.6 1.6C76 73.6 80 77.7 80 82.8c0 2.4-1.7 4.2-4 4.2H24Z"/>`;
  const finial = `<circle cx="50" cy="16" r="5.5"/>`;
  return svg(`
    <defs>
      <clipPath id="${id}-m">${mitre}</clipPath>
      <clipPath id="${id}-b">${base}</clipPath>
    </defs>
    <g fill="${c.fill}">${finial}</g>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${finial}</g>
    <g fill="${c.fill}">${mitre}</g>
    <g clip-path="url(#${id}-m)" fill="${c.shade}">
      <path d="M52 20h20v54H54c4-11 4-29-2-54Z"/>
    </g>
    <path d="M58.5 34.5 47.5 46" fill="none" stroke="${c.stroke}" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M39.5 64.5h21" fill="none" stroke="${c.inner}" stroke-width="2" stroke-linecap="round" opacity="${side === 'w' ? '0.45' : '0.75'}"/>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${mitre}</g>
    <g fill="${c.fill}">${base}</g>
    <g clip-path="url(#${id}-b)" fill="${c.shade}">
      <path d="M56 68h28v22H56Z"/>
    </g>
    <path d="M26 79.5h48" fill="none" stroke="${c.inner}" stroke-width="2" stroke-linecap="round" opacity="${side === 'w' ? '0.35' : '0.7'}"/>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${base}</g>
  `);
}

function buildQueen(side) {
  const c = PALETTE[side];
  const id = `neo-q-${side}`;
  const body = `<path d="M16.5 33 27.5 66l2.5 8c1.4 4.2-.2 6.8-.2 8.7 0 2.4 1.9 4.3 4.6 4.3h31.2c2.7 0 4.6-1.9 4.6-4.3 0-1.9-1.6-4.5-.2-8.7l2.5-8L83.5 33 67.5 50.5 65 24.5 54.5 47.5 50 21l-4.5 26.5L35 24.5l-2.5 26L16.5 33Z"/>`;
  const balls = `
    <circle cx="15" cy="28.5" r="4.6"/>
    <circle cx="33.5" cy="20" r="4.6"/>
    <circle cx="50" cy="16" r="4.8"/>
    <circle cx="66.5" cy="20" r="4.6"/>
    <circle cx="85" cy="28.5" r="4.6"/>
  `;
  return svg(`
    <defs><clipPath id="${id}">${body}</clipPath></defs>
    <g fill="${c.fill}">${body}</g>
    <g clip-path="url(#${id})" fill="${c.shade}">
      <path d="M56 18h32v72H56c4-22 3-46 0-72Z"/>
    </g>
    <path d="M29.5 68.5c6.4-2.2 13.4-3.3 20.5-3.3s14.1 1.1 20.5 3.3" fill="none" stroke="${c.inner}" stroke-width="2.1" stroke-linecap="round" opacity="${side === 'w' ? '0.5' : '0.85'}"/>
    <path d="M32 76.5c5.8-1.9 11.9-2.8 18-2.8s12.2.9 18 2.8" fill="none" stroke="${c.inner}" stroke-width="2.1" stroke-linecap="round" opacity="${side === 'w' ? '0.45' : '0.8'}"/>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${body}</g>
    <g fill="${c.fill}" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${balls}</g>
  `);
}

function buildKing(side) {
  const c = PALETTE[side];
  const id = `neo-k-${side}`;
  const body = `<path d="M50 34.5c-5.4-6.1-15.6-8.9-23.6-4.2-8.4 4.9-10.6 16-5.3 25.3 3.7 6.5 8.1 10.6 10.4 14.3V82c0 3 2.3 5 5.6 5h25.8c3.3 0 5.6-2 5.6-5V69.9c2.3-3.7 6.7-7.8 10.4-14.3 5.3-9.3 3.1-20.4-5.3-25.3-8-4.7-18.2-1.9-23.6 4.2Z"/>`;
  const cross = `<path d="M46.5 10.5h7v6.2h6.8v6.8h-6.8v7h-7v-7h-6.8v-6.8h6.8v-6.2Z"/>`;
  return svg(`
    <defs><clipPath id="${id}">${body}</clipPath></defs>
    <g fill="${c.fill}" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${cross}</g>
    <g fill="${c.fill}">${body}</g>
    <g clip-path="url(#${id})" fill="${c.shade}">
      <path d="M56 24h30v66H56c4-22 3-44 0-66Z"/>
    </g>
    <path d="M50 35.5v30" fill="none" stroke="${c.stroke}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M31.5 68.5c5.9-2.4 12.2-3.6 18.5-3.6s12.6 1.2 18.5 3.6" fill="none" stroke="${c.inner}" stroke-width="2.1" stroke-linecap="round" opacity="${side === 'w' ? '0.55' : '0.85'}"/>
    <path d="M32 76.5c5.8-2 11.9-3 18-3s12.2 1 18 3" fill="none" stroke="${c.inner}" stroke-width="2.1" stroke-linecap="round" opacity="${side === 'w' ? '0.45' : '0.8'}"/>
    <g fill="none" stroke="${c.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${body}</g>
  `);
}

const PIECE_SVGS = {
  wp: buildPawn('w'),
  wr: buildRook('w'),
  wn: buildKnight('w'),
  wb: buildBishop('w'),
  wq: buildQueen('w'),
  wk: buildKing('w'),
  bp: buildPawn('b'),
  br: buildRook('b'),
  bn: buildKnight('b'),
  bb: buildBishop('b'),
  bq: buildQueen('b'),
  bk: buildKing('b')
};

const PALETTES = {
  neo: {
    w: { fill: '#ffffff', shade: '#d8dadb', stroke: '#434240', inner: '#434240' },
    b: { fill: '#555351', shade: '#403e3c', stroke: '#2a2927', inner: '#353331' },
    strokeWidth: '2.8',
    shaded: true
  },
  classic: {
    w: { fill: '#fdf4dc', shade: '#e0cc9f', stroke: '#2c2118', inner: '#5e442c' },
    b: { fill: '#382c24', shade: '#221914', stroke: '#16100c', inner: '#c8b48c' },
    strokeWidth: '3.2',
    shaded: true
  },
  minimal: {
    w: { fill: '#ffffff', shade: '#ffffff', stroke: '#262626', inner: '#262626' },
    b: { fill: '#262626', shade: '#262626', stroke: '#d6d6d6', inner: '#bdbdbd' },
    strokeWidth: '3.0',
    shaded: false
  }
};

function buildSetSvgs(setName) {
  const pal = PALETTES[setName] || PALETTES.neo;
  const map = {};
  for (const side of ['w', 'b']) {
    const base = {
      p: buildPawn(side),
      r: buildRook(side),
      n: buildKnight(side),
      b: buildBishop(side),
      q: buildQueen(side),
      k: buildKing(side)
    };
    const orig = PALETTE[side];
    const next = pal[side];
    for (const [k, raw] of Object.entries(base)) {
      let out = raw;
      if (setName !== 'neo') {
        out = out
          .replaceAll(`fill="${orig.fill}"`, `fill="${next.fill}"`)
          .replaceAll(`fill="${orig.shade}"`, pal.shaded ? `fill="${next.shade}"` : 'fill="none" opacity="0"')
          .replaceAll(`stroke="${orig.stroke}"`, `stroke="${next.stroke}"`)
          .replaceAll(`stroke="${orig.inner}"`, `stroke="${next.inner}"`)
          .replaceAll('stroke-width="2.8"', `stroke-width="${pal.strokeWidth}"`);
      }
      map[`${side}${k}`] = out;
    }
  }
  return map;
}

const PIECE_SET_CACHE = new Map();
const URI_CACHE = new Map();
let activePieceSet = 'neo';

function getSetMap(setName) {
  const key = PALETTES[setName] ? setName : 'neo';
  if (!PIECE_SET_CACHE.has(key)) {
    PIECE_SET_CACHE.set(key, key === 'neo' ? PIECE_SVGS : buildSetSvgs(key));
  }
  return PIECE_SET_CACHE.get(key);
}

export function setPieceSet(name) {
  activePieceSet = PALETTES[name] ? name : 'neo';
  return activePieceSet;
}

export function getPieceSet() {
  return activePieceSet;
}

export const pieceSvg = (code, setName = activePieceSet) => getSetMap(setName)[code] || '';

export const pieceDataUri = (code, setName = activePieceSet) => {
  const key = PALETTES[setName] ? setName : 'neo';
  const raw = getSetMap(key)[code];
  if (!raw) return '';
  const cacheKey = `${key}:${code}`;
  if (!URI_CACHE.has(cacheKey)) {
    URI_CACHE.set(cacheKey, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(raw)}`);
  }
  return URI_CACHE.get(cacheKey);
};

export const pieceNameDe = (type) => ({
  p: 'Bauer',
  n: 'Springer',
  b: 'Läufer',
  r: 'Turm',
  q: 'Dame',
  k: 'König'
})[type] || 'Figur';

export const pieceNameEn = (type) => ({
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king'
})[type] || 'piece';
