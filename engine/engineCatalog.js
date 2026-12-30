import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { ENGINE_NAME_RE, discoverLocalEngines } from './utils.js';

const execFileAsync = promisify(execFile);

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'codeload.github.com'
]);

const MAX_DOWNLOAD_BYTES = 180 * 1024 * 1024; // 180 MB Schutzlimit

export const ENGINE_CATALOG = [
  {
    id: 'sf19',
    name: 'Stockfish 19',
    shortName: 'SF 19',
    version: '19',
    elo: '~3650',
    category: 'stockfish',
    badge: 'Weltmeister',
    accent: '#4caf50',
    installable: true,
    repo: 'official-stockfish/Stockfish',
    releaseTag: 'sf_19',
    url: 'https://stockfishchess.org/download/',
    releasesUrl: 'https://github.com/official-stockfish/Stockfish/releases/tag/sf_19',
    binaryMatch: /stockfish[-_ ]?19|sf[-_ ]?19/i,
    description: 'Neueste Stockfish-Generation mit Universal Binaries & SFNNv16-Netzwerk.',
    note: 'Echte Binary via 1-Klick-Install oder sofort als Stil-Profil spielbar.'
  },
  {
    id: 'sf18',
    name: 'Stockfish 18',
    shortName: 'SF 18',
    version: '18',
    elo: '~3615',
    category: 'stockfish',
    badge: 'Legendär',
    accent: '#66bb6a',
    installable: true,
    repo: 'official-stockfish/Stockfish',
    releaseTag: 'sf_18',
    url: 'https://github.com/official-stockfish/Stockfish/releases/tag/sf_18',
    releasesUrl: 'https://github.com/official-stockfish/Stockfish/releases/tag/sf_18',
    binaryMatch: /stockfish[-_ ]?18|sf[-_ ]?18/i,
    description: 'Verfeinerte Correction-History-Suche mit starker Festungs- & Patt-Erkennung.',
    note: 'Echte Binary via 1-Klick-Install oder sofort als Stil-Profil spielbar.'
  },
  {
    id: 'sf17',
    name: 'Stockfish 17.1',
    shortName: 'SF 17',
    version: '17.1',
    elo: '~3590',
    category: 'stockfish',
    badge: 'Dual-NNUE',
    accent: '#81c784',
    installable: true,
    repo: 'official-stockfish/Stockfish',
    releaseTag: 'sf_17.1',
    url: 'https://github.com/official-stockfish/Stockfish/releases/tag/sf_17.1',
    releasesUrl: 'https://github.com/official-stockfish/Stockfish/releases/tag/sf_17.1',
    binaryMatch: /stockfish[-_ ]?17(\.1)?|sf[-_ ]?17/i,
    description: 'Effiziente Dual-NNUE-Ära mit blitzschneller Taktik-Präzision.',
    note: 'Echte Binary via 1-Klick-Install oder sofort als Stil-Profil spielbar.'
  },
  {
    id: 'sf16',
    name: 'Stockfish 16.1',
    shortName: 'SF 16',
    version: '16.1',
    elo: '~3560',
    category: 'stockfish',
    badge: 'Klassiker',
    accent: '#26a69a',
    installable: true,
    repo: 'official-stockfish/Stockfish',
    releaseTag: 'sf_16.1',
    url: 'https://github.com/official-stockfish/Stockfish/releases/tag/sf_16.1',
    releasesUrl: 'https://github.com/official-stockfish/Stockfish/releases/tag/sf_16.1',
    binaryMatch: /stockfish[-_ ]?16(\.1)?|sf[-_ ]?16/i,
    description: 'Erste Stockfish-Generation vollständig ohne klassische HCE-Bewertung.',
    note: 'Echte Binary via 1-Klick-Install oder sofort als Stil-Profil spielbar.'
  },
  {
    id: 'sf15',
    name: 'Stockfish 15.1',
    shortName: 'SF 15',
    version: '15.1',
    elo: '~3520',
    category: 'stockfish',
    badge: 'Retro-Titan',
    accent: '#00897b',
    installable: false,
    repo: 'official-stockfish/Stockfish',
    releaseTag: 'sf_15.1',
    url: 'https://stockfishchess.org/download/',
    releasesUrl: 'https://github.com/official-stockfish/Stockfish/releases/tag/sf_15.1',
    binaryMatch: /stockfish[-_ ]?15(\.1)?|sf[-_ ]?15/i,
    description: 'Letzte Ära mit Hybrid-Bewertung — bekannt für scharfe Angriffe.',
    note: 'Stockfish 15.1 bietet keine fertigen GitHub-Binaries — Download auf stockfishchess.org oder sofort als Stil-Profil spielbar.'
  },
  {
    id: 'leela',
    name: 'Leela Chess Zero (Lc0)',
    shortName: 'Leela',
    version: 'Latest',
    elo: '~3550',
    category: 'neural',
    badge: 'Neural / MCTS',
    accent: '#42a5f5',
    installable: true,
    repo: 'LeelaChessZero/lc0',
    releaseTag: 'latest',
    url: 'https://lczero.org/play/quickstart/',
    releasesUrl: 'https://github.com/LeelaChessZero/lc0/releases',
    binaryMatch: /lc0|leela|lczero/i,
    description: 'AlphaZero-inspirierte neuronale MCTS-Engine mit tiefem Raum- & Positionsspiel.',
    note: 'CPU-Build (OpenBLAS/DNNL) wird bevorzugt; optional eigenes Netzwerk (.pb.gz) in engines/leela/ legen.'
  },
  {
    id: 'reckless',
    name: 'Reckless',
    shortName: 'Reckless',
    version: 'Latest',
    elo: '~3550',
    category: 'top',
    badge: 'Empfohlen',
    accent: '#ff7a18',
    installable: true,
    repo: 'codedeliveryservice/Reckless',
    releaseTag: 'latest',
    url: 'https://github.com/codedeliveryservice/Reckless/releases',
    releasesUrl: 'https://github.com/codedeliveryservice/Reckless/releases',
    binaryMatch: /reckless/i,
    description: 'Extrem starke taktische Open-Source-NNUE-Engine — die Heim-Engine von Brilliant Chess.',
    note: 'Echte Binary via 1-Klick-Install.'
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    shortName: 'Obsidian',
    version: 'Latest',
    elo: '~3570',
    category: 'top',
    badge: 'Lc0-NNUE',
    accent: '#7e57c2',
    installable: true,
    repo: 'gab8192/Obsidian',
    releaseTag: 'latest',
    url: 'https://github.com/gab8192/Obsidian/releases',
    releasesUrl: 'https://github.com/gab8192/Obsidian/releases',
    binaryMatch: /obsidian/i,
    description: 'Top-Tier C++ NNUE-Engine mit auf Leela-Daten trainierten Netzen.',
    note: 'Echte Binary via 1-Klick-Install oder sofort als Stil-Profil spielbar.'
  },
  {
    id: 'plentychess',
    name: 'PlentyChess',
    shortName: 'PlentyChess',
    version: 'Latest',
    elo: '~3560',
    category: 'top',
    badge: 'TCEC Top',
    accent: '#29b6f6',
    installable: true,
    repo: 'Yoshie2000/PlentyChess',
    releaseTag: 'latest',
    url: 'https://github.com/Yoshie2000/PlentyChess/releases',
    releasesUrl: 'https://github.com/Yoshie2000/PlentyChess/releases',
    binaryMatch: /plentychess/i,
    description: 'Spitzen-NNUE-Engine aus Milliarden selbstgespielter Stellungen.',
    note: 'Echte Binary via 1-Klick-Install.'
  },
  {
    id: 'berserk',
    name: 'Berserk',
    shortName: 'Berserk',
    version: 'Latest',
    elo: '~3540',
    category: 'top',
    badge: 'Aggressiv',
    accent: '#ef5350',
    installable: true,
    repo: 'jhonnold/berserk',
    releaseTag: 'latest',
    url: 'https://github.com/jhonnold/berserk/releases',
    releasesUrl: 'https://github.com/jhonnold/berserk/releases',
    binaryMatch: /berserk/i,
    description: 'Kampfstarke C-UCI-Engine mit Fokus auf Tempo, Aktivität und Angriff.',
    note: 'Echte Binary via 1-Klick-Install oder sofort als Stil-Profil spielbar.'
  },
  {
    id: 'caissa',
    name: 'Caissa',
    shortName: 'Caissa',
    version: 'Latest',
    elo: '~3560',
    category: 'top',
    badge: 'Self-Play',
    accent: '#26c6da',
    installable: true,
    repo: 'Witek902/Caissa',
    releaseTag: 'latest',
    url: 'https://github.com/Witek902/Caissa/releases',
    releasesUrl: 'https://github.com/Witek902/Caissa/releases',
    binaryMatch: /caissa/i,
    description: 'Sehr starke C++ NNUE-Engine aus reinem Self-Play.',
    note: 'Echte Binary via 1-Klick-Install.'
  },
  {
    id: 'viridithas',
    name: 'Viridithas',
    shortName: 'Viridithas',
    version: 'Latest',
    elo: '~3520',
    category: 'top',
    badge: 'Rust',
    accent: '#ffa726',
    installable: true,
    repo: 'cosmobobak/viridithas',
    releaseTag: 'latest',
    url: 'https://github.com/cosmobobak/viridithas/releases',
    releasesUrl: 'https://github.com/cosmobobak/viridithas/releases',
    binaryMatch: /viridithas/i,
    description: 'Eine der stärksten in Rust geschriebenen Schach-Engines mit NNUE.',
    note: 'Echte Binary via 1-Klick-Install.'
  },
  {
    id: 'integral',
    name: 'Integral',
    shortName: 'Integral',
    version: 'Latest',
    elo: '~3510',
    category: 'top',
    badge: 'Premier Div.',
    accent: '#ab47bc',
    installable: true,
    repo: 'aronpetko/integral',
    releaseTag: 'latest',
    url: 'https://github.com/aronpetko/integral/releases',
    releasesUrl: 'https://github.com/aronpetko/integral/releases',
    binaryMatch: /integral/i,
    description: 'Moderne TCEC Premier-Division-Engine mit präzisem Positionsspiel.',
    note: 'Echte Binary via 1-Klick-Install.'
  },
  {
    id: 'alexandria',
    name: 'Alexandria',
    shortName: 'Alexandria',
    version: 'Latest',
    elo: '~3500',
    category: 'top',
    badge: 'CCRL Top 10',
    accent: '#ec407a',
    installable: true,
    repo: 'PGG106/Alexandria',
    releaseTag: 'latest',
    url: 'https://github.com/PGG106/Alexandria/releases',
    releasesUrl: 'https://github.com/PGG106/Alexandria/releases',
    binaryMatch: /alexandria/i,
    description: 'Bewährte C++ NNUE-Engine aus den CCRL Top 10.',
    note: 'Echte Binary via 1-Klick-Install.'
  },
  {
    id: 'maia',
    name: 'Maia Chess (Human-NN)',
    shortName: 'Maia',
    version: '1100–1900',
    elo: '~1500–1900',
    category: 'neural',
    badge: 'Human-NN',
    accent: '#ffb74d',
    installable: false,
    repo: null,
    releaseTag: null,
    url: 'https://maiachess.com/',
    releasesUrl: 'https://github.com/CSSLab/maia-chess/releases',
    binaryMatch: /maia/i,
    description: 'Auf echten Menschen-Partien trainiertes neuronales Netz für Lc0.',
    note: 'Gewichte für Lc0 + sofort als Stil-Profil spielbar.'
  },
  {
    id: 'dragon',
    name: 'Komodo Dragon',
    shortName: 'Dragon',
    version: '3.x',
    elo: '~3560',
    category: 'legend',
    badge: 'Positionell',
    accent: '#a1887f',
    installable: false,
    repo: null,
    releaseTag: null,
    url: 'https://komodochess.com/',
    releasesUrl: null,
    binaryMatch: /dragon|komodo/i,
    description: 'Legendäre Engine mit Fokus auf Bauernstruktur, Prophylaxe und langfristige Zermürbung.',
    note: 'Offizieller Download + sofort als Stil-Profil spielbar.'
  },
  {
    id: 'torch',
    name: 'Torch',
    shortName: 'Torch',
    version: 'TCEC',
    elo: '~3600',
    category: 'legend',
    badge: 'Closed Source',
    accent: '#ff5722',
    installable: false,
    repo: null,
    releaseTag: null,
    url: 'https://www.chess.com/news/view/announcing-torch-chess-engine',
    releasesUrl: null,
    binaryMatch: /torch/i,
    description: 'Die kraftvolle Chess.com-Engine — berühmt für kompromisslose Taktik und Königsangriffe.',
    note: 'Chess.com-exklusiv, sofort als Stil-Profil spielbar.'
  },
  {
    id: 'alphazero',
    name: 'AlphaZero',
    shortName: 'AlphaZero',
    version: '2017',
    elo: 'Legende',
    category: 'legend',
    badge: 'DeepMind',
    accent: '#9575cd',
    installable: false,
    repo: null,
    releaseTag: null,
    url: 'https://deepmind.google/discover/blog/alphazero-shedding-new-light-on-chess-shogi-and-go/',
    releasesUrl: null,
    binaryMatch: null,
    description: 'DeepMinds revolutionäre KI: Flügelbauernstürme, Raum-Quetschung & intuitive Opfer.',
    note: 'DeepMind-Legende (nicht öffentlich), sofort als Stil-Profil spielbar.'
  }
];

