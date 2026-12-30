// Fassade für Brilliant Chess v6.1 (re-exportiert alle modularen Engine-Komponenten)
export {
  ATTACKER_ORDER,
  ENGINE_NAME_RE,
  MATE_SCORE_BASE,
  PIECE_NAMES_DE,
  PIECE_VALUES,
  START_FEN,
  UCI_MOVE_RE,
  buildPositionCommand,
  compareCandidates,
  cpToWinProb,
  discoverLocalEngines,
  estimateWdlFromCp,
  findKingSquareOnBoard,
  getMaxHardware,
  getRecommendedHardware,
  isDeadMinorEndgame,
  makeOpponentTurnFen,
  manhattanDist,
  parseInfoLine,
  parseInfoTelemetry,
  parseUciMove,
  pvToSan,
  resolveEnginePath,
  toUci,
  wdlToWhiteWinProb
} from './engine/utils.js';

export {
  detectTacticMotif,
  evaluateSacrifice,
  findTacticalSacrificeMoves,
  isSacrifice,
  staticExchangeGainForMover
} from './engine/sacrifice.js';

export {
  evaluateBrilliantSetup,
  evaluateLongHorizonPlan,
  findPlannedSacrificeInPv,
  selectBrilliantOrBest
} from './engine/setup.js';

export {
  PLAY_MODES,
  buildPureEngineResult,
  evaluateChecklessCandidate,
  evaluateCustomCandidate,
  evaluateDirtylessCandidate,
  evaluateDrawlessCandidate,
  evaluateEndgamelessCandidate,
  evaluateEngineLegendCandidate,
  evaluateFortresslessCandidate,
  evaluateGambitlessCandidate,
  evaluateKinglessCandidate,
  evaluateLoselessCandidate,
  evaluateNemesisCandidate,
  evaluatePawnlessCandidate,
  evaluateTradelessCandidate,
  evaluateTrickielessCandidate,
  getModeConfig,
  listPlayModes,
  normalizeModeId,
  selectMoveByMode
} from './engine/modes.js';

export {
  CLASSIFICATION_META,
  buildKeyMoments,
  classifyMove,
  computeAccuracy,
  computePhaseRatings,
  createEmptyCounts,
  estimateGameRating,
  pickMoveForStyle
} from './engine/review.js';

export { BrilliantEngine } from './engine/uci.js';
export { listBookMoves, pickBookMove } from './engine/book.js';
export { decodePolyglotMove, probeCustomBook } from './engine/polyglot.js';
export { fetchOnlineGames } from './engine/gameImport.js';
export { generateChess960Fen, isValidChess960BackRank } from './engine/chess960.js';
export {
  ENGINE_CATALOG,
  enrichCatalogWithInstalled,
  findMatchingInstalledEngine,
  getCatalogEntry,
  installEngineFromCatalog,
  isAllowedDownloadUrl,
  selectReleaseAsset,
  uninstallEngineFromCatalog
} from './engine/engineCatalog.js';
export {
  DEFAULT_WEAKNESS_PROFILE,
  WEAKNESS_DIMENSIONS,
  analyzeGamesForWeaknesses,
  extractWeaknessPuzzles,
  normalizeWeaknessProfile,
  parsePgnSanMoves
} from './engine/weakness.js';
export {
  HANDICAP_PRESETS,
  buildHandicapFen,
  getDailyChallengeIndex,
  getTodayDateKey
} from './engine/handicap.js';
export {
  TOURNAMENT_FORMATS,
  buildTournamentCrosstable,
  createTournament,
  getNextPendingMatch,
  getNextPendingMatches,
  getTournamentHighlights,
  getTournamentProgress,
  getTournamentStandings,
  markMatchRunning,
  recordTournamentMatchResult
} from './engine/tournament.js';

import { getRecommendedHardware } from './engine/utils.js';
import { BrilliantEngine } from './engine/uci.js';

/**
 * Rückwärtskompatible Einzelfunktion (startet einmalig eine Engine-Instanz mit Auto-Hardware und schließt sie danach).
 */
export async function getBrilliantOrBestMove(fen, depth = 20, multiPV = 6, extraOptions = {}) {
  const hw = getRecommendedHardware();
  const engine = new BrilliantEngine({
    threads: hw.threads,
    hash: hw.hash,
    ...extraOptions,
    defaultDepth: depth,
    defaultMultiPV: multiPV
  });
  try {
    return await engine.analyze(fen, { depth, multiPV, ...extraOptions });
  } finally {
    await engine.close();
  }
}
