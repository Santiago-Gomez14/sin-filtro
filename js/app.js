/**
 * @file app.js
 * Entry point de Sin Filtro PWA (v4.0 · 300 cartas):
 * - Carga resiliente y validada de ./data/cartas.json
 * - Estado global, protección anti-Prototype Pollution y persistencia segura en localStorage
 * - Screen Wake Lock API, vibración háptica opcional e importador seguro de mazos .json
 * - Borrado total de datos locales del usuario con confirmación
 * - Registro del Service Worker, prompt de instalación y aviso de nueva versión
 */

import { createTimerController } from './timer.js';
import { createPreviaController } from './previa.js';
import { createPlayersController, INITIAL_SHIELDS } from './players.js';
import { createDeckController } from './deck.js';
import {
  ALL_DECKS,
  EXTRA_PACKS,
  VALID_DECK_IDS,
  DECK_ALIASES,
  isPackId,
  getPackFileUrl,
  getDeckSlug,
  getTotalCatalogCount
} from './packs.js';

const STORAGE_KEY = 'sin_filtro_v3_state';
const MODE_PICKED_SESSION_KEY = 'sin_filtro_mode_picked';
const CARDS_URL = './data/cartas.json';
const PUBLIC_APP_URL = 'https://jugar-sin-filtro.vercel.app';
const DEFAULT_PRENDA = 'hace una prenda elegida por la mesa';
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const STRICT_INT_STR_RE = /^\d+$/;

const LIMITS = {
  PLAYER_NAME: 30,
  MAX_PLAYERS: 50,
  CARD_TEXT: 280,
  CARD_TAG: 40,
  PREVIA_RULE: 120,
  CUSTOM_PRENDA: 80,
  MAX_CUSTOM_CARDS: 200,
  MAX_IMPORT_BYTES: 500 * 1024,
  MAX_IMPORT_CARDS: 200,
  MAX_STORAGE_BYTES: 512000,
  MAX_TIMER_SECONDS: 120
};

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

export const MODES = ALL_DECKS;

const VALID_MODES = VALID_DECK_IDS;
const MODE_ALIASES = DECK_ALIASES;
const VALID_LEVELS = new Set(['1', '2', '3', 'giro']);
const VALID_INTENSITIES = new Set(['suave', 'picante', 'prenda']);

function createEmptySeenMap() {
  const map = Object.create(null);
  VALID_MODES.forEach((modeKey) => {
    map[modeKey] = [];
  });
  return map;
}

function createEmptyStatsMap() {
  const map = Object.create(null);
  VALID_MODES.forEach((modeKey) => {
    map[modeKey] = { passed: 0, shieldsUsed: 0, heatJumps: 0 };
  });
  return map;
}

/** Estado global de la aplicación */
const state = {
  baseCards: [],
  packCardsById: Object.create(null),
  loadedPacks: new Set(),
  mode: 'amigos',
  filter: 'progressive',
  seenByMode: createEmptySeenMap(),
  statsByMode: createEmptyStatsMap(),
  favorites: [],
  customCards: [],
  players: [],
  shieldsByPlayer: Object.create(null),
  turnMode: 'bag',
  previa: {
    enabled: false,
    intensity: 'suave',
    customPrenda: DEFAULT_PRENDA
  },
  settings: {
    wakeLock: true,
    haptics: true
  },
  // Estado en memoria de la partida actual
  queue: [],
  currentCardId: null,
  history: [],
  playerBag: [],
  seqIndex: 0,
  activePlayers: []
};

/**
 * Parsea JSON de forma segura filtrando claves peligrosas para evitar Prototype Pollution.
 */
function safeJsonParse(raw, maxLength = LIMITS.MAX_STORAGE_BYTES) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > maxLength) {
    return null;
  }
  return JSON.parse(raw, (key, value) => {
    if (FORBIDDEN_KEYS.has(key)) return undefined;
    return value;
  });
}

/**
 * Sanea cadenas de entrada eliminando caracteres de control y aplicando límite estricto.
 */
function sanitizeText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL_CHARS_RE, '').trim().slice(0, maxLength);
}

/**
 * Sanitiza un array de strings con límites estrictos por elemento y cantidad máxima.
 */
function sanitizeStringArray(value, { maxItemLength = 40, maxItems = 500, uniqueCI = false } = {}) {
  if (!Array.isArray(value)) return [];
  const result = [];
  const seen = new Set();

  for (const item of value) {
    if (result.length >= maxItems) break;
    const clean = sanitizeText(item, maxItemLength);
    if (!clean || FORBIDDEN_KEYS.has(clean)) continue;

    if (uniqueCI) {
      const lower = clean.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
    }

    result.push(clean);
  }
  return result;
}

/**
 * Valida y reconstruye una carta desde cero con allowlist estricta de campos y tipos.
 */
function sanitizeCard(rawCard, { isCustom = false, strictTimer = false, fallbackId = null } = {}) {
  if (!rawCard || typeof rawCard !== 'object' || Array.isArray(rawCard)) {
    return null;
  }

  const rawId = Object.hasOwn(rawCard, 'id') ? sanitizeText(rawCard.id, 32) : '';
  const validRawId = SAFE_ID_RE.test(rawId) && !FORBIDDEN_KEYS.has(rawId) ? rawId : '';
  const id = validRawId || fallbackId || '';
  const rawMode =
    Object.hasOwn(rawCard, 'mode') && typeof rawCard.mode === 'string'
      ? rawCard.mode.trim().toLowerCase()
      : '';
  const mode = Object.hasOwn(MODE_ALIASES, rawMode) ? MODE_ALIASES[rawMode] : '';
  const rawLevel = Object.hasOwn(rawCard, 'level') ? rawCard.level : null;
  const level =
    typeof rawLevel === 'string' || typeof rawLevel === 'number'
      ? String(rawLevel).trim().toLowerCase()
      : '';
  const text = Object.hasOwn(rawCard, 'text') ? sanitizeText(rawCard.text, LIMITS.CARD_TEXT) : '';

  if (!id || !text || !VALID_MODES.includes(mode) || !VALID_LEVELS.has(level)) {
    return null;
  }

  const rawTag = Object.hasOwn(rawCard, 'tag') ? rawCard.tag : null;
  if (rawTag !== null && rawTag !== undefined && typeof rawTag !== 'string') {
    return null;
  }
  const tag = rawTag ? sanitizeText(rawTag, LIMITS.CARD_TAG).toUpperCase() || null : null;

  const rawPrevia = Object.hasOwn(rawCard, 'previaRule') ? rawCard.previaRule : null;
  if (rawPrevia !== null && rawPrevia !== undefined && typeof rawPrevia !== 'string') {
    return null;
  }
  const previaRule = rawPrevia ? sanitizeText(rawPrevia, LIMITS.PREVIA_RULE) || null : null;

  let timer = null;
  if (Object.hasOwn(rawCard, 'timer') && rawCard.timer !== null && rawCard.timer !== undefined && rawCard.timer !== '') {
    const rawTimer = rawCard.timer;
    const isValidNumeric =
      typeof rawTimer === 'number' ||
      (typeof rawTimer === 'string' && STRICT_INT_STR_RE.test(rawTimer.trim()));
    const numTimer = isValidNumeric ? Number(rawTimer) : NaN;
    if (!Number.isInteger(numTimer) || numTimer < 0 || numTimer > LIMITS.MAX_TIMER_SECONDS) {
      if (strictTimer) return null;
      timer = null;
    } else {
      timer = numTimer === 0 ? null : numTimer;
    }
  }

  const cleanCard = {
    id,
    mode,
    level,
    tag,
    text,
    timer,
    requiresTwoPlayers: Boolean(Object.hasOwn(rawCard, 'requiresTwoPlayers') && rawCard.requiresTwoPlayers),
    previaRule
  };

  if (isCustom) {
    cleanCard.isCustom = true;
  }

  return cleanCard;
}

