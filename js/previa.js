/**
 * @file previa.js
 * Modo Previa / Tragos y Modo Sin alcohol:
 * - Helper centralizado getAdaptedPreviaRule(card, settings) consumido por deck.js y story.js
 * - Cero menciones de alcohol/tragos cuando el modo Sin alcohol está activo
 * - Paso libre en Sin alcohol y aviso sin presión cuando se agotan escudos en Previa
 */

const VALID_INTENSITIES = ['suave', 'picante', 'prenda'];
const DEFAULT_PRENDA = 'hace una prenda elegida por la mesa';
const MAX_CUSTOM_PRENDA_LEN = 80;
const MAX_ADAPTED_RULE_LEN = 180;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;
const RESIDUAL_ALCOHOL_RE =
  /\b(tragos?|tom[aáeé][ns]?|alcohol|birra|cerveza|vino|shots?|brind[aáeé]\w*)\b/i;

function sanitizePrendaText(value) {
  const clean =
    typeof value === 'string'
      ? value.replace(CONTROL_CHARS_RE, '').trim().slice(0, MAX_CUSTOM_PRENDA_LEN)
      : '';
  return clean || DEFAULT_PRENDA;
}

/**
 * Devuelve ícono y etiqueta coherentes según la intensidad activa (Previa vs Sin alcohol).
 */
export function getPreviaVisualMeta(previaSettings) {
  const isNoAlcohol = Boolean(previaSettings && previaSettings.intensity === 'prenda');
  return {
    emoji: isNoAlcohol ? '🎯' : '🍻',
    label: isNoAlcohol ? 'Sin alcohol' : 'Previa',
    isNoAlcohol
  };
}

/**
 * Adapta de forma centralizada la regla de Previa de una carta según el estado activo
 * (Previa apagada, suave 1 trago, picante 2 tragos o Sin alcohol).
 * Usa replacers en función () => ... para evitar interpretación de patrones ($&, $').
 */
export function getAdaptedPreviaRule(card, previaSettings) {
  if (!previaSettings || !previaSettings.enabled) return null;
  if (!card || typeof card.previaRule !== 'string') return null;

  const baseRule = card.previaRule.replace(CONTROL_CHARS_RE, '').trim();
  if (!baseRule) return null;

  const intensity = VALID_INTENSITIES.includes(previaSettings.intensity)
    ? previaSettings.intensity
    : 'suave';

  let adapted = baseRule;

  if (intensity === 'prenda') {
    const prenda = sanitizePrendaText(previaSettings.customPrenda);

    adapted = adapted
      .replace(/\breparte\s+1\s+trago\b/gi, () => `elige quién ${prenda}`)
      .replace(/\bbrindan\s+juntos\b/gi, () => 'chocan los cinco y se dicen un cumplido')
      .replace(/\bbrinda\s+con\s+todos\b/gi, () => 'elige a alguien para un cumplido en voz alta')
      .replace(/\btoma\s+doble\b/gi, () => `cumple doble reto (${prenda})`)
      .replace(/\btoman\s+1\s+trago\b/gi, () => `cumplen reto (${prenda})`)
      .replace(/\btom[aá]s\s+1\s+trago\b/gi, () => `cumplís reto: ${prenda}`)
      .replace(/\btoma\s+1\s+trago\b/gi, () => prenda)
      .replace(/\btoman\s+todos\b/gi, () => `todos cumplen reto (${prenda})`)
      .replace(/\bambos\s+toman\b/gi, () => `ambos cumplen reto (${prenda})`)
      .replace(/\btoman\b/gi, () => `cumplen reto (${prenda})`)
      .replace(/\btom[aá]s\b/gi, () => `cumplís reto: ${prenda}`)
      .replace(/\btoma\b/gi, () => prenda);

    // Barrera final: garantiza cero menciones a alcohol incluso en mazos .json importados
    if (RESIDUAL_ALCOHOL_RE.test(adapted)) {
      adapted = `Reto de la mesa: ${prenda}.`;
    }
  } else if (intensity === 'picante') {
    adapted = adapted
      .replace(/\breparte\s+1\s+trago\b/gi, () => 'reparte 2 tragos')
      .replace(/\btoma\s+doble\b/gi, () => 'toma 3 tragos')
      .replace(/\b1\s+trago\b/gi, () => '2 tragos')
      .replace(/\bbrindan\s+juntos\b/gi, () => 'toman 2 tragos juntos')
      .replace(/\bbrinda\s+con\s+todos\b/gi, () => 'toma 2 tragos con todos')
      .replace(/\btoman\s+todos\b/gi, () => 'toman todos 2 tragos')
      .replace(/\bambos\s+toman\b/gi, () => 'ambos toman 2 tragos')
      .replace(/\btoman\b(?!\s+\d)/gi, () => 'toman 2 tragos')
      .replace(/\btom[aá]s\b(?!\s+\d)/gi, () => 'tomás 2 tragos')
      .replace(/\btoma\b(?!\s+\d)/gi, () => 'toma 2 tragos');
  } else {
    // Intensidad suave (1 trago)
    adapted = adapted
      .replace(/\btoman\s+todos\b/gi, () => 'toman todos 1 trago')
      .replace(/\bambos\s+toman\b/gi, () => 'ambos toman 1 trago')
      .replace(/\btoman\b(?!\s+(?:\d|todos))/gi, () => 'toman 1 trago')
      .replace(/\btom[aá]s\b(?!\s+\d)/gi, () => 'tomás 1 trago')
      .replace(/\btoma\b(?!\s+(?:\d|doble))/gi, () => 'toma 1 trago');
  }

  return adapted.slice(0, MAX_ADAPTED_RULE_LEN);
}