const CATALOG_MAP = new Map(ENGINE_CATALOG.map((e) => [e.id, e]));

export function getCatalogEntry(id) {
  if (typeof id !== 'string') return null;
  return CATALOG_MAP.get(id.trim().toLowerCase()) || null;
}

/**
 * Findet eine passende lokal installierte UCI-Binary für eine Katalog- oder Stil-ID.
 */
export function findMatchingInstalledEngine(styleOrCatalogId, availableEngines = []) {
  const clean = typeof styleOrCatalogId === 'string' ? styleOrCatalogId.trim().toLowerCase() : '';
  if (!clean || !Array.isArray(availableEngines) || availableEngines.length === 0) return null;

  // 1. Exakter Ordner-Treffer aus engines/<id>/
  const byCat = availableEngines.find((e) => e.catalogId && String(e.catalogId).toLowerCase() === clean);
  if (byCat) return byCat;

  // 2. Regex-Treffer aus Katalog auf Dateiname/Pfad
  const entry = CATALOG_MAP.get(clean);
  if (!entry || !entry.binaryMatch) return null;

  const byRegex = availableEngines.find((e) => entry.binaryMatch.test(String(e.name || '')) || entry.binaryMatch.test(path.basename(String(e.path || ''))));
  return byRegex || null;
}

