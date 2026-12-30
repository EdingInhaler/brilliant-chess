import { el, state } from './state.js';

export function initShortcuts({
  jumpToPly,
  setMode,
  exitRetryMistake,
  exitShowMoves,
  closeSettingsModal,
  closeModelsModal,
  closeArchiveModal,
  closeCustomModelModal,
  closeTournamentModal,
  closeCommandPalette,
  closeShortcutsModal,
  closeWeaknessModal,
  openShortcutsModal,
  openTournamentModal,
  toggleBlindfold,
  clearSelection,
  renderBoard
}) {
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

    if (e.key === 'Escape') {
      if (el.commandModal && !el.commandModal.hidden) {
        closeCommandPalette?.();
      } else if (el.shortcutsModal && !el.shortcutsModal.hidden) {
        closeShortcutsModal?.();
      } else if (el.weaknessModal && !el.weaknessModal.hidden) {
        closeWeaknessModal?.();
      } else if (el.tournamentModal && !el.tournamentModal.hidden) {
        closeTournamentModal?.();
      } else if (el.archiveModal && !el.archiveModal.hidden) {
        closeArchiveModal?.();
      } else if (el.customModelModal && !el.customModelModal.hidden) {
        closeCustomModelModal?.();
      } else if (el.modelsModal && !el.modelsModal.hidden) {
        closeModelsModal?.();
      } else if (el.settingsModal && !el.settingsModal.hidden) {
        closeSettingsModal?.();
      } else if (el.promoModal && !el.promoModal.hidden) {
        el.promoModal.hidden = true;
        if (state.pendingPromotion) {
          state.pendingPromotion(null);
          state.pendingPromotion = null;
        }
      } else if (state.premove || state.premoveFrom) {
        state.premove = null;
        state.premoveFrom = null;
        renderBoard();
      } else if (state.retryMode) {
        exitRetryMistake?.();
      } else if (state.showMoves) {
        exitShowMoves?.();
      } else if (state.selectedSquare || state.userArrows.length || state.userHighlights.size) {
        clearSelection?.();
        state.userArrows = [];
        state.userHighlights.clear();
        renderBoard();
      }
      return;
    }

    if (e.key === '?') { e.preventDefault(); openShortcutsModal?.(); }
    else if (e.key.toLowerCase() === 't' && state.mode === 'arena') { e.preventDefault(); openTournamentModal?.('auto'); }
    else if (e.key.toLowerCase() === 'b' && state.mode === 'play') { e.preventDefault(); toggleBlindfold?.(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); jumpToPly(state.viewPly - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); jumpToPly(state.viewPly + 1); }
    else if (e.key === 'Home') { e.preventDefault(); jumpToPly(0); }
    else if (e.key === 'End') { e.preventDefault(); jumpToPly(state.moves.length); }
    else if (e.key.toLowerCase() === 'f') el.btnFlip?.click();
    else if (e.key.toLowerCase() === 'a') el.btnToggleArrows?.click();
    else if (e.key.toLowerCase() === 'e') el.btnToggleEnginePlay?.click();
    else if (e.key.toLowerCase() === 'x') el.btnThreat?.click();
    else if (e.key.toLowerCase() === 'l' && state.mode !== 'trainer' && state.mode !== 'pure') el.btnArchitect?.click();
    else if (e.key.toLowerCase() === 'r') setMode(state.mode === 'pure' ? 'analyze' : 'pure');
    else if (e.key.toLowerCase() === 'm') el.btnSound?.click();
    else if (e.key.toLowerCase() === 'p' && state.mode !== 'trainer') el.btnPauseAnalysis?.click();
    else if (e.code === 'Space' && state.mode !== 'trainer' && state.mode !== 'arena') {
      e.preventDefault();
      el.btnEngineMove?.click();
    }
  });
}
