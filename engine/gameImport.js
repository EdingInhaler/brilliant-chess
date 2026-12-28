const USERNAME_RE = /^[a-zA-Z0-9_-]{1,40}$/;
const USER_AGENT = 'BrilliantChess/3.2 (local-chess-studio)';
const FETCH_TIMEOUT_MS = 12000;

const DRAW_RESULTS = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
  'draw'
]);

const LOSS_RESULTS = new Set([
  'checkmated',
  'timeout',
  'resigned',
  'abandoned',
  'lose',
  'kingofthehill',
  'threecheck',
  'bughousepartnerlose'
]);

function makeHttpError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function parsePgnHeader(pgn, key) {
  if (typeof pgn !== 'string') return '';
  const re = new RegExp(`^\\[${key}\\s+"([^"]*)"\\]`, 'm');
  const m = pgn.match(re);
  return m ? m[1].trim() : '';
}

function formatChessComTimeControl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  if (raw.includes('/')) {
    const parts = raw.split('/');
    const secs = Number(parts[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return `${Math.max(1, Math.round(secs / 86400))}T`;
    }
    return raw;
  }
  const [baseStr, incStr] = raw.split('+');
  const baseSec = Number(baseStr);
  if (!Number.isFinite(baseSec) || baseSec <= 0) return raw;
  const incSec = Number(incStr) || 0;
  const mins = baseSec >= 60 ? `${Math.round(baseSec / 60)}` : `0.${Math.round((baseSec / 60) * 10)}`;
  return `${mins}+${incSec}`;
}