/**
 * Reichert den Katalog mit dem lokalen Installationsstatus an.
 */
export function enrichCatalogWithInstalled(availableEngines = []) {
  return ENGINE_CATALOG.map((entry) => {
    const match = findMatchingInstalledEngine(entry.id, availableEngines);
    return {
      id: entry.id,
      name: entry.name,
      shortName: entry.shortName,
      version: entry.version,
      elo: entry.elo,
      category: entry.category,
      badge: entry.badge,
      accent: entry.accent,
      installable: Boolean(entry.installable),
      repo: entry.repo || null,
      releaseTag: entry.releaseTag || null,
      url: entry.url,
      releasesUrl: entry.releasesUrl || null,
      description: entry.description,
      note: entry.note,
      installed: Boolean(match),
      installedPath: match?.path || null,
      installedName: match?.name || null
    };
  });
}

/**
 * Prüft, ob eine Download-URL sicher und auf erlaubten GitHub-Hosts liegt.
 */
export function isAllowedDownloadUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Wählt das beste Release-Asset für Betriebssystem, Architektur und Engine-Typ.
 */
export function selectReleaseAsset(assets = [], { platform = process.platform, arch = process.arch, engineId = '' } = {}) {
  if (!Array.isArray(assets) || assets.length === 0) return null;

  const BAD_RE = /\.(asc|sig|sha256|sha512|md5|txt|json|pdf|deb|rpm|apk|dmg|msi)$|android|ios|riscv|loongarch|ppc|s390|armv7|arm32|source|\bsrc\b|cuda|cudnn|rocm|hip|opencl|vulkan|metal|directml|dx12|onnx/i;
  const isLc0 = String(engineId).toLowerCase() === 'leela' || String(engineId).toLowerCase() === 'lc0';

  const scored = [];
  for (const asset of assets) {
    const name = String(asset?.name || '');
    const lower = name.toLowerCase();
    const url = String(asset?.browser_download_url || '');
    if (!name || !url || !isAllowedDownloadUrl(url)) continue;

    // CUDA/OpenCL/etc. für Lc0 nur ausschließen, damit CPU-Build gewinnt
    if (/\.(asc|sig|sha256|sha512|md5|txt|json|pdf|apk)$/i.test(lower)) continue;
    if (/android|ios|riscv|loongarch|ppc|s390|armv7|arm32|source|\bsrc\b/i.test(lower)) continue;
    if (isLc0 && /(cuda|cudnn|rocm|hip|opencl|vulkan|dx12|directml|onnx)/i.test(lower) && !/cpu|openblas|dnnl|blas/i.test(lower)) {
      continue;
    }

    let score = 0;

    // Betriebssystem-Match
    const isWin = /windows|win64|win-x64|win-x86|mingw|\bwin\b|\.exe$/i.test(lower);
    const isLinux = /linux|ubuntu|debian|gnu/i.test(lower);
    const isMac = /macos|darwin|osx|apple/i.test(lower);

    if (platform === 'win32') {
      if (isWin) score += 100;
      else if (isLinux || isMac) continue;
    } else if (platform === 'linux') {
      if (isLinux) score += 100;
      else if (isWin || isMac) continue;
    } else if (platform === 'darwin') {
      if (isMac) score += 100;
      else if (isWin || isLinux) continue;
    }

    // Architektur-Match (harter Ausschluss verhindert ARM64 auf x64 und umgekehrt)
    const isArm = /arm64|aarch64|armv8|m1|m2|m3|apple-silicon|\bneon\b/i.test(lower);
    const isX64 = /x86[-_]?64|amd64|\bx64\b|avx2|avx512|sse41|sse4|sse2|popcnt|bmi2|pext|vnni|\bv3\b/i.test(lower);
    const isMacUniversal = platform === 'darwin' && isMac && /universal/i.test(lower) && !isArm && !isX64;

    if (arch === 'arm64') {
      if (isX64 && !isArm && !isMacUniversal) continue;
      if (isArm || isMacUniversal) score += 45;
    } else {
      if (isArm) continue;
      if (isX64) score += 25;
      if (/universal/i.test(lower)) score += 35;
      else if (/avx2/i.test(lower) && !/avx512|vnni|pext|bmi2/i.test(lower)) score += 32;
      else if (/avx2/i.test(lower) && !/avx512|vnni/i.test(lower)) score += 26;
      else if (/sse41|sse4|popcnt|x86[-_]?64[-_]?v3/i.test(lower)) score += 22;
      else if (/x86[-_]?64|amd64|\bx64\b|generic/i.test(lower)) score += 16;
      if (/avx512|vnni/i.test(lower)) score -= 10;
    }

    // Für Lc0: CPU/OpenBLAS/DNNL stark bevorzugen
    if (isLc0) {
      if (/cpu[-_]?openblas|openblas/i.test(lower)) score += 45;
      else if (/cpu[-_]?dnnl|dnnl/i.test(lower)) score += 40;
      else if (/cpu/i.test(lower)) score += 30;
    }

    // Archivformate / direkte Binaries bewerten
    if (platform === 'win32' && /\.zip$/i.test(lower)) score += 12;
    else if (platform === 'win32' && /\.exe$/i.test(lower)) score += 14;
    else if (platform !== 'win32' && /\.(tar\.gz|tgz|tar)$/i.test(lower)) score += 12;
    else if (platform !== 'win32' && /\.zip$/i.test(lower)) score += 8;

    // 7z/rar leicht abwerten (oft kein Standard-CLI auf PC)
    if (/\.(7z|rar)$/i.test(lower)) score -= 40;
    if (BAD_RE.test(lower) && !isLc0) score -= 20;
    if (score > 0) {
      scored.push({ asset, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.asset || null;
}

function assertSafeTargetDir(baseDir, subName) {
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, subName);
  if (!target.startsWith(resolvedBase + path.sep)) {
    throw new Error('Ungültiges Installationsverzeichnis.');
  }
  return target;
}

function ensureExecutableRecursive(dir, platform) {
  if (platform === 'win32') return;
  const walk = (cur, depth) => {
    if (depth > 3) return;
    let items = [];
    try {
      items = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const full = path.join(cur, item.name);
      if (item.isDirectory()) {
        walk(full, depth + 1);
      } else if (item.isFile()) {
        const lower = item.name.toLowerCase();
        const ext = path.extname(lower);
        if ((!ext || ext === '.bin') && ENGINE_NAME_RE.test(lower)) {
          try { fs.chmodSync(full, 0o755); } catch { /* ignore */ }
        }
      }
    }
  };
  walk(dir, 0);
}

async function defaultExtractArchive(archivePath, destDir, platform) {
  const lower = archivePath.toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.tar')) {
    await execFileAsync('tar', ['-xf', archivePath, '-C', destDir]);
    return;
  }
  if (lower.endsWith('.zip')) {
    if (platform === 'win32') {
      const safeSrc = archivePath.replace(/'/g, "''");
      const safeDst = destDir.replace(/'/g, "''");
      await execFileAsync('powershell', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -LiteralPath '${safeSrc}' -DestinationPath '${safeDst}' -Force`
      ]);
    } else {
      try {
        await execFileAsync('unzip', ['-oq', archivePath, '-d', destDir]);
      } catch {
        // Fallback auf tar (unterstützt ZIP auf neueren Systemen)
        await execFileAsync('tar', ['-xf', archivePath, '-C', destDir]);
      }
    }
    return;
  }
  throw new Error(`Archivformat wird nicht automatisch entpackt: ${path.basename(archivePath)}`);
}

/**
 * Lädt eine Katalog-Engine direkt vom offiziellen GitHub-Release herunter und installiert sie in engines/<id>/.
 */
export async function installEngineFromCatalog(
  engineId,
  {
    enginesDir,
    platform = process.platform,
    arch = process.arch,
    fetchFn = fetch,
    extractFn = null
  } = {}
) {
  const entry = getCatalogEntry(engineId);
  if (!entry) {
    throw new Error(`Unbekannte Engine-ID: ${engineId}`);
  }
  if (!entry.installable || !entry.repo) {
    throw new Error(`${entry.name} bietet keinen automatischen 1-Klick-Download (${entry.note || 'nur Stil-Profil oder manueller Download'}).`);
  }
  if (!enginesDir) {
    throw new Error('enginesDir ist erforderlich.');
  }

  const releaseEndpoint = entry.releaseTag && entry.releaseTag !== 'latest'
    ? `https://api.github.com/repos/${entry.repo}/releases/tags/${encodeURIComponent(entry.releaseTag)}`
    : `https://api.github.com/repos/${entry.repo}/releases/latest`;

  const relRes = await fetchFn(releaseEndpoint, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'brilliant-chess-v10'
    }
  });
  if (!relRes.ok) {
    throw new Error(`GitHub-Release für ${entry.name} nicht abrufbar (HTTP ${relRes.status}).`);
  }
  const relData = await relRes.json();
  const assets = Array.isArray(relData?.assets) ? relData.assets : [];
  const asset = selectReleaseAsset(assets, { platform, arch, engineId: entry.id });
  if (!asset) {
    throw new Error(`Kein passendes ${platform}/${arch}-Downloadpaket für ${entry.name} gefunden.`);
  }
  if (!isAllowedDownloadUrl(asset.browser_download_url)) {
    throw new Error('Download-URL liegt nicht auf einem erlaubten GitHub-Host.');
  }
  if (Number(asset.size) > MAX_DOWNLOAD_BYTES) {
    throw new Error(`Paket ist zu groß (> ${Math.round(MAX_DOWNLOAD_BYTES / 1024 / 1024)} MB).`);
  }

  const dlRes = await fetchFn(asset.browser_download_url, {
    headers: { 'User-Agent': 'brilliant-chess-v10' }
  });
  if (!dlRes.ok) {
    throw new Error(`Download fehlgeschlagen (HTTP ${dlRes.status}).`);
  }
  const arrBuf = await dlRes.arrayBuffer();
  if (arrBuf.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error('Heruntergeladene Datei überschreitet das Größenlimit.');
  }

  fs.mkdirSync(enginesDir, { recursive: true });
  const targetDir = assertSafeTargetDir(enginesDir, entry.id);
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  const safeAssetName = path.basename(String(asset.name || `${entry.id}.bin`)).replace(/[^a-zA-Z0-9._-]/g, '_');
  const destFile = assertSafeTargetDir(targetDir, safeAssetName);
  fs.writeFileSync(destFile, Buffer.from(arrBuf));

  const lowerName = safeAssetName.toLowerCase();
  const isArchive = /\.(zip|tar\.gz|tgz|tar)$/i.test(lowerName);
  if (isArchive) {
    const extractor = typeof extractFn === 'function' ? extractFn : (src, dst) => defaultExtractArchive(src, dst, platform);
    await extractor(destFile, targetDir);
    try { fs.unlinkSync(destFile); } catch { /* ignore */ }
  } else if (platform !== 'win32') {
    try { fs.chmodSync(destFile, 0o755); } catch { /* ignore */ }
  }

  ensureExecutableRecursive(targetDir, platform);

  const discoveredAll = discoverLocalEngines(path.dirname(enginesDir), platform, { enginesDir, arch });
  const targetPrefix = path.resolve(targetDir) + path.sep;
  const discovered = discoveredAll.filter((e) => path.resolve(e.path).startsWith(targetPrefix));
  const installedBinary = discovered[0] || (!isArchive ? { path: destFile, name: `${entry.id}/${safeAssetName}` } : null);
  if (isArchive && !installedBinary) {
    throw new Error(`Archiv für ${entry.name} entpackt, aber keine kompatible ${platform}/${arch}-Binary gefunden.`);
  }

  return {
    ok: true,
    id: entry.id,
    name: entry.name,
    tagName: relData.tag_name || entry.releaseTag || 'latest',
    assetName: safeAssetName,
    installedPath: installedBinary?.path || null,
    installedName: installedBinary?.name || null,
    installedDir: targetDir
  };
}

/**
 * Entfernt eine lokal über den Katalog installierte Engine aus engines/<id>/.
 */
export function uninstallEngineFromCatalog(engineId, { enginesDir } = {}) {
  const entry = getCatalogEntry(engineId);
  if (!entry) {
    throw new Error(`Unbekannte Engine-ID: ${engineId}`);
  }
  if (!enginesDir) {
    throw new Error('enginesDir ist erforderlich.');
  }
  const targetDir = assertSafeTargetDir(enginesDir, entry.id);
  const removed = fs.existsSync(targetDir);
  if (removed) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  return {
    ok: true,
    id: entry.id,
    name: entry.name,
    removed
  };
}