function sanitizeCardList(list, { isCustom = false, maxItems = 500 } = {}) {
  if (!Array.isArray(list)) return [];
  const result = [];
  const seenIds = new Set();

  for (const item of list) {
    if (result.length >= maxItems) break;
    const clean = sanitizeCard(item, { isCustom });
    if (!clean || seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    result.push(clean);
  }
  return result;
}

function sanitizeShieldsMap(rawMap, validPlayers) {
  const map = Object.create(null);
  validPlayers.forEach((playerName) => {
    if (FORBIDDEN_KEYS.has(playerName)) return;
    let shields = INITIAL_SHIELDS;
    if (rawMap && typeof rawMap === 'object' && Object.hasOwn(rawMap, playerName)) {
      const candidate = Number(rawMap[playerName]);
      if (Number.isInteger(candidate) && candidate >= 0 && candidate <= INITIAL_SHIELDS) {
        shields = candidate;
      }
    }
    map[playerName] = shields;
  });
  return map;
}

function sanitizeStatCounter(value) {
  if (typeof value !== 'number') return 0;
  return Number.isInteger(value) && value >= 0 && value <= 10000 ? value : 0;
}

function resetUserStateToDefaults() {
  state.mode = 'amigos';
  state.filter = 'progressive';
  state.seenByMode = createEmptySeenMap();
  state.statsByMode = createEmptyStatsMap();
  state.favorites = [];
  state.customCards = [];
  state.players = [];
  state.shieldsByPlayer = Object.create(null);
  state.turnMode = 'bag';
  state.previa = {
    enabled: false,
    intensity: 'suave',
    customPrenda: DEFAULT_PRENDA
  };
  state.settings = {
    wakeLock: true,
    haptics: true
  };
  state.queue = [];
  state.currentCardId = null;
  state.history = [];
  state.playerBag = [];
  state.seqIndex = 0;
  state.activePlayers = [];
}

/** Persistencia resiliente en localStorage con validación de esquema y control de cuota */
const Storage = {
  load() {
    resetUserStateToDefaults();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;

      const parsed = safeJsonParse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Estructura de estado inválida');
      }

      if (Object.hasOwn(parsed, 'seenByMode') && parsed.seenByMode && typeof parsed.seenByMode === 'object') {
        VALID_MODES.forEach((modeKey) => {
          if (Object.hasOwn(parsed.seenByMode, modeKey)) {
            state.seenByMode[modeKey] = sanitizeStringArray(parsed.seenByMode[modeKey], {
              maxItemLength: 32,
              maxItems: 600,
              uniqueCI: true
            });
          }
        });
      }

      if (Object.hasOwn(parsed, 'statsByMode') && parsed.statsByMode && typeof parsed.statsByMode === 'object') {
        VALID_MODES.forEach((modeKey) => {
          if (Object.hasOwn(parsed.statsByMode, modeKey)) {
            const rawStats = parsed.statsByMode[modeKey];
            if (rawStats && typeof rawStats === 'object') {
              state.statsByMode[modeKey] = {
                passed: Object.hasOwn(rawStats, 'passed') ? sanitizeStatCounter(rawStats.passed) : 0,
                shieldsUsed: Object.hasOwn(rawStats, 'shieldsUsed')
                  ? sanitizeStatCounter(rawStats.shieldsUsed)
                  : 0,
                heatJumps: Object.hasOwn(rawStats, 'heatJumps')
                  ? sanitizeStatCounter(rawStats.heatJumps)
                  : 0
              };
            }
          }
        });
      }

      if (Object.hasOwn(parsed, 'favorites')) {
        state.favorites = sanitizeStringArray(parsed.favorites, {
          maxItemLength: 32,
          maxItems: 600,
          uniqueCI: true
        });
      }

      if (Object.hasOwn(parsed, 'customCards')) {
        state.customCards = sanitizeCardList(parsed.customCards, {
          isCustom: true,
          maxItems: LIMITS.MAX_CUSTOM_CARDS
        });
      }

      if (Object.hasOwn(parsed, 'players')) {
        state.players = sanitizeStringArray(parsed.players, {
          maxItemLength: LIMITS.PLAYER_NAME,
          maxItems: LIMITS.MAX_PLAYERS,
          uniqueCI: true
        });
      }

      const rawShields = Object.hasOwn(parsed, 'shieldsByPlayer') ? parsed.shieldsByPlayer : null;
      state.shieldsByPlayer = sanitizeShieldsMap(rawShields, state.players);

      if (Object.hasOwn(parsed, 'turnMode') && (parsed.turnMode === 'bag' || parsed.turnMode === 'sequential')) {
        state.turnMode = parsed.turnMode;
      }

      if (Object.hasOwn(parsed, 'previa') && parsed.previa && typeof parsed.previa === 'object') {
        state.previa.enabled = Boolean(Object.hasOwn(parsed.previa, 'enabled') && parsed.previa.enabled);
        if (Object.hasOwn(parsed.previa, 'intensity') && VALID_INTENSITIES.has(parsed.previa.intensity)) {
          state.previa.intensity = parsed.previa.intensity;
        }
        if (Object.hasOwn(parsed.previa, 'customPrenda')) {
          const cleanPrenda = sanitizeText(parsed.previa.customPrenda, LIMITS.CUSTOM_PRENDA);
          if (cleanPrenda) state.previa.customPrenda = cleanPrenda;
        }
      }

      if (Object.hasOwn(parsed, 'settings') && parsed.settings && typeof parsed.settings === 'object') {
        if (Object.hasOwn(parsed.settings, 'wakeLock') && typeof parsed.settings.wakeLock === 'boolean') {
          state.settings.wakeLock = parsed.settings.wakeLock;
        }
        if (Object.hasOwn(parsed.settings, 'haptics') && typeof parsed.settings.haptics === 'boolean') {
          state.settings.haptics = parsed.settings.haptics;
        }
      }

      if (Object.hasOwn(parsed, 'lastMode') && typeof parsed.lastMode === 'string' && Object.hasOwn(MODES, parsed.lastMode)) {
        state.mode = parsed.lastMode;
      }
    } catch (err) {
      console.warn('localStorage corrupto o inaccesible; se restaura estado por defecto:', err);
      resetUserStateToDefaults();
      this.clearAll();
    }
  },

  save() {
    try {
      const plainShields = {};
      state.players.forEach((name) => {
        if (!FORBIDDEN_KEYS.has(name) && Object.hasOwn(state.shieldsByPlayer, name)) {
          plainShields[name] = state.shieldsByPlayer[name];
        }
      });

      const plainSeen = {};
      VALID_MODES.forEach((modeKey) => {
        plainSeen[modeKey] = Array.isArray(state.seenByMode[modeKey])
          ? state.seenByMode[modeKey]
          : [];
      });

      const plainStats = {};
      VALID_MODES.forEach((modeKey) => {
        const entry = state.statsByMode && state.statsByMode[modeKey];
        plainStats[modeKey] = {
          passed: entry ? sanitizeStatCounter(entry.passed) : 0,
          shieldsUsed: entry ? sanitizeStatCounter(entry.shieldsUsed) : 0,
          heatJumps: entry ? sanitizeStatCounter(entry.heatJumps) : 0
        };
      });

      const payload = JSON.stringify({
        seenByMode: plainSeen,
        statsByMode: plainStats,
        favorites: state.favorites,
        customCards: state.customCards,
        players: state.players,
        shieldsByPlayer: plainShields,
        turnMode: state.turnMode,
        previa: state.previa,
        settings: state.settings,
        lastMode: state.mode
      });
      window.localStorage.setItem(STORAGE_KEY, payload);
      return true;
    } catch (err) {
      const isQuotaError =
        err &&
        (err.name === 'QuotaExceededError' ||
          err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
          err.code === 22 ||
          err.code === 1014);

      if (isQuotaError) {
        showToast('Almacenamiento lleno: no se pudieron guardar los últimos cambios');
      } else {
        console.warn('No se pudo guardar en localStorage:', err);
      }
      return false;
    }
  },

  clearAll() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      return true;
    } catch (err) {
      console.warn('No se pudo limpiar localStorage:', err);
      return false;
    }
  }
};

