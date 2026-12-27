/**
 * @file previa.js
 * Modo Previa / Tragos: reglas configurables por intensidad, prenda sin alcohol
 * y banners animados de penalidad en pantalla (incluye aviso de Escudos Paso agotados).
 */

const VALID_INTENSITIES = ['suave', 'picante', 'prenda'];
const DEFAULT_PRENDA = 'hace una prenda elegida por la mesa';
const MAX_CUSTOM_PRENDA_LEN = 80;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

export function createPreviaController({
  state,
  saveState,
  getActivePlayerLabel,
  onStateChange,
  showToast
}) {
  const els = {
    toggleBtn: document.getElementById('btn-previa-toggle'),
    toggleLabel: document.getElementById('previa-toggle-label'),
    passIcon: document.getElementById('pass-previa-icon'),
    menuStatus: document.getElementById('menu-previa-status'),
    intensityBtns: document.querySelectorAll('[data-previa-intensity]'),
    customPrendaWrap: document.getElementById('previa-custom-prenda-wrap'),
    customPrendaInput: document.getElementById('previa-custom-prenda-input'),
    banner: document.getElementById('previa-banner'),
    bannerTitle: document.getElementById('previa-banner-title'),
    bannerText: document.getElementById('previa-banner-text')
  };

  let bannerTimeout = null;

  function getPenaltyAction() {
    if (state.previa.intensity === 'suave') return 'toma 1 trago';
    if (state.previa.intensity === 'picante') return 'toma 2 tragos';
    return state.previa.customPrenda || 'hace una prenda';
  }

  function renderUI() {
    const enabled = Boolean(state.previa.enabled);

    els.toggleLabel.textContent = enabled ? 'ON' : 'OFF';
    els.toggleBtn.setAttribute('aria-pressed', String(enabled));
    els.toggleBtn.classList.toggle('icon-btn--previa-on', enabled);
    els.toggleBtn.classList.toggle('icon-btn--previa-off', !enabled);
    els.passIcon.classList.toggle('hidden', !enabled);

    els.menuStatus.textContent = enabled ? 'ACTIVO' : 'APAGADO';
    els.menuStatus.classList.toggle('is-on', enabled);

    els.intensityBtns.forEach((btn) => {
      const intensity = btn.dataset.previaIntensity;
      btn.classList.toggle('is-active', state.previa.intensity === intensity);
    });

    const isPrenda = state.previa.intensity === 'prenda';
    els.customPrendaWrap.classList.toggle('hidden', !isPrenda);

    if (document.activeElement !== els.customPrendaInput) {
      els.customPrendaInput.value = state.previa.customPrenda || DEFAULT_PRENDA;
    }
  }

  function toggle() {
    state.previa.enabled = !state.previa.enabled;
    saveState();
    renderUI();
    if (typeof onStateChange === 'function') onStateChange();
    showToast(state.previa.enabled ? '🍻 Modo Previa ACTIVADO' : 'Modo Previa desactivado');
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
    const clean =
      typeof value === 'string'
        ? value.replace(CONTROL_CHARS_RE, '').trim().slice(0, MAX_CUSTOM_PRENDA_LEN)
        : '';
    state.previa.customPrenda = clean || DEFAULT_PRENDA;
    saveState();
  }

  function triggerPenalty(reason, playerOverride = null) {
    if (!state.previa.enabled) return;

    const who = playerOverride || getActivePlayerLabel();
    const action = getPenaltyAction();

    if (reason === 'timer') {
      els.bannerTitle.textContent = '⏰ ¡Se terminó el tiempo!';
      els.bannerText.textContent = `${who} ${action}.`;
    } else if (reason === 'pass-no-shields') {
      els.bannerTitle.textContent = '🛡️ ¡Sin Escudos Paso!';
      els.bannerText.textContent = `${who} se quedó sin escudos y ${action}.`;
    } else {
      els.bannerTitle.textContent = '🍻 ¡Usó Paso!';
      els.bannerText.textContent = `${who} ${action}.`;
    }

    els.banner.classList.remove('hidden', 'animate-penalty');
    void els.banner.offsetWidth;
    els.banner.classList.add('animate-penalty');

    window.clearTimeout(bannerTimeout);
    bannerTimeout = window.setTimeout(() => {
      els.banner.classList.add('hidden');
    }, 3400);
  }

  function bindEvents() {
    els.toggleBtn.addEventListener('click', toggle);
    els.menuStatus.addEventListener('click', toggle);

    els.intensityBtns.forEach((btn) => {
      btn.addEventListener('click', () => setIntensity(btn.dataset.previaIntensity));
    });

    els.customPrendaInput.addEventListener('input', (event) => {
      setCustomPrenda(event.target.value);
    });
  }

  return {
    bindEvents,
    renderUI,
    toggle,
    setIntensity,
    setCustomPrenda,
    triggerPenalty
  };
}
