/**
 * @file timer.js
 * Temporizador integrado con barra de progreso, vibración háptica opcional
 * y audio sintetizado con Web Audio API (desbloqueo seguro en iOS Safari / Android Chrome).
 */

export function createTimerController({ onComplete, vibrate }) {
  const els = {
    box: document.getElementById('card-timer-box'),
    display: document.getElementById('timer-display'),
    toggleBtn: document.getElementById('timer-toggle-btn'),
    resetBtn: document.getElementById('timer-reset-btn'),
    progressBar: document.getElementById('timer-progress-bar')
  };

  let rafId = null;
  let totalSeconds = 0;
  let remainingSeconds = 0;
  let running = false;
  let lastWholeSecond = 0;
  let audioCtx = null;
  let audioUnlocked = false;

  function triggerHaptic(pattern) {
    if (typeof vibrate === 'function') {
      vibrate(pattern);
    }
  }

  /**
   * Crea o reanuda el AudioContext dentro de un gesto del usuario
   * para evitar bloqueos de autoplay en iOS/Android.
   */
  function unlockAudio() {
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return;

      if (!audioCtx) {
        audioCtx = new AudioContextCtor();
      }

      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      if (!audioUnlocked && audioCtx) {
        const silentBuffer = audioCtx.createBuffer(1, 1, 22050);
        const source = audioCtx.createBufferSource();
        source.buffer = silentBuffer;
        source.connect(audioCtx.destination);
        source.start(0);
        audioUnlocked = true;
      }
    } catch {
      // Audio no disponible en este entorno
    }
  }

  /**
   * Reproduce un pulso suave durante los últimos 3 segundos.
   */
  function playTick() {
    try {
      if (!audioCtx || audioCtx.state !== 'running') return;
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } catch {
      // Ignorar si el navegador bloquea el nodo de audio
    }
  }

  /**
   * Reproduce el aviso sonoro de fin de tiempo con dos tonos sintetizados.
   */
  function playFinishBeep() {
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return;
      if (!audioCtx) audioCtx = new AudioContextCtor();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;
      [880, 660].forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);
        gain.gain.setValueAtTime(0.18, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.15);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.16);
      });
    } catch {
      // Audio bloqueado por el navegador
    }
  }

  function stop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    running = false;
  }

  function setup(seconds) {
    stop();
    const numericSeconds = Number(seconds) || 0;
    if (numericSeconds <= 0) {
      totalSeconds = 0;
      remainingSeconds = 0;
      els.box.classList.add('hidden');
      return;
    }

    totalSeconds = numericSeconds;
    remainingSeconds = numericSeconds;
    lastWholeSecond = numericSeconds;

    els.box.classList.remove('hidden');
    els.display.textContent = `${numericSeconds}s`;
    els.toggleBtn.textContent = `Iniciar timer (${numericSeconds}s)`;
    els.resetBtn.classList.add('hidden');
    els.progressBar.style.transform = 'scaleX(1)';
  }

  function toggle() {
    if (totalSeconds <= 0) return;

    // Desbloqueo síncrono dentro del click del usuario (crítico para iOS Safari)
    unlockAudio();

    if (running) {
      stop();
      els.toggleBtn.textContent = 'Reanudar';
      return;
    }

    if (remainingSeconds <= 0) {
      remainingSeconds = totalSeconds;
      lastWholeSecond = totalSeconds;
      els.display.textContent = `${totalSeconds}s`;
      els.progressBar.style.transform = 'scaleX(1)';
    }

    running = true;
    els.toggleBtn.textContent = 'Pausar';
    els.resetBtn.classList.remove('hidden');

    const startTime = performance.now();
    const initialRemaining = remainingSeconds;

    const tick = (now) => {
      if (!running) return;
      const elapsed = Math.max(0, (now - startTime) / 1000);
      remainingSeconds = Math.max(0, initialRemaining - elapsed);

      const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 0;
      els.progressBar.style.transform = `scaleX(${ratio})`;

      const ceilSec = Math.ceil(remainingSeconds);
      if (ceilSec !== lastWholeSecond) {
        els.display.textContent = `${ceilSec}s`;
        if (ceilSec < lastWholeSecond && ceilSec > 0 && ceilSec <= 3) {
          playTick();
          triggerHaptic(25);
        }
        lastWholeSecond = ceilSec;
      }

      if (remainingSeconds <= 0) {
        stop();
        els.display.textContent = '¡Tiempo!';
        els.toggleBtn.textContent = 'Reiniciar';
        els.progressBar.style.transform = 'scaleX(0)';
        playFinishBeep();
        triggerHaptic([120, 60, 120]);

        if (typeof onComplete === 'function') {
          onComplete();
        }
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
  }

  function reset() {
    if (totalSeconds > 0) {
      setup(totalSeconds);
    }
  }

  function bindEvents() {
    els.toggleBtn.addEventListener('click', toggle);
    els.resetBtn.addEventListener('click', reset);

    // Desbloqueo preventivo en la primera interacción táctil o de puntero
    const onFirstGesture = () => {
      unlockAudio();
      document.removeEventListener('pointerdown', onFirstGesture);
    };
    document.addEventListener('pointerdown', onFirstGesture, { passive: true });
  }

  return {
    bindEvents,
    setup,
    toggle,
    reset,
    stop,
    unlockAudio
  };
}
