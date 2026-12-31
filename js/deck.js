/**
 * @file deck.js
 * Motor del mazo: Fisher-Yates shuffle, modo progresivo, filtros de nivel/favoritas,
 * salto "Subir la temperatura" (Nivel 3 / Giro), Escudos Paso, historial de undo,
 * cartas propias y gestos swipe fluidos con vibración háptica opcional.
 */

import { getAdaptedPreviaRule, getPreviaVisualMeta } from './previa.js';

const VALID_LEVELS = new Set(['1', '2', '3', 'giro']);
const MAX_CARD_TEXT_LEN = 280;
const MAX_CARD_TAG_LEN = 40;
const MAX_PREVIA_RULE_LEN = 120;
const MAX_CUSTOM_CARDS = 200;
const MAX_TIMER_SECONDS = 120;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

function sanitizeInput(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL_CHARS_RE, '').trim().slice(0, maxLen);
}

export function shuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createDeckController({
  state,
  modes,
  getAllCards,
  getCardsByMode,
  getCardById,
  saveState,
  timer,
  previa,
  players,
  vibrate,
  showToast,
  openModal,
  closeModal,
  onChromeUpdate
}) {
  const els = {
    stage: document.querySelector('.stage'),
    loadingState: document.getElementById('loading-state'),
    errorState: document.getElementById('error-state'),
    card: document.getElementById('active-card'),
    emptyState: document.getElementById('empty-state'),
    emptyEmoji: document.getElementById('empty-emoji'),
    emptyTitle: document.getElementById('empty-title'),
    emptyDesc: document.getElementById('empty-desc'),
    emptySummaryBtn: document.getElementById('empty-summary-btn'),
    emptyPrimaryBtn: document.getElementById('empty-primary-btn'),
    emptyAddBtn: document.getElementById('empty-add-btn'),
    badge: document.getElementById('card-badge'),
    customBadge: document.getElementById('card-custom-badge'),
    text: document.getElementById('card-text'),
    idLabel: document.getElementById('card-id-label'),
    previaPill: document.getElementById('card-previa-pill'),
    previaIcon: document.getElementById('card-previa-icon'),
    previaText: document.getElementById('card-previa-text'),
    swipePass: document.getElementById('swipe-badge-pass'),
    swipeNext: document.getElementById('swipe-badge-next'),
    progressFill: document.getElementById('progress-bar-fill'),
    progressLabel: document.getElementById('progress-label'),
    btnUndo: document.getElementById('btn-undo'),
    btnPass: document.getElementById('btn-pass'),
    btnFav: document.getElementById('btn-fav'),
    favIcon: document.getElementById('fav-icon'),
    btnHeat: document.getElementById('btn-heat'),
    btnNext: document.getElementById('btn-next'),
    customForm: document.getElementById('custom-card-form'),
    customMode: document.getElementById('custom-mode'),
    customLevel: document.getElementById('custom-level'),
    customTag: document.getElementById('custom-tag'),
    customTimer: document.getElementById('custom-timer'),
    customText: document.getElementById('custom-text'),
    customPrevia: document.getElementById('custom-previa')
  };

  let emptyPrimaryAction = 'reset';
  let isTransitioning = false;
  let swipeTimeoutId = null;
  let cardEnterAnim = null;

  function ensureModeStats(modeId) {
    if (!Object.hasOwn(modes, modeId)) {
      return { passed: 0, shieldsUsed: 0, heatJumps: 0 };
    }
    if (!state.statsByMode || typeof state.statsByMode !== 'object') {
      state.statsByMode = Object.create(null);
    }
    if (!Object.hasOwn(state.statsByMode, modeId) || !state.statsByMode[modeId]) {
      state.statsByMode[modeId] = { passed: 0, shieldsUsed: 0, heatJumps: 0 };
    }
    return state.statsByMode[modeId];
  }

  function clearPendingSwipe() {
    if (swipeTimeoutId !== null) {
      window.clearTimeout(swipeTimeoutId);
      swipeTimeoutId = null;
    }
    isTransitioning = false;
  }

  function cardMatchesCurrentFilter(card) {
    if (!card || card.mode !== state.mode) return false;
    if (state.filter === 'favorites') return state.favorites.includes(card.id);
    if (state.filter === 'progressive') return true;
    return card.level === state.filter;
  }

  function triggerHaptic(pattern) {
    if (typeof vibrate === 'function') {
      vibrate(pattern);
    }
  }

  /**
   * Construye la cola del mazo según modo y filtro activo.
   * En modo progresivo avanza 1 -> 2 -> 3 intercalando Giros cada 3-4 cartas.
   */
  function buildQueue(mode, filter) {
    const modeCards = getCardsByMode(mode);

    if (filter === 'favorites') {
      const favSet = new Set(state.favorites);
      return shuffle(modeCards.filter((card) => favSet.has(card.id))).map((c) => c.id);
    }

    const seenSet = new Set(state.seenByMode[mode] || []);
    const unseen = modeCards.filter((card) => !seenSet.has(card.id));

    if (filter !== 'progressive') {
      return shuffle(unseen.filter((card) => card.level === filter)).map((c) => c.id);
    }

    const sequential = [
      ...shuffle(unseen.filter((c) => c.level === '1')),
      ...shuffle(unseen.filter((c) => c.level === '2')),
      ...shuffle(unseen.filter((c) => c.level === '3'))
    ];
    const giros = shuffle(unseen.filter((c) => c.level === 'giro'));

    const result = [];
    let giroIndex = 0;
    let nextGiroAt = 3;

    for (let i = 0; i < sequential.length; i += 1) {
      result.push(sequential[i].id);
      if (i + 1 === nextGiroAt && giroIndex < giros.length) {
        result.push(giros[giroIndex].id);
        giroIndex += 1;
        nextGiroAt += giroIndex % 2 === 0 ? 4 : 3;
      }
    }

    while (giroIndex < giros.length) {
      result.push(giros[giroIndex].id);
      giroIndex += 1;
    }

    return result;
  }

  function updateProgress() {
    const modeCards = getCardsByMode(state.mode);
    let total = 0;
    let done = 0;

    if (state.filter === 'favorites') {
      const favs = modeCards.filter((card) => state.favorites.includes(card.id));
      total = favs.length;
      const remainingFavs = state.queue.filter((id) => state.favorites.includes(id)).length;
      done = total > 0 ? Math.max(0, Math.min(total, total - remainingFavs)) : 0;
    } else {
      const target =
        state.filter === 'progressive'
          ? modeCards
          : modeCards.filter((card) => card.level === state.filter);
      total = target.length;
      const seenSet = new Set(state.seenByMode[state.mode] || []);
      const seenCount = target.filter((card) => seenSet.has(card.id)).length;
      const currentCard = getCardById(state.currentCardId);
      const currentMatchesFilter =
        currentCard &&
        currentCard.mode === state.mode &&
        (state.filter === 'progressive' || currentCard.level === state.filter);
      const currentlyShowing =
        currentMatchesFilter && !seenSet.has(state.currentCardId) ? 1 : 0;
      done = Math.min(total, seenCount + currentlyShowing);
    }

    const ratio = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
    els.progressFill.style.transform = `scaleX(${ratio})`;
    els.progressLabel.textContent = `${done} / ${total}`;
  }

  function updateUndoBtn() {
    els.btnUndo.disabled = state.history.length === 0;
  }

  function updateFavUI() {
    const isFav = Boolean(
      state.currentCardId && state.favorites.includes(state.currentCardId)
    );
    els.favIcon.setAttribute('fill', isFav ? 'currentColor' : 'none');
    els.favIcon.classList.toggle('is-fav', isFav);
    els.btnFav.setAttribute('aria-pressed', String(isFav));
  }

  function renderCardPreviaPill() {
    const card = getCardById(state.currentCardId);
    const adaptedRule = getAdaptedPreviaRule(card, state.previa);
    if (adaptedRule) {
      const meta = getPreviaVisualMeta(state.previa);
      if (els.previaIcon) els.previaIcon.textContent = meta.emoji;
      els.previaText.textContent = `${meta.label}: ${adaptedRule}`;
      els.previaPill.classList.remove('hidden');
    } else {
      els.previaPill.classList.add('hidden');
    }
  }

  function renderActiveCard() {
    const card = getCardById(state.currentCardId);
    if (!card) return;

    const cfg = modes[state.mode];

    if (cardEnterAnim) {
      cardEnterAnim.cancel();
      cardEnterAnim = null;
    }
    els.card.classList.remove('animate-card-enter', 'is-dragging');
    els.card.style.transition = '';
    els.card.style.transform = '';
    els.card.style.opacity = '';

    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReduced && typeof els.card.animate === 'function') {
      cardEnterAnim = els.card.animate(
        [
          { opacity: 0, transform: 'translateY(14px) scale(0.96)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' }
        ],
        { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }

    const isGiro = card.level === 'giro';
    els.card.classList.toggle('is-giro', isGiro);
    els.badge.classList.toggle('is-giro', isGiro);
    els.badge.textContent = isGiro
      ? `✦ ${card.tag || 'GIRO / DINÁMICA'}`
      : cfg.levelLabels[card.level] || `Nivel ${card.level}`;

    els.customBadge.classList.toggle('hidden', !card.isCustom);
    els.text.textContent = card.text;
    els.idLabel.textContent = `#${card.id}`;

    timer.setup(card.timer || 0);
    renderCardPreviaPill();
    updateFavUI();
  }

  function loadNextCard(rebuild = false) {
    clearPendingSwipe();
    timer.stop();

    if (rebuild) {
      state.queue = buildQueue(state.mode, state.filter);
    }

    if (state.queue.length === 0) {
      state.currentCardId = null;
      els.card.classList.add('hidden');
      els.emptyState.classList.remove('hidden');
      if (els.stage) els.stage.classList.add('is-empty');

      if (state.filter === 'favorites') {
        emptyPrimaryAction = 'progressive';
        els.emptyEmoji.textContent = '❤️';
        els.emptyTitle.textContent = 'Sin favoritas en este modo';
        els.emptyDesc.textContent =
          'Tocá el corazón mientras jugás para guardar tus cartas preferidas.';
        els.emptyPrimaryBtn.textContent = 'Volver a Progresivo';
      } else {
        emptyPrimaryAction = 'reset';
        els.emptyEmoji.textContent = '✨';
        els.emptyTitle.textContent = '¡Completaron este mazo!';
        els.emptyDesc.textContent =
          'Ya pasaron por todas las cartas de este filtro. Compartí el resumen de la noche o reiniciá el mazo.';
        els.emptyPrimaryBtn.textContent = 'Reiniciar modo';
      }

      if (els.emptySummaryBtn) {
        const modeCardIds = new Set(getCardsByMode(state.mode).map((c) => c.id));
        const validPlayedInMode = (state.seenByMode[state.mode] || []).filter((id) =>
          modeCardIds.has(id)
        ).length;
        const hideSummaryBtn = state.filter === 'favorites' || validPlayedInMode === 0;
        els.emptySummaryBtn.classList.toggle('hidden', hideSummaryBtn);
      }

      updateProgress();
      updateUndoBtn();
      return;
    }

    state.currentCardId = state.queue.shift();
    els.card.classList.remove('hidden');
    els.emptyState.classList.add('hidden');
    if (els.stage) els.stage.classList.remove('is-empty');

    players.assignForCurrentCard();
    renderActiveCard();
    updateProgress();
    updateUndoBtn();
  }

  function markCurrentSeen() {
    if (!state.currentCardId || state.filter === 'favorites') return;
    const seen = state.seenByMode[state.mode] || [];
    if (!seen.includes(state.currentCardId)) {
      seen.push(state.currentCardId);
      state.seenByMode[state.mode] = seen;
      saveState();
    }
  }

  function pushHistory(extra = {}) {
    state.history.push({
      cardId: state.currentCardId,
      activePlayers: [...state.activePlayers],
      consumedShieldPlayer: extra.consumedShieldPlayer || null,
      wasPass: Boolean(extra.wasPass),
      wasHeatJump: Boolean(extra.wasHeatJump)
    });
  }

  function handleNext() {
    if (!state.currentCardId || isTransitioning || isDeckBlockedByLoadState()) return;
    triggerHaptic(15);
    pushHistory();
    markCurrentSeen();
    loadNextCard(false);
  }

  function handlePass() {
    if (!state.currentCardId || isTransitioning || isDeckBlockedByLoadState()) return;
    triggerHaptic(15);

    let consumedShieldPlayer = null;
    const isSinAlcohol = state.previa.enabled && state.previa.intensity === 'prenda';
    const trackStats = state.filter !== 'favorites';
    const stats = trackStats ? ensureModeStats(state.mode) : null;
    if (stats) stats.passed += 1;

    if (isSinAlcohol) {
      showToast('Carta salteada libremente, sin presión ✨');
    } else if (players.isShieldModeActive()) {
      const primaryPlayer = state.activePlayers[0];
      const shieldResult = players.consumeShield(primaryPlayer);
      if (shieldResult.used) {
        consumedShieldPlayer = primaryPlayer;
        if (stats) stats.shieldsUsed += 1;
        const leftMsg =
          shieldResult.remaining === 1
            ? 'le queda 1 escudo'
            : 'se quedó sin escudos';
        showToast(`🛡️ ${primaryPlayer} usó un Escudo Paso (${leftMsg})`);
      } else {
        previa.triggerPenalty('pass-no-shields', primaryPlayer);
      }
    } else if (state.previa.enabled) {
      previa.triggerPenalty('pass');
    } else {
      showToast('Carta salteada, sin explicaciones ⏭️');
    }

    pushHistory({ consumedShieldPlayer, wasPass: trackStats });
    markCurrentSeen();
    if (stats) saveState();
    loadNextCard(false);
  }

  /**
   * "Subir la temperatura": salta a una carta aleatoria no vista de Nivel 3 o Giro
   * del modo actual, preservando el historial para que Deshacer funcione sin problemas.
   */
  function isDeckBlockedByLoadState() {
    const isLoading = Boolean(els.loadingState && !els.loadingState.classList.contains('hidden'));
    const hasError = Boolean(els.errorState && !els.errorState.classList.contains('hidden'));
    return isLoading || hasError;
  }

  function handleHeatJump() {
    if (isTransitioning || isDeckBlockedByLoadState()) return;

    const seenSet = new Set(state.seenByMode[state.mode] || []);
    const candidates = getCardsByMode(state.mode).filter(
      (card) =>
        (card.level === '3' || card.level === 'giro') &&
        !seenSet.has(card.id) &&
        card.id !== state.currentCardId
    );

    if (candidates.length === 0) {
      showToast('Ya jugaron todas las Nivel 3 y Giros de este modo 🔥');
      return;
    }

    const picked = candidates[Math.floor(Math.random() * candidates.length)];

    triggerHaptic(15);
    timer.stop();

    const trackHeatStat = state.filter !== 'favorites' && Boolean(state.currentCardId);
    if (trackHeatStat) {
      const stats = ensureModeStats(state.mode);
      stats.heatJumps += 1;
    }

    if (state.currentCardId) {
      pushHistory({ wasHeatJump: trackHeatStat });
      markCurrentSeen();
    }
    if (trackHeatStat) saveState();

    state.queue = state.queue.filter((id) => id !== picked.id);
    state.currentCardId = picked.id;

    els.card.classList.remove('hidden');
    els.emptyState.classList.add('hidden');
    if (els.stage) els.stage.classList.remove('is-empty');

    players.assignForCurrentCard();
    renderActiveCard();
    updateProgress();
    updateUndoBtn();
    showToast('🔥 ¡Subió la temperatura!');
  }

  function handleUndo() {
    if (state.history.length === 0 || isTransitioning || isDeckBlockedByLoadState()) return;
    clearPendingSwipe();
    timer.stop();

    const previous = state.history.pop();
    const currentCard = getCardById(state.currentCardId);
    if (currentCard && cardMatchesCurrentFilter(currentCard)) {
      state.queue.unshift(currentCard.id);
    }

    const stats = ensureModeStats(state.mode);
    let statsChanged = false;
    if (previous.wasPass && stats.passed > 0) {
      stats.passed -= 1;
      statsChanged = true;
    }
    if (previous.wasPass && previous.consumedShieldPlayer && stats.shieldsUsed > 0) {
      stats.shieldsUsed -= 1;
      statsChanged = true;
    }
    if (previous.wasHeatJump && stats.heatJumps > 0) {
      stats.heatJumps -= 1;
      statsChanged = true;
    }

    if (state.filter !== 'favorites') {
      state.seenByMode[state.mode] = (state.seenByMode[state.mode] || []).filter(
        (id) => id !== previous.cardId
      );
      statsChanged = true;
    }

    if (previous.consumedShieldPlayer) {
      players.refundShield(previous.consumedShieldPlayer);
    }

    if (statsChanged) {
      saveState();
    }

    state.currentCardId = previous.cardId;
    // Evitar revivir jugadores eliminados en el modal durante la partida
    state.activePlayers = (previous.activePlayers || []).filter((name) =>
      state.players.includes(name)
    );

    els.card.classList.remove('hidden');
    els.emptyState.classList.add('hidden');
    if (els.stage) els.stage.classList.remove('is-empty');
    players.renderCardBadge();
    renderActiveCard();
    updateProgress();
    updateUndoBtn();
  }

  function handleShuffle() {
    if (state.queue.length <= 1) {
      showToast('Quedan muy pocas cartas para mezclar');
      return;
    }
    state.queue = shuffle(state.queue);
    showToast('Cartas restantes mezcladas 🔀');
  }

  function toggleFavorite() {
    if (!state.currentCardId || isDeckBlockedByLoadState()) return;
    const idx = state.favorites.indexOf(state.currentCardId);
    if (idx === -1) {
      state.favorites.push(state.currentCardId);
      showToast('Guardada en favoritas ❤️');
    } else {
      state.favorites.splice(idx, 1);
      showToast('Quitada de favoritas');
    }
    saveState();
    updateFavUI();
    if (state.filter === 'favorites') {
      updateProgress();
    }
  }

  function switchMode(modeId) {
    if (!Object.hasOwn(modes, modeId)) return;
    clearPendingSwipe();
    timer.stop();
    state.mode = modeId;
    state.filter = 'progressive';
    state.history = [];
    saveState();
    onChromeUpdate();
    loadNextCard(true);
  }

  function resetRuntimeForModeSwitch() {
    clearPendingSwipe();
    timer.stop();
    state.filter = 'progressive';
    state.history = [];
    state.queue = [];
    state.currentCardId = null;
    state.activePlayers = [];
    players.renderCardBadge();
    updateFavUI();
    updateUndoBtn();
  }

  function setFilter(filter) {
    if (state.filter === filter) return;
    clearPendingSwipe();
    timer.stop();
    state.filter = filter;
    state.history = [];
    onChromeUpdate();
    loadNextCard(true);
  }

  function toggleFavoritesFilter() {
    setFilter(state.filter === 'favorites' ? 'progressive' : 'favorites');
  }

  function resetCurrentModeDeck() {
    clearPendingSwipe();
    state.seenByMode[state.mode] = [];
    if (Object.hasOwn(modes, state.mode) && state.statsByMode && typeof state.statsByMode === 'object') {
      state.statsByMode[state.mode] = { passed: 0, shieldsUsed: 0, heatJumps: 0 };
    }
    state.history = [];
    if (state.mode === 'amigos' && state.players.length > 0) {
      players.resetAllShields({ silent: true });
    }
    saveState();
    onChromeUpdate();
    loadNextCard(true);
    showToast(
      state.mode === 'amigos' && state.players.length > 0
        ? 'Mazo y Escudos Paso reiniciados 🔄'
        : 'Mazo reiniciado 🔄'
    );
  }

  function openAddModal() {
    els.customMode.value = state.mode;
    els.customLevel.value = state.filter === 'giro' ? 'giro' : '1';
    openModal('modal-add');
  }

  function handleAddCustomCard(event) {
    event.preventDefault();

    if (state.customCards.length >= MAX_CUSTOM_CARDS) {
      showToast(`Alcanzaste el límite de ${MAX_CUSTOM_CARDS} cartas propias`);
      return;
    }

    const mode = els.customMode.value;
    const level = els.customLevel.value;
    if (!Object.hasOwn(modes, mode) || !VALID_LEVELS.has(level)) {
      showToast('Modo o nivel inválido');
      return;
    }

    const text = sanitizeInput(els.customText.value, MAX_CARD_TEXT_LEN);
    if (!text) return;

    const rawTag = sanitizeInput(els.customTag.value, MAX_CARD_TAG_LEN);
    const tag = rawTag ? rawTag.toUpperCase() : null;

    const parsedTimer = parseInt(els.customTimer.value, 10);
    const timerVal =
      Number.isInteger(parsedTimer) && parsedTimer > 0 && parsedTimer <= MAX_TIMER_SECONDS
        ? parsedTimer
        : null;

    const previaRule = sanitizeInput(els.customPrevia.value, MAX_PREVIA_RULE_LEN) || null;

    const existingIds = new Set(getAllCards().map((c) => c.id));
    let customId = `U-${Date.now().toString(36).slice(-5).toUpperCase()}`;
    let suffix = 1;
    while (existingIds.has(customId)) {
      suffix += 1;
      customId = `U-${Date.now().toString(36).slice(-4).toUpperCase()}-${suffix}`;
    }

    const newCard = {
      id: customId,
      mode,
      level,
      tag,
      text,
      timer: timerVal,
      requiresTwoPlayers: false,
      previaRule,
      isCustom: true
    };

    state.customCards.push(newCard);
    const saved = saveState();

    event.target.reset();
    closeModal('modal-add');

    if (
      state.mode === mode &&
      !isDeckBlockedByLoadState() &&
      (state.filter === 'progressive' || state.filter === level)
    ) {
      state.queue.unshift(newCard.id);
      if (!state.currentCardId) {
        loadNextCard(false);
      }
    }

    onChromeUpdate();
    updateProgress();
    if (saved) {
      showToast(`¡Carta guardada en tu dispositivo! (${getAllCards().length} totales) ✨`);
    } else {
      showToast('Carta agregada solo en esta sesión (almacenamiento local lleno)');
    }
  }

  /**
   * Encola cartas recién importadas si coinciden con el modo y filtro visibles.
   */
  function enqueueImportedCards(importedCards) {
    let addedToActiveQueue = 0;
    const isBlocked = isDeckBlockedByLoadState();
    if (!isBlocked) {
      for (let i = importedCards.length - 1; i >= 0; i -= 1) {
        const card = importedCards[i];
        if (
          card.mode === state.mode &&
          (state.filter === 'progressive' || state.filter === card.level)
        ) {
          state.queue.unshift(card.id);
          addedToActiveQueue += 1;
        }
      }
      if (addedToActiveQueue > 0 && !state.currentCardId) {
        loadNextCard(false);
      }
    }
    onChromeUpdate();
    updateProgress();
  }

  /**
   * Gestos swipe con detección direccional estricta:
   * - Si |dy| > |dx| dentro de los primeros 10px, cancela el drag al instante para
   *   dejar libre el scroll vertical nativo del navegador.
   * - Solo inicia el arrastre horizontal cuando |dx| > |dy| y |dx| > 10px.
   */
  function initSwipeGestures() {
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dragRafId = null;
    let gestureState = 'idle'; // 'idle' | 'pending' | 'horizontal' | 'vertical'

    const cancelDragFrame = () => {
      if (dragRafId !== null) {
        window.cancelAnimationFrame(dragRafId);
        dragRafId = null;
      }
    };

    const resetSwipeVisuals = () => {
      cancelDragFrame();
      els.swipePass.style.opacity = '0';
      els.swipeNext.style.opacity = '0';
      els.card.classList.remove('is-dragging');
      els.card.style.transition = 'transform 0.22s ease, opacity 0.22s ease';
      els.card.style.transform = 'translateX(0) rotate(0deg)';
      els.card.style.opacity = '1';
    };

    const cancelGesture = () => {
      cancelDragFrame();
      pointerId = null;
      dx = 0;
      gestureState = 'idle';
      els.card.classList.remove('is-dragging');
      els.swipePass.style.opacity = '0';
      els.swipeNext.style.opacity = '0';
    };

    els.card.addEventListener(
      'pointerdown',
      (event) => {
        if (isTransitioning || !state.currentCardId) return;
        if (event.button !== 0 && event.pointerType === 'mouse') return;
        if (event.target.closest('button, input, select, textarea, a')) return;

        pointerId = event.pointerId;
        startX = event.clientX;
        startY = event.clientY;
        dx = 0;
        gestureState = 'pending';
      },
      { passive: true }
    );

    els.card.addEventListener(
      'pointermove',
      (event) => {
        if (pointerId === null || event.pointerId !== pointerId) return;
        if (gestureState === 'vertical' || gestureState === 'idle') return;

        const mx = event.clientX - startX;
        const my = event.clientY - startY;
        const absX = Math.abs(mx);
        const absY = Math.abs(my);

        if (gestureState === 'pending') {
          // Prioridad al scroll vertical nativo si el gesto apunta arriba/abajo en los primeros 10px
          if (absY > absX && absY >= 4) {
            gestureState = 'vertical';
            pointerId = null;
            return;
          }
          if (absX <= 10 || absX <= absY) return;

          gestureState = 'horizontal';
          if (cardEnterAnim) {
            cardEnterAnim.cancel();
            cardEnterAnim = null;
          }
          els.card.classList.add('is-dragging');
          els.card.style.transition = 'none';
          if (typeof els.card.setPointerCapture === 'function') {
            try {
              els.card.setPointerCapture(pointerId);
            } catch {
              // Ignorar si el puntero ya no está activo
            }
          }
        }

        dx = mx;
        if (dragRafId === null) {
          dragRafId = window.requestAnimationFrame(() => {
            dragRafId = null;
            if (gestureState !== 'horizontal') return;
            els.card.style.transform = `translateX(${dx}px) rotate(${dx * 0.038}deg)`;
            els.swipePass.style.opacity = dx < -40 ? String(Math.min(1, Math.abs(dx) / 110)) : '0';
            els.swipeNext.style.opacity = dx > 40 ? String(Math.min(1, dx / 110)) : '0';
          });
        }
      },
      { passive: true }
    );

    // Solo bloquea el scroll táctil una vez confirmado el arrastre horizontal (> 10px y |dx| > |dy|)
    els.card.addEventListener(
      'touchmove',
      (event) => {
        if (gestureState === 'horizontal' && event.cancelable) {
          event.preventDefault();
        }
      },
      { passive: false }
    );

    const finishSwipe = (event) => {
      if (pointerId === null || event.pointerId !== pointerId) return;
      const wasHorizontal = gestureState === 'horizontal';
      const finalDx = dx;
      cancelGesture();

      if (!wasHorizontal) return;

      els.card.style.transition = 'transform 0.22s ease, opacity 0.22s ease';

      if (finalDx < -90) {
        isTransitioning = true;
        els.card.style.transform = 'translateX(-120%) rotate(-10deg)';
        els.card.style.opacity = '0';
        swipeTimeoutId = window.setTimeout(() => {
          swipeTimeoutId = null;
          isTransitioning = false;
          handlePass();
        }, 150);
      } else if (finalDx > 90) {
        isTransitioning = true;
        els.card.style.transform = 'translateX(120%) rotate(10deg)';
        els.card.style.opacity = '0';
        swipeTimeoutId = window.setTimeout(() => {
          swipeTimeoutId = null;
          isTransitioning = false;
          handleNext();
        }, 150);
      } else {
        resetSwipeVisuals();
      }
    };

    els.card.addEventListener('pointerup', finishSwipe, { passive: true });
    els.card.addEventListener(
      'pointercancel',
      (event) => {
        if (pointerId === null || event.pointerId !== pointerId) return;
        const wasHorizontal = gestureState === 'horizontal';
        cancelGesture();
        if (wasHorizontal) resetSwipeVisuals();
      },
      { passive: true }
    );
  }

  function bindEvents() {
    els.btnUndo.addEventListener('click', handleUndo);
    els.btnPass.addEventListener('click', handlePass);
    els.btnFav.addEventListener('click', toggleFavorite);
    els.btnHeat.addEventListener('click', handleHeatJump);
    els.btnNext.addEventListener('click', handleNext);
    els.customForm.addEventListener('submit', handleAddCustomCard);
    els.emptyAddBtn.addEventListener('click', openAddModal);

    els.emptyPrimaryBtn.addEventListener('click', () => {
      if (emptyPrimaryAction === 'progressive') {
        setFilter('progressive');
      } else {
        resetCurrentModeDeck();
      }
    });

    initSwipeGestures();
  }

  return {
    bindEvents,
    switchMode,
    resetRuntimeForModeSwitch,
    setFilter,
    toggleFavoritesFilter,
    loadNextCard,
    renderCardPreviaPill,
    updateProgress,
    updateUndoBtn,
    handleNext,
    handlePass,
    handleHeatJump,
    handleUndo,
    handleShuffle,
    toggleFavorite,
    openAddModal,
    enqueueImportedCards,
    resetCurrentModeDeck
  };
}