/* ---------- Vibración Háptica (degradación silenciosa) ---------- */
function triggerVibration(pattern) {
  if (!state.settings.haptics) return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Degradación silenciosa en navegadores sin soporte (ej. iOS Safari)
  }
}

/* ---------- Screen Wake Lock API (con reactivación en visibilitychange) ---------- */
const WakeLockManager = (() => {
  const isSupported =
    'wakeLock' in navigator &&
    Boolean(navigator.wakeLock) &&
    typeof navigator.wakeLock.request === 'function';

  let sentinel = null;

  async function acquire() {
    if (!isSupported || !state.settings.wakeLock || document.visibilityState !== 'visible') {
      return;
    }
    if (sentinel && !sentinel.released) return;

    try {
      sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        sentinel = null;
      });
    } catch {
      // Permiso denegado o ahorro de batería activo: degradar sin error
      sentinel = null;
    }
  }

  async function release() {
    if (!sentinel) return;
    try {
      await sentinel.release();
    } catch {
      // Ignorar si ya fue liberado
    } finally {
      sentinel = null;
    }
  }

  function sync() {
    if (state.settings.wakeLock) {
      acquire();
    } else {
      release();
    }
  }

  function bindEvents() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.settings.wakeLock) {
        acquire();
      }
    });
  }

  return {
    isSupported,
    sync,
    release,
    bindEvents
  };
})();

/* ---------- Selectores de datos (con índice O(1) por ID y packs lazy) ---------- */
let cardIndex = new Map();
let cardIndexVersion = 0;
let indexedVersion = -1;
let indexedCustomLen = -1;

function invalidateCardIndex() {
  cardIndexVersion += 1;
}

const getAllCards = () => {
  const packCards = [];
  for (const pack of EXTRA_PACKS) {
    if (Object.hasOwn(state.packCardsById, pack.id) && Array.isArray(state.packCardsById[pack.id])) {
      packCards.push(...state.packCardsById[pack.id]);
    }
  }
  return [...state.baseCards, ...packCards, ...state.customCards];
};

const getCardsByMode = (mode) => getAllCards().filter((card) => card.mode === mode);

const getCardById = (id) => {
  if (!id) return null;
  if (indexedVersion !== cardIndexVersion || indexedCustomLen !== state.customCards.length) {
    cardIndex = new Map();
    for (const card of getAllCards()) {
      cardIndex.set(card.id, card);
    }
    indexedVersion = cardIndexVersion;
    indexedCustomLen = state.customCards.length;
  }
  return cardIndex.get(id) || null;
};
const getCurrentCard = () => getCardById(state.currentCardId);

/* ---------- Helpers UI compartidos ---------- */
const toastEl = document.getElementById('toast');
let toastTimeout = null;
const openModalIds = new Set();

function showToast(message) {
  toastEl.textContent = String(message || '');
  toastEl.classList.add('is-visible');
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, 2400);
}

function syncModalScrollLock() {
  document.documentElement.classList.toggle('is-modal-open', openModalIds.size > 0);
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.remove('hidden');
    openModalIds.add(id);
    syncModalScrollLock();
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.add('hidden');
    openModalIds.delete(id);
    syncModalScrollLock();
  }
}

function closeAllModals() {
  openModalIds.forEach((id) => {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('hidden');
  });
  openModalIds.clear();
  syncModalScrollLock();
}

/* ---------- Instanciación de módulos ---------- */
let deck = null;
let previa = null;
let players = null;
let timer = null;
let story = null;
let storyLoadPromise = null;

async function ensureStoryController() {
  if (!story) {
    if (!storyLoadPromise) {
      storyLoadPromise = import('./story.js').then(({ createStoryController }) => {
        const ctrl = createStoryController({
          state,
          modes: MODES,
          getCurrentCard,
          openModal,
          showToast
        });
        ctrl.bindEvents({ bindOpenBtn: false });
        story = ctrl;
        return ctrl;
      });
    }
    try {
      await storyLoadPromise;
    } catch (err) {
      storyLoadPromise = null;
      console.warn('No se pudo cargar ./js/story.js:', err);
      showToast('No se pudo cargar el generador de historias');
      return null;
    }
  }
  return story;
}

async function openStoryPreview() {
  if (!isActiveDeckReady()) {
    showToast('Cargá el pack primero para compartir esta carta');
    return;
  }
  const ctrl = await ensureStoryController();
  if (ctrl) ctrl.openPreview();
}