function openingFromEcoUrl(ecoUrl) {
  if (!ecoUrl || typeof ecoUrl !== 'string') return '';
  try {
    const u = new URL(ecoUrl);
    const slug = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    if (!slug) return '';
    return slug
      .replace(/-\d+\..*$/, '')
      .replace(/-/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

function chessComScore(wResult, bResult, pgn) {
  if (wResult === 'win') return '1-0';
  if (bResult === 'win') return '0-1';
  if (DRAW_RESULTS.has(wResult) || DRAW_RESULTS.has(bResult)) return '½-½';
  const hdr = parsePgnHeader(pgn, 'Result');
  if (hdr === '1/2-1/2') return '½-½';
  if (hdr === '1-0' || hdr === '0-1') return hdr;
  return '*';
}

function chessComUserOutcome(userResult, oppResult) {
  if (userResult === 'win') return 'win';
  if (DRAW_RESULTS.has(userResult) || DRAW_RESULTS.has(oppResult)) return 'draw';
  if (oppResult === 'win' || LOSS_RESULTS.has(userResult)) return 'loss';
  return null;
}

function normalizeChessComGame(g, targetUserLower) {
  const wName = String(g.white?.username || 'Weiß');
  const bName = String(g.black?.username || 'Schwarz');
  const wRes = String(g.white?.result || '').toLowerCase();
  const bRes = String(g.black?.result || '').toLowerCase();
  const userColor = wName.toLowerCase() === targetUserLower ? 'w' : 'b';
  const userResult = userColor === 'w' ? wRes : bRes;
  const oppResult = userColor === 'w' ? bRes : wRes;
  const pgn = String(g.pgn || '');
  const opening = parsePgnHeader(pgn, 'Opening') || openingFromEcoUrl(g.eco) || '';

  return {
    id: String(g.uuid || g.url || `${g.end_time || 0}-${wName}-${bName}`),
    platform: 'chesscom',
    url: typeof g.url === 'string' ? g.url : '',
    endTime: Number.isFinite(g.end_time) ? g.end_time * 1000 : Date.now(),
    timeControl: formatChessComTimeControl(g.time_control),
    timeClass: String(g.time_class || ''),
    rated: Boolean(g.rated),
    white: {
      username: wName,
      rating: Number.isFinite(g.white?.rating) ? g.white.rating : null,
      result: wRes
    },
    black: {
      username: bName,
      rating: Number.isFinite(g.black?.rating) ? g.black.rating : null,
      result: bRes
    },
    score: chessComScore(wRes, bRes, pgn),
    userOutcome: chessComUserOutcome(userResult, oppResult),
    userColor,
    opening,
    pgn
  };
}

function formatLichessPlayer(playerObj, fallback) {
  if (playerObj?.user?.name) return String(playerObj.user.name);
  if (playerObj?.user?.id) return String(playerObj.user.id);
  if (Number.isFinite(playerObj?.aiLevel)) return `Stockfish L${playerObj.aiLevel}`;
  return fallback;
}

function normalizeLichessGame(g, targetUserLower) {
  const wName = formatLichessPlayer(g.players?.white, 'Weiß');
  const bName = formatLichessPlayer(g.players?.black, 'Schwarz');
  const wId = String(g.players?.white?.user?.id || wName).toLowerCase();
  const userColor = wId === targetUserLower || wName.toLowerCase() === targetUserLower ? 'w' : 'b';
  const status = String(g.status || '').toLowerCase();
  const winner = g.winner === 'white' ? 'w' : g.winner === 'black' ? 'b' : null;
  const isDraw = status === 'draw' || status === 'stalemate';
  const score = winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : (isDraw ? '½-½' : '*');
  const userOutcome = winner ? (winner === userColor ? 'win' : 'loss') : (isDraw ? 'draw' : null);

  let timeControl = String(g.speed || '');
  if (g.clock && Number.isFinite(g.clock.initial)) {
    const mins = g.clock.initial >= 60 ? Math.round(g.clock.initial / 60) : 0;
    const inc = Number.isFinite(g.clock.increment) ? g.clock.increment : 0;
    timeControl = mins > 0 ? `${mins}+${inc}` : `${g.clock.initial}s+${inc}`;
  }

  const opening = [g.opening?.eco, g.opening?.name].filter(Boolean).join(' ');
  const endTime = Number.isFinite(g.lastMoveAt)
    ? g.lastMoveAt
    : (Number.isFinite(g.createdAt) ? g.createdAt : Date.now());

  return {
    id: String(g.id || `${endTime}-${wName}-${bName}`),
    platform: 'lichess',
    url: g.id ? `https://lichess.org/${g.id}` : '',
    endTime,
    timeControl,
    timeClass: String(g.speed || g.perf || ''),
    rated: Boolean(g.rated),
    white: {
      username: wName,
      rating: Number.isFinite(g.players?.white?.rating) ? g.players.white.rating : null,
      result: winner === 'w' ? 'win' : (isDraw ? 'draw' : (winner ? 'loss' : status))
    },
    black: {
      username: bName,
      rating: Number.isFinite(g.players?.black?.rating) ? g.players.black.rating : null,
      result: winner === 'b' ? 'win' : (isDraw ? 'draw' : (winner ? 'loss' : status))
    },
    score,
    userOutcome,
    userColor,
    opening,
    pgn: String(g.pgn || '')
  };
}

function mapApiError(platformLabel, username, status) {
  if (status === 404) {
    return makeHttpError(`${platformLabel}-Benutzer „${username}“ nicht gefunden.`, 404);
  }
  if (status === 429) {
    return makeHttpError(`${platformLabel} API-Limit erreicht – bitte kurz warten.`, 429);
  }
  return makeHttpError(`${platformLabel}-API antwortete mit HTTP ${status}.`, 502);
}

/**
 * Lädt und normalisiert aktuelle Standard-Schachpartien von Chess.com oder Lichess.
 */
export async function fetchOnlineGames({ platform, username, limit = 15, fetchFn = fetch } = {}) {
  const normPlatform = String(platform || '').trim().toLowerCase();
  if (normPlatform !== 'chesscom' && normPlatform !== 'lichess') {
    throw makeHttpError('Ungültige Plattform. Erlaubt sind "chesscom" oder "lichess".', 400);
  }

  const cleanUser = String(username || '').trim();
  if (!USERNAME_RE.test(cleanUser)) {
    throw makeHttpError('Ungültiger Benutzername (nur Buchstaben, Zahlen, "_" und "-", max. 40 Zeichen).', 400);
  }

  const numLimit = Number(limit);
  const clampedLimit = Math.max(1, Math.min(30, Number.isFinite(numLimit) ? Math.round(numLimit) : 15));
  const targetUserLower = cleanUser.toLowerCase();

  if (normPlatform === 'chesscom') {
    const archivesUrl = `https://api.chess.com/pub/player/${encodeURIComponent(targetUserLower)}/games/archives`;
    let archRes;
    try {
      archRes = await fetchFn(archivesUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
    } catch (err) {
      throw makeHttpError(`Chess.com nicht erreichbar: ${err.message}`, 502);
    }

    if (!archRes.ok) {
      throw mapApiError('Chess.com', cleanUser, archRes.status);
    }

    const archJson = await archRes.json();
    const archives = Array.isArray(archJson?.archives) ? archJson.archives : [];
    const collected = [];

    for (let i = archives.length - 1; i >= 0 && i >= archives.length - 2 && collected.length < clampedLimit; i--) {
      const monthUrl = archives[i];
      if (typeof monthUrl !== 'string' || !monthUrl.startsWith('https://api.chess.com/')) continue;
      let monthRes;
      try {
        monthRes = await fetchFn(monthUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': USER_AGENT
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
        });
      } catch (err) {
        if (collected.length > 0) break;
        throw makeHttpError(`Chess.com-Archiv nicht erreichbar: ${err.message}`, 502);
      }

      if (!monthRes.ok) {
        if (collected.length > 0) break;
        throw mapApiError('Chess.com', cleanUser, monthRes.status);
      }

      const monthJson = await monthRes.json();
      const rawGames = Array.isArray(monthJson?.games) ? monthJson.games : [];
      for (const g of rawGames) {
        if ((!g.rules || g.rules === 'chess') && typeof g.pgn === 'string' && g.pgn.trim()) {
          collected.push(g);
        }
      }
    }

    collected.sort((a, b) => (b.end_time || 0) - (a.end_time || 0));
    return collected.slice(0, clampedLimit).map((g) => normalizeChessComGame(g, targetUserLower));
  }

  // Lichess NDJSON-Export
  const lichessUrl = `https://lichess.org/api/games/user/${encodeURIComponent(cleanUser)}?max=${clampedLimit}&pgnInJson=true&opening=true&perfType=bullet,blitz,rapid,classical,correspondence`;
  let res;
  try {
    res = await fetchFn(lichessUrl, {
      headers: {
        Accept: 'application/x-ndjson',
        'User-Agent': USER_AGENT
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    });
  } catch (err) {
    throw makeHttpError(`Lichess nicht erreichbar: ${err.message}`, 502);
  }

  if (!res.ok) {
    throw mapApiError('Lichess', cleanUser, res.status);
  }

  const text = await res.text();
  const games = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if ((!parsed.variant || parsed.variant === 'standard') && typeof parsed.pgn === 'string' && parsed.pgn.trim()) {
      games.push(normalizeLichessGame(parsed, targetUserLower));
      if (games.length >= clampedLimit) break;
    }
  }
  return games;
}