export function createPreviaController({
  state,
  saveState,
  getActivePlayerLabel,
  onStateChange,
  showToast
}) {
  const els = {
    toggleBtn: document.getElementById('btn-previa-toggle'),
    toggleIcon: document.getElementById('btn-previa-icon'),
    toggleLabel: document.getElementById('previa-toggle-label'),
    passIcon: document.getElementById('pass-previa-icon'),
    menuTitle: document.getElementById('menu-previa-title'),
    menuStatus: document.getElementById('menu-previa-status'),
    intensityBtns: document.querySelectorAll('[data-previa-intensity]'),
    customPrendaWrap: document.getElementById('previa-custom-prenda-wrap'),
    customPrendaInput: document.getElementById('previa-custom-prenda-input'),
    banner: document.getElementById('previa-banner'),
    bannerEmoji: document.getElementById('previa-banner-emoji'),
    bannerTitle: document.getElementById('previa-banner-title'),
    bannerText: document.getElementById('previa-banner-text')
  };

  let bannerTimeout = null;
  let bannerAnim = null;

  function getPenaltyAction() {
    if (state.previa.intensity === 'suave') return 'toma 1 trago';
    if (state.previa.intensity === 'picante') return 'toma 2 tragos';
    return sanitizePrendaText(state.previa.customPrenda);
  }

  function renderUI() {
    const enabled = Boolean(state.previa.enabled);
    const meta = getPreviaVisualMeta(state.previa);
    const showPassPenaltyIcon = enabled && !meta.isNoAlcohol;

    if (els.toggleIcon) {
      els.toggleIcon.textContent = enabled ? meta.emoji : '🍻';
    }

    els.toggleLabel.textContent = enabled ? 'ON' : 'OFF';
    els.toggleBtn.setAttribute('aria-pressed', String(enabled));
    els.toggleBtn.classList.toggle('icon-btn--previa-on', enabled);
    els.toggleBtn.classList.toggle('icon-btn--previa-off', !enabled);
    els.passIcon.classList.toggle('hidden', !showPassPenaltyIcon);

    if (els.menuTitle) {
      els.menuTitle.textContent = meta.isNoAlcohol
        ? '🎯 Modo Previa · Sin alcohol'
        : '🍻 Intensidad Modo Previa';
    }

    els.menuStatus.textContent = enabled ? 'ACTIVO' : 'APAGADO';
    els.menuStatus.classList.toggle('is-on', enabled);

    els.intensityBtns.forEach((btn) => {
      const intensity = btn.dataset.previaIntensity;
      btn.classList.toggle('is-active', state.previa.intensity === intensity);
    });

    const isPrenda = state.previa.intensity === 'prenda';
    els.customPrendaWrap.classList.toggle('hidden', !isPrenda);

    if (document.activeElement !== els.customPrendaInput) {
      els.customPrendaInput.value = sanitizePrendaText(state.previa.customPrenda);
    }
  }

  function toggle() {
    state.previa.enabled = !state.previa.enabled;
    saveState();
    renderUI();
    if (typeof onStateChange === 'function') onStateChange();
    const meta = getPreviaVisualMeta(state.previa);
    showToast(
      state.previa.enabled
        ? `${meta.emoji} Modo ${meta.label} ACTIVADO`
        : 'Modo Previa desactivado'
    );
  }

  function setIntensity(value) {
    if (!VALID_INTENSITIES.includes(value)) return;
    state.previa.intensity = value;
    if (!state.previa.enabled) {
      state.previa.enabled = true;
    }
    saveState();
    renderUI();
    if (typeof onStateChange === 'function') onStateChange();
  }

  function setCustomPrenda(value) {
    state.previa.customPrenda = sanitizePrendaText(value);
    saveState();
    if (typeof onStateChange === 'function') onStateChange();
  }

  function hideBanner() {
    window.clearTimeout(bannerTimeout);
    els.banner.classList.add('hidden');
  }

  function triggerPenalty(reason, playerOverride = null) {
    if (!state.previa.enabled) return;

    const meta = getPreviaVisualMeta(state.previa);
    // En Sin alcohol el botón Paso es siempre libre sin penalidad
    if (meta.isNoAlcohol && (reason === 'pass' || reason === 'pass-no-shields')) {
      return;
    }

    const who = playerOverride || getActivePlayerLabel(reason);
    const action = getPenaltyAction();

    if (reason === 'timer') {
      if (els.bannerEmoji) els.bannerEmoji.textContent = meta.isNoAlcohol ? '🎯' : '⏰';
      els.bannerTitle.textContent = '¡Se terminó el tiempo!';
      els.bannerText.textContent = `${who} ${action}.`;
    } else if (reason === 'pass-no-shields') {
      if (els.bannerEmoji) els.bannerEmoji.textContent = '🛡️';
      els.bannerTitle.textContent = '¡Sin Escudos Paso!';
      els.bannerText.textContent = `${who} se quedó sin escudos y ${action}. Si una pregunta incomoda, siempre se puede saltear sin presión.`;
    } else {
      if (els.bannerEmoji) els.bannerEmoji.textContent = '🍻';
      els.bannerTitle.textContent = '¡Usó Paso!';
      els.bannerText.textContent = `${who} ${action}. Cualquier pregunta incómoda se puede saltear libremente sin presión.`;
    }

    els.banner.classList.remove('hidden', 'animate-penalty');
    if (bannerAnim) {
      bannerAnim.cancel();
      bannerAnim = null;
    }
    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReduced && typeof els.banner.animate === 'function') {
      bannerAnim = els.banner.animate(
        [
          { opacity: 0, transform: 'translate(-50%, -14px) scale(0.94)' },
          { opacity: 1, transform: 'translate(-50%, 0) scale(1)' }
        ],
        { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }

    window.clearTimeout(bannerTimeout);
    bannerTimeout = window.setTimeout(hideBanner, 5200);
  }

  function bindEvents() {
    els.toggleBtn.addEventListener('click', toggle);
    els.menuStatus.addEventListener('click', toggle);
    els.banner.addEventListener('click', hideBanner);

    els.intensityBtns.forEach((btn) => {
      btn.addEventListener('click', () => setIntensity(btn.dataset.previaIntensity));
    });

    els.customPrendaInput.addEventListener('input', (event) => {
      setCustomPrenda(event.target.value);
    });

    els.customPrendaInput.addEventListener('blur', () => {
      els.customPrendaInput.value = sanitizePrendaText(state.previa.customPrenda);
    });
  }

  return {
    bindEvents,
    renderUI,
    toggle,
    setIntensity,
    setCustomPrenda,
    triggerPenalty,
    hideBanner
  };
}