function buildNightSummary() {
  const modeId = state.mode;
  const cfg = MODES[modeId] || MODES.amigos;
  const modeCards = getCardsByMode(modeId);
  const modeCardIds = new Set(modeCards.map((c) => c.id));
  const seenIds = (state.seenByMode[modeId] || []).filter((id) => modeCardIds.has(id));
  const girosPlayed = seenIds.reduce((acc, id) => {
    const card = getCardById(id);
    return acc + (card && card.level === 'giro' ? 1 : 0);
  }, 0);

  const favModeIds = state.favorites.filter((id) => modeCardIds.has(id));
  const lastFavCard =
    favModeIds.length > 0 ? getCardById(favModeIds[favModeIds.length - 1]) : null;
  const modeStats = (state.statsByMode && state.statsByMode[modeId]) || {
    passed: 0,
    shieldsUsed: 0,
    heatJumps: 0
  };

  return {
    modeId,
    modeName: cfg.name,
    modeEmoji: cfg.emoji,
    accentHex: cfg.accentHex,
    accentHex2: cfg.accentHex2,
    played: seenIds.length,
    totalInMode: modeCards.length,
    girosPlayed,
    favoritesCount: favModeIds.length,
    passed: sanitizeStatCounter(modeStats.passed),
    shieldsUsed: sanitizeStatCounter(modeStats.shieldsUsed),
    heatJumps: sanitizeStatCounter(modeStats.heatJumps),
    playersCount: state.players.length,
    previaEnabled: Boolean(state.previa.enabled),
    previaIntensity: state.previa.intensity,
    highlightText: lastFavCard ? lastFavCard.text : null
  };
}

async function openNightSummary() {
  if (!isActiveDeckReady()) {
    showToast('Cargá el pack primero para armar tu resumen 🏆');
    return;
  }
  const summary = buildNightSummary();
  if (summary.played <= 0) {
    showToast('Jugá al menos 1 carta en este modo para armar tu resumen 🏆');
    return;
  }
  const ctrl = await ensureStoryController();
  if (ctrl) ctrl.openSummaryPreview(summary);
}

function renderSettingsUI() {
  const wakeBtn = document.getElementById('toggle-wakelock');
  const wakeHint = document.getElementById('wakelock-hint');
  const hapticsBtn = document.getElementById('toggle-haptics');

  const wakeOn = Boolean(state.settings.wakeLock);
  wakeBtn.textContent = wakeOn ? 'ON' : 'OFF';
  wakeBtn.classList.toggle('is-on', wakeOn);
  wakeBtn.setAttribute('aria-pressed', String(wakeOn));
  if (!WakeLockManager.isSupported) {
    wakeHint.textContent = 'No compatible en este navegador';
  } else {
    wakeHint.textContent = 'Evita que se bloquee mientras jugás';
  }

  const hapticsOn = Boolean(state.settings.haptics);
  hapticsBtn.textContent = hapticsOn ? 'ON' : 'OFF';
  hapticsBtn.classList.toggle('is-on', hapticsOn);
  hapticsBtn.setAttribute('aria-pressed', String(hapticsOn));
}

function renderHeaderBadges() {
  document.getElementById('players-badge').textContent = String(state.players.length);

  const favBtn = document.getElementById('btn-fav-filter');
  const favIcon = document.getElementById('header-fav-icon');
  const isFavFilter = state.filter === 'favorites';

  favBtn.classList.toggle('icon-btn--fav-active', isFavFilter);
  favBtn.setAttribute('aria-pressed', String(isFavFilter));
  favIcon.setAttribute('fill', isFavFilter ? 'currentColor' : 'none');
}

function getDisplayCountForDeck(modeKey) {
  const cfg = MODES[modeKey];
  if (!cfg) return 0;
  const isDeckLoaded = isPackId(modeKey)
    ? state.loadedPacks.has(modeKey)
    : state.baseCards.length > 0;
  if (isDeckLoaded) {
    return getCardsByMode(modeKey).length;
  }
  const customCount = state.customCards.filter((card) => card.mode === modeKey).length;
  return cfg.expectedCount + customCount;
}

function renderChrome() {
  document.body.dataset.mode = state.mode;

  const catalogTotal = getTotalCatalogCount() + state.customCards.length;
  document.getElementById('header-subtitle').textContent = `${catalogTotal} cartas`;

  const activeCfg = MODES[state.mode] || MODES.amigos;
  const activeModeLabelEl = document.getElementById('active-mode-label');
  const activeModeCountEl = document.getElementById('active-mode-count');
  const activeCardsCount = getDisplayCountForDeck(state.mode);
  if (activeModeLabelEl) {
    activeModeLabelEl.textContent = `${activeCfg.emoji} ${activeCfg.name}`;
  }
  if (activeModeCountEl) {
    activeModeCountEl.textContent = `${activeCardsCount} cartas`;
  }

  VALID_MODES.forEach((modeKey) => {
    const countEl = document.getElementById(`mode-count-${modeKey}`);
    const btnEl = document.getElementById(`mode-btn-${modeKey}`);
    const displayCount = getDisplayCountForDeck(modeKey);
    if (countEl) countEl.textContent = `${displayCount} cartas`;
    if (btnEl) btnEl.classList.toggle('is-active', modeKey === state.mode);
  });

  const giroCount = getCardsByMode(state.mode).filter((c) => c.level === 'giro').length;
  const pillLabels = {
    progressive: 'Progresivo',
    '1': 'Nivel 1',
    '2': 'Nivel 2',
    '3': 'Nivel 3',
    giro: `Giros (${giroCount})`
  };

  document.querySelectorAll('.filter-pill').forEach((pill) => {
    const filterKey = pill.dataset.filter;
    pill.textContent = pillLabels[filterKey] || filterKey;
    pill.classList.toggle('is-active', filterKey === state.filter);
  });

  renderHeaderBadges();
  renderSettingsUI();
  previa.renderUI();
  players.renderCardBadge();
  deck.updateUndoBtn();
  deck.updateProgress();
}

timer = createTimerController({
  vibrate: triggerVibration,
  onComplete() {
    if (state.previa.enabled) {
      previa.triggerPenalty('timer');
    } else {
      showToast('⏰ ¡Se terminó el tiempo!');
    }
  }
});

players = createPlayersController({
  state,
  saveState: () => Storage.save(),
  getCurrentCard,
  onPlayersUpdated: renderHeaderBadges,
  openModal,
  showToast
});

previa = createPreviaController({
  state,
  saveState: () => Storage.save(),
  getActivePlayerLabel: (reason) => players.getActiveNameLabel(reason),
  onStateChange() {
    deck.renderCardPreviaPill();
    players.renderCardBadge();
    players.renderModal();
  },
  showToast
});

deck = createDeckController({
  state,
  modes: MODES,
  getAllCards,
  getCardsByMode,
  getCardById,
  saveState: () => Storage.save(),
  timer,
  previa,
  players,
  vibrate: triggerVibration,
  showToast,
  openModal,
  closeModal,
  onChromeUpdate: renderChrome
});

/* ---------- Importador Seguro de Mazos .json ---------- */
function setImportFeedback(message, variant = 'neutral') {
  const box = document.getElementById('import-feedback');
  box.textContent = message;
  box.classList.remove('hidden', 'is-error', 'is-success');
  if (variant === 'error') box.classList.add('is-error');
  if (variant === 'success') box.classList.add('is-success');
}

