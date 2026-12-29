// Chess960 (Fischer Random) Generator nach Scharnagl-Nummerierung (0–959)

const KNIGHT_PAIRS = [
  [0, 1], [0, 2], [0, 3], [0, 4],
  [1, 2], [1, 3], [1, 4],
  [2, 3], [2, 4],
  [3, 4]
];

/**
 * Prüft, ob eine Grundreihe eine gültige Chess960-Aufstellung ist
 * (alle 8 Figuren vorhanden, Läufer ungleichfarbig, König zwischen den Türmen).
 */
export function isValidChess960BackRank(rankStr) {
  if (typeof rankStr !== 'string' || rankStr.length !== 8) return false;
  const upper = rankStr.toUpperCase();
  const sorted = upper.split('').sort().join('');
  if (sorted !== 'BBKNNQRR') return false;

  const bishopIndices = [];
  const rookIndices = [];
  let kingIdx = -1;
  for (let i = 0; i < 8; i++) {
    const ch = upper[i];
    if (ch === 'B') bishopIndices.push(i);
    else if (ch === 'R') rookIndices.push(i);
    else if (ch === 'K') kingIdx = i;
  }
  if (bishopIndices.length !== 2 || (bishopIndices[0] % 2) === (bishopIndices[1] % 2)) {
    return false;
  }
  return rookIndices.length === 2 && kingIdx > rookIndices[0] && kingIdx < rookIndices[1];
}

/**
 * Erzeugt eine Chess960-Startstellung (ID 0–959, ohne Rochaderechte für maximale Engine-/chess.js-Kompatibilität).
 */
export function generateChess960Fen(positionId = null) {
  const id = Number.isInteger(positionId) && positionId >= 0 && positionId < 960
    ? positionId
    : Math.floor(Math.random() * 960);

  let n = id;
  const rank = new Array(8).fill(null);

  // 1. Hellfeldriger Läufer (1, 3, 5, 7)
  const b1 = n % 4;
  n = Math.floor(n / 4);
  rank[b1 * 2 + 1] = 'B';

  // 2. Dunkelfeldriger Läufer (0, 2, 4, 6)
  const b2 = n % 4;
  n = Math.floor(n / 4);
  rank[b2 * 2] = 'B';

  // 3. Dame auf einem der 6 freien Felder
  const qPos = n % 6;
  n = Math.floor(n / 6);
  let empty = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) empty.push(i);
  rank[empty[qPos]] = 'Q';

  // 4. Zwei Springer auf zwei der 5 freien Felder
  const nIdx = n % 10;
  empty = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) empty.push(i);
  const [k1, k2] = KNIGHT_PAIRS[nIdx];
  rank[empty[k1]] = 'N';
  rank[empty[k2]] = 'N';

  // 5. Verbleibende 3 Felder: R, K, R (König garantiert zwischen den Türmen)
  empty = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) empty.push(i);
  rank[empty[0]] = 'R';
  rank[empty[1]] = 'K';
  rank[empty[2]] = 'R';

  const whiteRank = rank.join('');
  const blackRank = whiteRank.toLowerCase();
  return {
    id,
    backRank: whiteRank,
    fen: `${blackRank}/pppppppp/8/8/8/8/PPPPPPPP/${whiteRank} w - - 0 1`
  };
}
