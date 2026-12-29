/**
 * @file players.js
 * Gestor de jugadores persistente: alta/baja, bolsa aleatoria sin repetición inmediata,
 * turno secuencial, emparejamiento automático para duelos VS y sistema de Escudos Paso (Amigos + Previa).
 */

export const INITIAL_SHIELDS = 2;

const MAX_PLAYER_NAME_LEN = 30;
const MAX_PLAYERS = 50;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

function sanitizePlayerName(raw) {
  if (typeof raw !== 'string') return '';
  const clean = raw.replace(CONTROL_CHARS_RE, '').trim().slice(0, MAX_PLAYER_NAME_LEN);
  if (!clean || FORBIDDEN_KEYS.has(clean)) return '';
  return clean;
}

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createPlayersController({
  state,
  saveState,
  getCurrentCard,
  onPlayersUpdated,
  openModal,
  showToast
}) {
  const els = {
    openBtn: document.getElementById('btn-players'),
    hintBtn: document.getElementById('card-add-players-hint'),
    rerollBtn: document.getElementById('btn-reroll-player'),
    form: document.getElementById('player-add-form'),
    input: document.getElementById('player-name-input'),
    turnModeBtns: document.querySelectorAll('[data-turn-mode]'),
    list: document.getElementById('players-list'),
    clearBtn: document.getElementById('btn-players-clear'),
    resetShieldsBtn: document.getElementById('btn-players-reset-shields'),
    cardRow: document.getElementById('card-player-row'),
    cardLabel: document.getElementById('card-player-label'),
    cardShields: document.getElementById('card-player-shields')
  };

  let lastPickedPlayer = null;

  function ensureShields(name) {
    if (!name || FORBIDDEN_KEYS.has(name)) return INITIAL_SHIELDS;
    if (!Object.hasOwn(state.shieldsByPlayer, name)) {
      state.shieldsByPlayer[name] = INITIAL_SHIELDS;
    }
    return state.shieldsByPlayer[name];
  }

  function getShields(name) {
    if (!name || FORBIDDEN_KEYS.has(name)) return INITIAL_SHIELDS;
    const val = ensureShields(name);
    return Number.isInteger(val) && val >= 0 && val <= INITIAL_SHIELDS ? val : INITIAL_SHIELDS;
  }

  function isShieldModeActive() {
    return (
      state.mode === 'amigos' &&
      Boolean(state.previa.enabled) &&
      state.previa.intensity !== 'prenda' &&
      state.players.length > 0 &&
      state.activePlayers.length > 0
    );
  }

  function consumeShield(name) {
    const current = getShields(name);
    if (current <= 0) {
      return { used: false, remaining: 0 };
    }
    const next = current - 1;
    state.shieldsByPlayer[name] = next;
    saveState();
    renderCardBadge();
    renderModal();
    return { used: true, remaining: next };
  }

  function refundShield(name) {
    if (!name || !state.players.includes(name) || FORBIDDEN_KEYS.has(name)) return;
    const current = getShields(name);
    state.shieldsByPlayer[name] = Math.min(INITIAL_SHIELDS, current + 1);
    saveState();
    renderCardBadge();
    renderModal();
  }

  function resetAllShields({ silent = false } = {}) {
    if (state.players.length === 0) {
      if (!silent) showToast('Sumá jugadores para gestionar Escudos Paso');
      return;
    }

    const fresh = Object.create(null);
    state.players.forEach((name) => {
      if (!FORBIDDEN_KEYS.has(name)) {
        fresh[name] = INITIAL_SHIELDS;
      }
    });
    state.shieldsByPlayer = fresh;
    saveState();
    renderCardBadge();
    renderModal();

    if (!silent) {
      showToast(`🛡️ Escudos Paso reiniciados (${INITIAL_SHIELDS} por jugador)`);
    }
  }

  /**
   * Extrae el próximo jugador evitando repetición inmediata incluso al recargar la bolsa.
   */
  function pickNextOne(excludeName = null) {
    if (state.players.length === 0) return null;

    if (state.turnMode === 'sequential') {
      const picked = state.players[state.seqIndex % state.players.length];
      state.seqIndex = (state.seqIndex + 1) % state.players.length;
      lastPickedPlayer = picked;
      return picked;
    }

    if (state.playerBag.length === 0) {
      const freshBag = shuffleArray(state.players);
      if (freshBag.length > 1 && freshBag[0] === lastPickedPlayer) {
        const swapIdx = 1 + Math.floor(Math.random() * (freshBag.length - 1));
        [freshBag[0], freshBag[swapIdx]] = [freshBag[swapIdx], freshBag[0]];
      }
      state.playerBag = freshBag;
    }

    let pickedIndex = 0;
    if (excludeName && state.playerBag.length > 1 && state.playerBag[0] === excludeName) {
      pickedIndex = 1;
    }

    const [picked] = state.playerBag.splice(pickedIndex, 1);
    lastPickedPlayer = picked;
    return picked;
  }

  function renderCardBadge() {
    if (state.activePlayers.length === 0) {
      els.cardRow.classList.add('hidden');
      els.cardShields.classList.add('hidden');
      els.hintBtn.classList.toggle('hidden', state.mode !== 'amigos');
      return;
    }

    els.hintBtn.classList.add('hidden');
    els.cardRow.classList.remove('hidden');

    if (state.activePlayers.length === 2) {
      els.cardLabel.textContent = `⚡ ${state.activePlayers[0]} vs ${state.activePlayers[1]}`;
    } else {
      els.cardLabel.textContent = `🎯 Turno de ${state.activePlayers[0]}`;
    }

    if (isShieldModeActive()) {
      const primaryShields = getShields(state.activePlayers[0]);
      if (state.activePlayers.length === 2) {
        const secondaryShields = getShields(state.activePlayers[1]);
        els.cardShields.textContent = `🛡️ ${primaryShields} · ${secondaryShields}`;
      } else {
        els.cardShields.textContent = `🛡️ ${primaryShields}`;
      }
      els.cardShields.classList.toggle('is-empty', primaryShields === 0);
      els.cardShields.classList.remove('hidden');
    } else {
      els.cardShields.classList.add('hidden');
    }
  }

  function renderModal() {
    els.turnModeBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.turnMode === state.turnMode);
    });

    els.resetShieldsBtn.classList.toggle('hidden', state.players.length === 0);
    els.list.replaceChildren();

    if (state.players.length === 0) {
      const emptyMsg = document.createElement('p');
      emptyMsg.className = 'players-empty';
      emptyMsg.textContent =
        'Todavía no sumaste jugadores. Agregá los nombres arriba para sortear turnos.';
      els.list.appendChild(emptyMsg);
      return;
    }

    const showShieldsInList =
      state.mode === 'amigos' &&
      Boolean(state.previa.enabled) &&
      state.previa.intensity !== 'prenda';

    state.players.forEach((playerName, idx) => {
      const row = document.createElement('div');
      row.className = 'player-item';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'player-item__name';
      nameSpan.textContent = showShieldsInList
        ? `${idx + 1}. ${playerName}  ·  🛡️ ${getShields(playerName)}`
        : `${idx + 1}. ${playerName}`;

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'player-item__remove';
      removeBtn.setAttribute('aria-label', `Eliminar a ${playerName}`);
      removeBtn.textContent = '✕';
      removeBtn.addEventListener('click', () => remove(idx));

      row.append(nameSpan, removeBtn);
      els.list.appendChild(row);
    });
  }

  function assignForCurrentCard() {
    const card = getCurrentCard();
    if (!card || state.players.length === 0) {
      state.activePlayers = [];
      renderCardBadge();
      return;
    }

    if (card.requiresTwoPlayers && state.players.length >= 2) {
      const p1 = pickNextOne();
      const others = state.players.filter((name) => name !== p1);
      const p2 = others[Math.floor(Math.random() * others.length)];
      state.activePlayers = [p1, p2];
    } else {
      state.activePlayers = [pickNextOne()];
    }

    renderCardBadge();
  }

  function rerollCurrent() {
    if (state.players.length === 0) return;

    const card = getCurrentCard();
    if (!card) return;

    if (state.players.length === 1) {
      state.activePlayers = [state.players[0]];
      renderCardBadge();
      showToast('Sumá más jugadores para sortear otro turno');
      return;
    }

    const previousPrimary = state.activePlayers[0] || null;
    if (card.requiresTwoPlayers && state.players.length >= 2) {
      const p1 = pickNextOne(previousPrimary);
      const others = state.players.filter((name) => name !== p1);
      const p2 = others[Math.floor(Math.random() * others.length)];
      state.activePlayers = [p1, p2];
    } else {
      state.activePlayers = [pickNextOne(previousPrimary)];
    }

    renderCardBadge();
    showToast('Turno re-sorteado 🎲');
  }

  function addFromInput(event) {
    event.preventDefault();
    const name = sanitizePlayerName(els.input.value);
    if (!name) return;

    if (state.players.length >= MAX_PLAYERS) {
      showToast(`Máximo ${MAX_PLAYERS} jugadores en la mesa`);
      return;
    }

    const exists = state.players.some(
      (player) => player.toLowerCase() === name.toLowerCase()
    );
    if (exists) {
      showToast('Ese nombre ya está en la mesa');
      return;
    }

    state.players.push(name);
    state.playerBag.push(name);
    state.shieldsByPlayer[name] = INITIAL_SHIELDS;
    els.input.value = '';
    saveState();
    renderModal();
    assignForCurrentCard();
    onPlayersUpdated();
  }

  function remove(index) {
    const [removed] = state.players.splice(index, 1);
    state.playerBag = state.playerBag.filter((name) => name !== removed);
    if (removed && Object.hasOwn(state.shieldsByPlayer, removed)) {
      delete state.shieldsByPlayer[removed];
    }
    if (lastPickedPlayer === removed) lastPickedPlayer = null;
    if (state.seqIndex >= state.players.length) state.seqIndex = 0;

    saveState();
    renderModal();
    assignForCurrentCard();
    onPlayersUpdated();
  }

  function clearAll() {
    state.players = [];
    state.playerBag = [];
    state.shieldsByPlayer = Object.create(null);
    state.seqIndex = 0;
    state.activePlayers = [];
    lastPickedPlayer = null;

    saveState();
    renderModal();
    renderCardBadge();
    onPlayersUpdated();
  }

  function setTurnMode(mode) {
    if (mode !== 'bag' && mode !== 'sequential') return;
    state.turnMode = mode;
    saveState();
    renderModal();
  }

  function getActiveNameLabel(reason = 'pass') {
    if (state.activePlayers.length === 2) {
      return `${state.activePlayers[0]} o ${state.activePlayers[1]}`;
    }
    if (state.activePlayers.length === 1) {
      return state.activePlayers[0];
    }
    return reason === 'timer' ? 'Quien tenía el turno' : 'Quien pasó';
  }

  function handleOpenModal() {
    renderModal();
    openModal('modal-players');
    window.setTimeout(() => els.input.focus(), 120);
  }

  function resetRuntime() {
    lastPickedPlayer = null;
  }

  function bindEvents() {
    els.openBtn.addEventListener('click', handleOpenModal);
    els.hintBtn.addEventListener('click', handleOpenModal);
    els.rerollBtn.addEventListener('click', rerollCurrent);
    els.form.addEventListener('submit', addFromInput);
    els.clearBtn.addEventListener('click', clearAll);
    els.resetShieldsBtn.addEventListener('click', () => resetAllShields());

    els.turnModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => setTurnMode(btn.dataset.turnMode));
    });
  }

  return {
    bindEvents,
    openModal: handleOpenModal,
    assignForCurrentCard,
    rerollCurrent,
    renderCardBadge,
    renderModal,
    getActiveNameLabel,
    isShieldModeActive,
    getShields,
    consumeShield,
    refundShield,
    resetAllShields,
    resetRuntime
  };
}