function openImportModal() {
  const input = document.getElementById('import-json-input');
  const box = document.getElementById('import-feedback');
  input.value = '';
  box.textContent = '';
  box.classList.add('hidden');
  box.classList.remove('is-error', 'is-success');
  openModal('modal-import');
}

async function handleImportJsonSubmit(event) {
  event.preventDefault();
  const input = document.getElementById('import-json-input');
  const file = input.files && input.files[0];

  if (!file) {
    setImportFeedback('Seleccioná un archivo .json para importar.', 'error');
    return;
  }

  // 1. Validación estricta de extensión y tipo MIME
  if (!/\.json$/i.test(file.name)) {
    setImportFeedback('Solo se permiten archivos con extensión .json.', 'error');
    return;
  }

  if (file.type && !['application/json', 'text/json', 'text/plain'].includes(file.type)) {
    setImportFeedback('El tipo de archivo no corresponde a un JSON válido.', 'error');
    return;
  }

  // 2. Límite estricto de tamaño (500 KB)
  if (file.size <= 0 || file.size > LIMITS.MAX_IMPORT_BYTES) {
    setImportFeedback('El archivo debe pesar más de 0 bytes y como máximo 500 KB.', 'error');
    return;
  }

  // 3. Lectura y parseo seguro (anti-Prototype Pollution)
  let parsed = null;
  try {
    const rawText = await file.text();
    parsed = safeJsonParse(rawText, LIMITS.MAX_IMPORT_BYTES);
  } catch {
    setImportFeedback('JSON malformado: verificá la sintaxis del archivo.', 'error');
    return;
  }

  if (!parsed || typeof parsed !== 'object') {
    setImportFeedback('Estructura inválida: se espera un objeto { "cards": [...] } o un array de cartas.', 'error');
    return;
  }

  const rawCards = Array.isArray(parsed)
    ? parsed
    : Object.hasOwn(parsed, 'cards') && Array.isArray(parsed.cards)
      ? parsed.cards
      : null;

  if (!rawCards || rawCards.length === 0) {
    setImportFeedback('El archivo no contiene una lista válida de cartas.', 'error');
    return;
  }

  if (rawCards.length > LIMITS.MAX_IMPORT_CARDS) {
    setImportFeedback(
      `El archivo tiene ${rawCards.length} cartas y supera el máximo permitido de ${LIMITS.MAX_IMPORT_CARDS}.`,
      'error'
    );
    return;
  }

  const remainingSlots = LIMITS.MAX_CUSTOM_CARDS - state.customCards.length;
  if (remainingSlots <= 0) {
    setImportFeedback(
      `Ya alcanzaste el tope de ${LIMITS.MAX_CUSTOM_CARDS} cartas propias guardadas.`,
      'error'
    );
    return;
  }

  // 4. Validación campo por campo y generación de IDs seguros sin pisar las 300 base
  const existingIds = new Set(getAllCards().map((card) => card.id));
  const imported = [];
  let rejectedCount = 0;
  let truncatedCount = 0;
  const batchStamp = Date.now().toString(36).slice(-4).toUpperCase();

  for (let i = 0; i < rawCards.length; i += 1) {
    if (imported.length >= remainingSlots) {
      rejectedCount += rawCards.length - i;
      break;
    }

    const candidate = rawCards[i];
    if (
      candidate &&
      typeof candidate === 'object' &&
      Object.hasOwn(candidate, 'text') &&
      typeof candidate.text === 'string' &&
      candidate.text.trim().length > LIMITS.CARD_TEXT
    ) {
      truncatedCount += 1;
    }

    const fallbackId = `IMP-${batchStamp}-${i + 1}`;
    const clean = sanitizeCard(candidate, {
      isCustom: true,
      strictTimer: true,
      fallbackId
    });

    if (!clean) {
      rejectedCount += 1;
      continue;
    }

    // Evitar colisiones con IDs oficiales (incluidos packs lazy no cargados) o personalizadas previas
    const isCustomNamespace = /^(U|IMP)-/i.test(clean.id);
    if (!isCustomNamespace || existingIds.has(clean.id)) {
      let suffix = 1;
      let uniqueId = `IMP-${batchStamp}-${i + 1}`;
      while (existingIds.has(uniqueId)) {
        suffix += 1;
        uniqueId = `IMP-${batchStamp}-${i + 1}-${suffix}`;
      }
      clean.id = uniqueId;
    }

    existingIds.add(clean.id);
    imported.push(clean);
  }

  if (imported.length === 0) {
    setImportFeedback(
      'Ninguna carta cumplió el esquema requerido (mode, level, text válido y timer entero 0-120).',
      'error'
    );
    return;
  }

  state.customCards.push(...imported);
  invalidateCardIndex();
  const saved = Storage.save();
  if (!saved) {
    state.customCards.splice(state.customCards.length - imported.length, imported.length);
    invalidateCardIndex();
    setImportFeedback('No hubo espacio suficiente en localStorage para guardar el mazo.', 'error');
    return;
  }

  deck.enqueueImportedCards(imported);
  input.value = '';

  const notes = [];
  if (rejectedCount > 0) notes.push(`${rejectedCount} omitida(s) por esquema/límite`);
  if (truncatedCount > 0) notes.push(`${truncatedCount} texto(s) ajustado(s) a ${LIMITS.CARD_TEXT} chars`);
  const extraInfo = notes.length > 0 ? ` (${notes.join(' · ')})` : '';

  setImportFeedback(
    `Se importaron ${imported.length} carta(s) nuevas sobre las 300 base${extraInfo}. Total actual: ${getAllCards().length}.`,
    'success'
  );
  showToast(`📥 ${imported.length} carta(s) importadas`);
}

async function shareAppLink() {
  const modeSlug = getDeckSlug(state.mode);
  const modeUrl = `${PUBLIC_APP_URL}/?modo=${encodeURIComponent(modeSlug)}`;
  const modeName = MODES[state.mode] ? MODES[state.mode].name : 'Sin Filtro';
  const shareText = `Jugá Sin Filtro (${modeName}) gratis y sin registro 🔥`;

  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: 'Sin Filtro — Cartas Conversacionales',
        text: shareText,
        url: modeUrl
      });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(modeUrl);
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = modeUrl;
      textarea.className = 'sr-only';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    showToast('Enlace del juego copiado 🔗');
  } catch {
    showToast(modeUrl);
  }
}

/* ---------- Borrado total de datos locales ---------- */
function wipeAllUserData() {
  activeDeckLoadSeq += 1;
  timer.stop();
  Storage.clearAll();
  resetUserStateToDefaults();
  invalidateCardIndex();
  players.resetRuntime();
  WakeLockManager.sync();

  document.body.dataset.mode = state.mode;
  players.renderModal();
  players.renderCardBadge();
  renderChrome();

  if (state.baseCards.length === 0) {
    loadCardsDataset();
  } else {
    document.getElementById('error-state').classList.add('hidden');
    document.getElementById('loading-state').classList.add('hidden');
    deck.loadNextCard(true);
  }

  showToast('Todos tus datos locales fueron borrados 🗑️');
}

