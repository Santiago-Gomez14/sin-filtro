/**
 * @file story.js
 * Generador de Historias verticales 1080×1920 (9:16) con Canvas API,
 * espera de carga de fuentes, ajuste multilínea nítido, Web Share API y fallback de descarga PNG.
 */

const CANVAS_WIDTH = 1080;
const CANVAS_HEIGHT = 1920;

export function createStoryController({
  state,
  modes,
  getCurrentCard,
  openModal,
  showToast
}) {
  const els = {
    openBtn: document.getElementById('btn-story'),
    previewImg: document.getElementById('story-preview-img'),
    shareBtn: document.getElementById('btn-story-share'),
    downloadBtn: document.getElementById('btn-story-download')
  };

  let lastBlob = null;
  let lastFilename = 'sin-filtro-historia.png';
  let previewObjectUrl = null;

  /**
   * Ajusta texto multilínea en Canvas dividiendo también palabras extensas si exceden maxWidth.
   */
  function wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').trim().split(/\s+/);
    const lines = [];
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else if (!currentLine) {
        // Palabra individual más ancha que el contenedor: cortar por caracteres
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        currentLine = chunk;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }

    if (currentLine) lines.push(currentLine);
    return lines;
  }

  function drawRoundedRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  async function renderStoryBlob(card) {
    // Esperar a que las fuentes web estén listas para evitar renders con tipografía fallback
    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Continuar con fuentes del sistema
      }
    }

    const cfg = modes[card.mode] || modes.amigos;
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      throw new Error('Contexto 2D de Canvas no disponible');
    }

    // 1. Fondo nocturno + glows radiales del modo activo
    ctx.fillStyle = '#09090F';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const glowTop = ctx.createRadialGradient(540, 260, 40, 540, 260, 780);
    glowTop.addColorStop(0, `${cfg.accentHex}6B`);
    glowTop.addColorStop(1, 'transparent');
    ctx.fillStyle = glowTop;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const glowBottom = ctx.createRadialGradient(540, 1680, 40, 540, 1680, 740);
    glowBottom.addColorStop(0, `${cfg.accentHex2}52`);
    glowBottom.addColorStop(1, 'transparent');
    ctx.fillStyle = glowBottom;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // 2. Marco glassmorphism principal
    drawRoundedRect(ctx, 84, 240, 912, 1380, 56);
    const cardBg = ctx.createLinearGradient(84, 240, 84, 1620);
    cardBg.addColorStop(0, 'rgba(28, 28, 44, 0.88)');
    cardBg.addColorStop(1, 'rgba(16, 16, 26, 0.90)');
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = card.level === 'giro' ? `${cfg.accentHex}99` : 'rgba(255, 255, 255, 0.16)';
    ctx.stroke();

    // Brillo interior sutil
    drawRoundedRect(ctx, 96, 252, 888, 1356, 48);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.stroke();

    // 3. Pill superior (Modo + Nivel o Tag del Giro)
    const levelLabel =
      card.level === 'giro'
        ? card.tag || 'GIRO / DINÁMICA'
        : cfg.levelLabels[card.level] || `NIVEL ${card.level}`;
    const pillText = `${cfg.emoji} ${cfg.name.toUpperCase()}  •  ${levelLabel.toUpperCase()}`;

    let pillFontSize = 26;
    ctx.font = `700 ${pillFontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
    while (ctx.measureText(pillText).width > 740 && pillFontSize > 19) {
      pillFontSize -= 1;
      ctx.font = `700 ${pillFontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
    }

    const pillW = Math.min(820, ctx.measureText(pillText).width + 76);
    const pillX = (CANVAS_WIDTH - pillW) / 2;
    drawRoundedRect(ctx, pillX, 336, pillW, 76, 38);
    ctx.fillStyle = `${cfg.accentHex}30`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `${cfg.accentHex}8C`;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, CANVAS_WIDTH / 2, 375);

    // 4. Texto principal de la carta auto-escalado y centrado verticalmente
    const maxTextWidth = 760;
    let fontSize = card.text.length > 130 ? 52 : card.text.length > 85 ? 60 : 68;
    ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
    let lines = wrapLines(ctx, card.text, maxTextWidth);

    while (lines.length > 9 && fontSize > 38) {
      fontSize -= 4;
      ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
      lines = wrapLines(ctx, card.text, maxTextWidth);
    }

    const lineHeight = fontSize * 1.32;
    const totalTextHeight = lines.length * lineHeight;
    const hasPreviaPill = Boolean(state.previa.enabled && card.previaRule);
    const centerY = hasPreviaPill ? 895 : 940;
    const startY = centerY - totalTextHeight / 2 + lineHeight / 2;

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      ctx.fillText(line, CANVAS_WIDTH / 2, startY + idx * lineHeight);
    });

    // 5. Pastilla de Regla Previa si el modo está activo y la carta la incluye
    if (hasPreviaPill) {
      const previaText = `🍻 Previa: ${card.previaRule}`;
      ctx.font = '600 30px Inter, system-ui, sans-serif';
      const pLines = wrapLines(ctx, previaText, 720);
      const pLineHeight = 42;
      const boxH = pLines.length * pLineHeight + 44;
      const boxY = 1420 - boxH / 2;

      drawRoundedRect(ctx, 140, boxY, 800, boxH, 28);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
      ctx.stroke();

      ctx.fillStyle = '#FDE68A';
      pLines.forEach((line, idx) => {
        ctx.fillText(line, CANVAS_WIDTH / 2, boxY + 42 + idx * pLineHeight);
      });
    }

    // 6. Código sutil de carta dentro del marco + branding discreto al pie
    ctx.font = '600 24px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
    ctx.fillText(`#${card.id}`, CANVAS_WIDTH / 2, 1560);

    ctx.font = '700 30px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.fillText('SIN FILTRO  •  Juego de preguntas', CANVAS_WIDTH / 2, 1748);

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('No se pudo generar la imagen PNG'));
        }
      }, 'image/png');
    });
  }

  async function openPreview() {
    const card = getCurrentCard();
    if (!card) {
      showToast('No hay una carta activa para compartir');
      return;
    }

    try {
      const blob = await renderStoryBlob(card);
      lastBlob = blob;
      lastFilename = `sin-filtro-${card.mode}-${card.id}.png`;

      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
      previewObjectUrl = URL.createObjectURL(blob);
      els.previewImg.src = previewObjectUrl;

      openModal('modal-story');
    } catch {
      showToast('No se pudo generar la imagen de historia');
    }
  }

  function download() {
    if (!lastBlob) return;
    const downloadUrl = URL.createObjectURL(lastBlob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = lastFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    showToast('Historia 9:16 descargada ⬇️');
  }

  async function share() {
    if (!lastBlob) return;
    const file = new File([lastBlob], lastFilename, { type: 'image/png' });

    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'Sin Filtro',
          text: 'Jugando Sin Filtro 🔥'
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    download();
    showToast('Tu navegador no soporta compartir directo: descargamos el PNG ⬇️');
  }

  function bindEvents() {
    els.openBtn.addEventListener('click', openPreview);
    els.shareBtn.addEventListener('click', share);
    els.downloadBtn.addEventListener('click', download);
  }

  return {
    bindEvents,
    openPreview,
    share,
    download
  };
}