/* ---------- Exportación JSON y Reinicio ---------- */
function getExportJSON() {
  const all = getAllCards();
  return JSON.stringify(
    {
      app: 'Sin Filtro',
      version: '4.0',
      total_cards: all.length,
      cards: all
    },
    null,
    2
  );
}

function openJsonModal() {
  document.getElementById('json-total-count').textContent = String(getAllCards().length);
  document.getElementById('json-preview').textContent =
    `${getExportJSON().slice(0, 2200)}\n  ... (completo al copiar o descargar)`;
  openModal('modal-json');
}

async function copyJSON() {
  const payload = getExportJSON();
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(payload);
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = payload;
      textarea.className = 'sr-only';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    showToast('JSON completo copiado 📋');
  } catch {
    showToast('No se pudo copiar automáticamente');
  }
}

function downloadJSON() {
  const blob = new Blob([getExportJSON()], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'cartas.json';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Descargando cartas.json ⬇️');
}

function openResetModal() {
  document.getElementById('reset-mode-name').textContent = MODES[state.mode].name;
  const resetShieldsBtn = document.getElementById('btn-reset-shields-from-reset');
  resetShieldsBtn.classList.toggle('hidden', state.players.length === 0);
  openModal('modal-reset');
}

/* ---------- Carga resiliente de ./data/cartas.json y Packs Lazy (anti-Path Traversal) ---------- */
let activeDeckLoadSeq = 0;

async function fetchPackCards(packId) {
  const packUrl = getPackFileUrl(packId);
  if (!packUrl) {
    throw new Error('Pack no autorizado');
  }
  const response = await fetch(packUrl, { cache: 'default', credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const rawText = await response.text();
  const payload = safeJsonParse(rawText, 512 * 1024);
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.cards)) {
    throw new Error('Formato de pack inválido');
  }
  const validCards = sanitizeCardList(payload.cards, { isCustom: false, maxItems: 200 }).filter(
    (card) => card.mode === packId
  );
  if (validCards.length === 0) {
    throw new Error('El pack no contiene cartas válidas');
  }
  return validCards;
}

async function activateDeck(targetMode, { isInitialBootstrap = false } = {}) {
  if (!Object.hasOwn(MODES, targetMode)) return;

  const seq = ++activeDeckLoadSeq;
  const loadingEl = document.getElementById('loading-state');
  const loadingTitleEl = document.getElementById('loading-title');
  const errorEl = document.getElementById('error-state');
  const errorDescEl = document.getElementById('error-desc');
  const backToBaseBtn = document.getElementById('btn-back-to-base');

  if (!isInitialBootstrap) {
    deck.resetRuntimeForModeSwitch();
    state.mode = targetMode;
    Storage.save();
  }

  document.body.dataset.mode = state.mode;

  // Modo clásico: ya vive en state.baseCards (100% offline desde la carga inicial)
  if (!isPackId(targetMode)) {
    loadingEl.classList.add('hidden');
    errorEl.classList.add('hidden');
    if (backToBaseBtn) backToBaseBtn.classList.add('hidden');
    renderChrome();
    deck.loadNextCard(true);
    return;
  }

  // Pack ya cargado en memoria: cambio instantáneo
  if (state.loadedPacks.has(targetMode)) {
    loadingEl.classList.add('hidden');
    errorEl.classList.add('hidden');
    if (backToBaseBtn) backToBaseBtn.classList.add('hidden');
    renderChrome();
    deck.loadNextCard(true);
    return;
  }

  // Pack temático lazy-load (cacheado automáticamente por sw.js en la 1ª apertura)
  const cfg = MODES[targetMode];
  if (loadingTitleEl) {
    loadingTitleEl.textContent = `Cargando pack ${cfg.name}…`;
  }
  loadingEl.classList.remove('hidden');
  errorEl.classList.add('hidden');
  document.getElementById('active-card').classList.add('hidden');
  document.getElementById('empty-state').classList.add('hidden');
  renderChrome();

  try {
    const packCards = await fetchPackCards(targetMode);
    if (seq !== activeDeckLoadSeq) return; // Descartar respuesta obsoleta por cambio rápido

    state.packCardsById[targetMode] = packCards;
    state.loadedPacks.add(targetMode);
    invalidateCardIndex();

    loadingEl.classList.add('hidden');
    errorEl.classList.add('hidden');
    if (backToBaseBtn) backToBaseBtn.classList.add('hidden');

    renderChrome();
    deck.loadNextCard(true);
  } catch (err) {
    if (seq !== activeDeckLoadSeq) return;
    console.warn(`Error cargando pack ${targetMode}:`, err);
    loadingEl.classList.add('hidden');
    errorDescEl.textContent =
      `El pack ${cfg.name} necesita conexión la primera vez para guardarse en tu dispositivo. Reintentá o volvé a los 300 clásicos.`;
    if (backToBaseBtn) backToBaseBtn.classList.remove('hidden');
    errorEl.classList.remove('hidden');
  }
}

async function loadCardsDataset() {
  const seq = ++activeDeckLoadSeq;
  const loadingEl = document.getElementById('loading-state');
  const loadingTitleEl = document.getElementById('loading-title');
  const errorEl = document.getElementById('error-state');
  const errorDescEl = document.getElementById('error-desc');
  const backToBaseBtn = document.getElementById('btn-back-to-base');

  if (loadingTitleEl) loadingTitleEl.textContent = 'Mezclando las cartas…';
  if (backToBaseBtn) backToBaseBtn.classList.add('hidden');
  loadingEl.classList.remove('hidden');
  errorEl.classList.add('hidden');
  document.getElementById('active-card').classList.add('hidden');
  document.getElementById('empty-state').classList.add('hidden');

  try {
    const response = await fetch(CARDS_URL, { cache: 'default', credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const rawText = await response.text();
    const payload = safeJsonParse(rawText, 1024 * 1024);
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.cards)) {
      throw new Error('Formato de cartas.json inválido');
    }

    const validCards = sanitizeCardList(payload.cards, { isCustom: false, maxItems: 1000 });
    if (validCards.length === 0) {
      throw new Error('El mazo no contiene cartas válidas');
    }

    state.baseCards = validCards;
    invalidateCardIndex();

    if (seq !== activeDeckLoadSeq) return;
    await activateDeck(state.mode, { isInitialBootstrap: true });
  } catch (err) {
    if (seq !== activeDeckLoadSeq) return;
    console.warn('Error cargando ./data/cartas.json:', err);
    loadingEl.classList.add('hidden');
    errorDescEl.textContent =
      'No pudimos leer ./data/cartas.json. Si estás abriendo el archivo sin servidor local, levantá un servidor HTTP o reintentá con conexión.';
    errorEl.classList.remove('hidden');
    document.getElementById('header-subtitle').textContent = 'Sin conexión al mazo';
  }
}

/* ---------- Detección segura de iOS/iPadOS fuera de modo standalone ---------- */
function shouldShowIosInstallTip() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const platform = typeof navigator !== 'undefined' ? navigator.platform || '' : '';
  const maxTouchPoints = typeof navigator !== 'undefined' ? Number(navigator.maxTouchPoints) || 0 : 0;
  const isIos = /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
  const hasWindow = typeof window !== 'undefined';
  const isStandalone =
    Boolean(hasWindow && window.navigator && window.navigator.standalone) ||
    Boolean(
      hasWindow &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches
    );
  return isIos && !isStandalone;
}

/* ---------- PWA: beforeinstallprompt + Service Worker + Actualizaciones ---------- */
function initPWA() {
  const installBanner = document.getElementById('pwa-install-banner');
  const installMenuBtn = document.getElementById('menu-action-install');
  const iosInstallTip = document.getElementById('menu-ios-install-tip');
  const installBannerBtn = document.getElementById('btn-pwa-install');
  const installDismissBtn = document.getElementById('btn-pwa-install-dismiss');

  if (iosInstallTip) {
    iosInstallTip.classList.toggle('hidden', !shouldShowIosInstallTip());
  }

  const updateBanner = document.getElementById('pwa-update-banner');
  const updateBtn = document.getElementById('btn-pwa-update');
  const updateDismissBtn = document.getElementById('btn-pwa-update-dismiss');

  let deferredPrompt = null;
  let waitingWorker = null;
  let refreshing = false;

  const triggerInstallPrompt = async () => {
    if (!deferredPrompt) return;
    closeModal('modal-menu');
    deferredPrompt.prompt();
    try {
      const choice = await deferredPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        showToast('¡Instalando Sin Filtro! 📲');
      }
    } finally {
      deferredPrompt = null;
      installBanner.classList.add('hidden');
      if (installMenuBtn) installMenuBtn.classList.add('hidden');
    }
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    if (iosInstallTip) iosInstallTip.classList.add('hidden');
    if (installMenuBtn) installMenuBtn.classList.remove('hidden');
    installBanner.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installBanner.classList.add('hidden');
    if (installMenuBtn) installMenuBtn.classList.add('hidden');
    if (iosInstallTip) iosInstallTip.classList.add('hidden');
    showToast('Sin Filtro instalada en tu dispositivo ✨');
  });

  if (installMenuBtn) installMenuBtn.addEventListener('click', triggerInstallPrompt);
  installBannerBtn.addEventListener('click', triggerInstallPrompt);
  installDismissBtn.addEventListener('click', () => {
    installBanner.classList.add('hidden');
  });

  const showUpdateNotification = (worker) => {
    waitingWorker = worker;
    updateBanner.classList.remove('hidden');
  };

  updateBtn.addEventListener('click', () => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  });

  updateDismissBtn.addEventListener('click', () => {
    updateBanner.classList.add('hidden');
  });

  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', {
        scope: './'
      });

      if (registration.waiting) {
        showUpdateNotification(registration.waiting);
      }

      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (!newWorker) return;

        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateNotification(newWorker);
          }
        });
      });
    } catch (err) {
      console.warn('No se pudo registrar el Service Worker:', err);
    }
  });
}

/* ---------- Selector de Modo 1-Tap (Entrada y Cambio Rápido) ---------- */
let isInitialModePick = false;

function markModePickedInSession() {
  try {
    window.sessionStorage.setItem(MODE_PICKED_SESSION_KEY, '1');
  } catch {
    // sessionStorage deshabilitado en modo privado estricto
  }
}

function wasModePickedInSession() {
  try {
    return window.sessionStorage.getItem(MODE_PICKED_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function openModePicker({ initial = false } = {}) {
  isInitialModePick = initial;
  const closeBtn = document.getElementById('btn-close-mode-picker');
  if (closeBtn) {
    closeBtn.classList.toggle('hidden', initial);
  }
  openModal('modal-mode-picker');
}

/* ---------- Render escalable de Packs Temáticos en Picker y Select ---------- */
function renderPacksCatalogUI() {
  const packsContainer = document.getElementById('mode-picker-packs');
  if (packsContainer) {
    packsContainer.replaceChildren();
    EXTRA_PACKS.forEach((pack) => {
      const btn = document.createElement('button');
      btn.id = `mode-btn-${pack.id}`;
      btn.type = 'button';
      btn.className = `mode-card mode-card--${pack.id}`;
      btn.dataset.modeBtn = pack.id;

      const emoji = document.createElement('span');
      emoji.className = 'mode-card__emoji';
      emoji.setAttribute('aria-hidden', 'true');
      emoji.textContent = pack.emoji;

      const body = document.createElement('span');
      body.className = 'mode-card__body';

      const titleRow = document.createElement('span');
      titleRow.className = 'mode-card__title-row';

      const title = document.createElement('span');
      title.className = 'mode-card__title';
      title.textContent = pack.name;

      const badge = document.createElement('span');
      badge.className = 'mode-card__badge';
      badge.textContent = 'PACK';

      titleRow.append(title, badge);

      const desc = document.createElement('span');
      desc.className = 'mode-card__desc';
      desc.textContent = pack.shortDesc;

      body.append(titleRow, desc);

      const count = document.createElement('span');
      count.id = `mode-count-${pack.id}`;
      count.className = 'mode-card__count';
      count.textContent = `${pack.expectedCount} cartas`;

      btn.append(emoji, body, count);
      packsContainer.appendChild(btn);
    });
  }

  const customModeSelect = document.getElementById('custom-mode');
  if (customModeSelect && !customModeSelect.querySelector('optgroup[data-packs-group]')) {
    const group = document.createElement('optgroup');
    group.label = 'Packs temáticos';
    group.dataset.packsGroup = '1';
    EXTRA_PACKS.forEach((pack) => {
      const opt = document.createElement('option');
      opt.value = pack.id;
      opt.textContent = `${pack.name} (Pack)`;
      group.appendChild(opt);
    });
    customModeSelect.appendChild(group);
  }
}

function isActiveDeckReady() {
  if (state.baseCards.length === 0) return false;
  if (isPackId(state.mode) && !state.loadedPacks.has(state.mode)) return false;
  return true;
}

/* ---------- Enlace de eventos globales ---------- */
function bindGlobalEvents() {
  // Pill única de modo activo -> abre el selector de modos y packs
  const activeModeBtn = document.getElementById('btn-active-mode');
  if (activeModeBtn) {
    activeModeBtn.addEventListener('click', () => openModePicker({ initial: false }));
  }

  // Selector de modos clásicos y packs temáticos dentro del picker 1-tap
  document.querySelectorAll('[data-mode-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetMode = btn.dataset.modeBtn;
      if (!Object.hasOwn(MODES, targetMode)) return;
      markModePickedInSession();
      isInitialModePick = false;
      closeModal('modal-mode-picker');
      if (state.baseCards.length === 0) {
        state.mode = targetMode;
        Storage.save();
        document.body.dataset.mode = state.mode;
        renderChrome();
      } else if (
        targetMode !== state.mode ||
        !state.currentCardId ||
        (isPackId(targetMode) && !state.loadedPacks.has(targetMode))
      ) {
        activateDeck(targetMode);
      } else {
        renderChrome();
      }
    });
  });

  // Filtros en pills (solo si el mazo/pack activo ya está cargado)
  document.querySelectorAll('.filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      if (!isActiveDeckReady()) return;
      deck.setFilter(pill.dataset.filter);
    });
  });

  // Favoritas, Historia 9:16 (lazy-load) y Menú en header
  document.getElementById('btn-fav-filter').addEventListener('click', () => {
    if (!isActiveDeckReady()) return;
    deck.toggleFavoritesFilter();
  });
  document.getElementById('btn-story').addEventListener('click', openStoryPreview);
  document.getElementById('btn-open-menu').addEventListener('click', () => {
    renderSettingsUI();
    openModal('modal-menu');
  });

  // Toggles Wake Lock y Vibración háptica
  document.getElementById('toggle-wakelock').addEventListener('click', () => {
    state.settings.wakeLock = !state.settings.wakeLock;
    Storage.save();
    renderSettingsUI();
    WakeLockManager.sync();
    showToast(
      state.settings.wakeLock ? '🔆 Pantalla despierta activada' : 'Pantalla despierta desactivada'
    );
  });

  document.getElementById('toggle-haptics').addEventListener('click', () => {
    state.settings.haptics = !state.settings.haptics;
    Storage.save();
    renderSettingsUI();
    if (state.settings.haptics) triggerVibration(15);
    showToast(
      state.settings.haptics ? '📳 Vibración háptica activada' : 'Vibración háptica desactivada'
    );
  });

  // Acciones dentro del modal Menú
  const summaryMenuBtn = document.getElementById('menu-action-summary');
  if (summaryMenuBtn) {
    summaryMenuBtn.addEventListener('click', () => {
      closeModal('modal-menu');
      openNightSummary();
    });
  }
  const summaryEmptyBtn = document.getElementById('empty-summary-btn');
  if (summaryEmptyBtn) {
    summaryEmptyBtn.addEventListener('click', openNightSummary);
  }
  const guideMenuBtn = document.getElementById('menu-action-guide');
  if (guideMenuBtn) {
    guideMenuBtn.addEventListener('click', () => {
      closeModal('modal-menu');
      openModal('modal-guide');
    });
  }
  document.getElementById('menu-action-add').addEventListener('click', () => {
    closeModal('modal-menu');
    deck.openAddModal();
  });
  document.getElementById('menu-action-import').addEventListener('click', () => {
    closeModal('modal-menu');
    openImportModal();
  });
  document.getElementById('menu-action-json').addEventListener('click', () => {
    closeModal('modal-menu');
    openJsonModal();
  });
  document.getElementById('menu-action-shuffle').addEventListener('click', () => {
    closeModal('modal-menu');
    if (!isActiveDeckReady()) {
      showToast('Cargá el pack primero para mezclar sus cartas');
      return;
    }
    deck.handleShuffle();
  });
  document.getElementById('menu-action-reset-shields').addEventListener('click', () => {
    closeModal('modal-menu');
    players.resetAllShields();
  });
  document.getElementById('menu-action-reset').addEventListener('click', () => {
    closeModal('modal-menu');
    if (!isActiveDeckReady()) {
      showToast('Cargá el pack primero para reiniciarlo');
      return;
    }
    openResetModal();
  });
  const shareMenuBtn = document.getElementById('menu-action-share-app');
  if (shareMenuBtn) {
    shareMenuBtn.addEventListener('click', () => {
      closeModal('modal-menu');
      shareAppLink();
    });
  }
  const shareEmptyBtn = document.getElementById('empty-share-btn');
  if (shareEmptyBtn) {
    shareEmptyBtn.addEventListener('click', shareAppLink);
  }
  document.getElementById('menu-action-wipe').addEventListener('click', () => {
    closeModal('modal-menu');
    openModal('modal-wipe');
  });

  // Importador JSON
  document.getElementById('import-json-form').addEventListener('submit', handleImportJsonSubmit);

  // Modales JSON, Reinicio y Borrado Total
  document.getElementById('btn-copy-json').addEventListener('click', copyJSON);
  document.getElementById('btn-download-json').addEventListener('click', downloadJSON);
  document.getElementById('btn-reset-shields-from-reset').addEventListener('click', () => {
    closeModal('modal-reset');
    players.resetAllShields();
  });
  document.getElementById('btn-confirm-reset').addEventListener('click', () => {
    closeModal('modal-reset');
    deck.resetCurrentModeDeck();
  });
  document.getElementById('btn-confirm-wipe').addEventListener('click', () => {
    closeModal('modal-wipe');
    wipeAllUserData();
  });

  // Botón reintentar carga del mazo o pack + volver a los 300 base
  document.getElementById('btn-retry-load').addEventListener('click', () => {
    if (state.baseCards.length === 0) {
      loadCardsDataset();
    } else {
      activateDeck(state.mode);
    }
  });

  const backToBaseBtn = document.getElementById('btn-back-to-base');
  if (backToBaseBtn) {
    backToBaseBtn.addEventListener('click', () => {
      activateDeck('amigos');
    });
  }

  // Botones de cierre de modales + clic en backdrop + tecla Escape
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        if (backdrop.id === 'modal-mode-picker' && isInitialModePick) return;
        closeModal(backdrop.id);
      }
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (isInitialModePick) return;
      closeAllModals();
      return;
    }

    // Atajos discretos de teclado en PC cuando no hay modales ni campos enfocados y el mazo está listo
    if (openModalIds.size > 0 || !isActiveDeckReady()) return;
    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(activeTag)) return;

    if (event.key === 'ArrowRight') {
      deck.handleNext();
    } else if (event.key === 'ArrowLeft') {
      deck.handlePass();
    } else if ((event.key === 'z' || event.key === 'Z') && !event.ctrlKey && !event.metaKey) {
      deck.handleUndo();
    }
  });
}

/* ---------- Deep-link de Shortcuts PWA (?modo=parejas|amigos|citas|conociendo) ---------- */
function applyModeFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const rawMode = (params.get('modo') || '').trim().toLowerCase();
  if (rawMode && Object.hasOwn(MODE_ALIASES, rawMode)) {
    state.mode = MODE_ALIASES[rawMode];
    Storage.save();
    markModePickedInSession();
    return true;
  }
  return false;
}

/* ---------- Bootstrap ---------- */
function init() {
  Storage.load();
  const hasExplicitQueryMode = applyModeFromQuery();
  document.body.dataset.mode = state.mode;

  renderPacksCatalogUI();
  timer.bindEvents();
  players.bindEvents();
  previa.bindEvents();
  deck.bindEvents();
  WakeLockManager.bindEvents();
  bindGlobalEvents();

  renderSettingsUI();
  WakeLockManager.sync();
  initPWA();
  loadCardsDataset();

  // Al entrar a la raíz por primera vez en la sesión, mostrar selector 1-tap
  if (!hasExplicitQueryMode && !wasModePickedInSession()) {
    openModePicker({ initial: true });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
