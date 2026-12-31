/**
 * @file story.js
 * Generador de Historias verticales 1080×1920 (9:16) con Canvas API:
 * - Consume getAdaptedPreviaRule() para coherencia 100% en Modo Previa y Sin alcohol
 * - Blueprint IG-Safe (margen superior 248px, margen inferior 284px para evitar solapamiento en Stories)
 * - Ajuste dinámico anti-colisión en cartas cortas y largas (hasta 280 chars + Previa)
 * - CTA con URL oficial jugar-sin-filtro.vercel.app y Web Share API con link clickeable
 */

import { getAdaptedPreviaRule, getPreviaVisualMeta } from './previa.js';

const CANVAS_WIDTH = 1080;
const CANVAS_HEIGHT = 1920;
const PUBLIC_HOST = 'jugar-sin-filtro.vercel.app';
const PUBLIC_URL = 'https://jugar-sin-filtro.vercel.app';

export function createStoryController({
  state,
  modes,
  getCurrentCard,
  openModal,
  showToast
}) {
  const els = {
    openBtn: document.getElementById('btn-story'),
    modalTitle: document.getElementById('modal-story-title'),
    modalSubtitle: document.getElementById('modal-story-subtitle'),
    previewImg: document.getElementById('story-preview-img'),
    shareBtn: document.getElementById('btn-story-share'),
    downloadBtn: document.getElementById('btn-story-download')
  };

  let lastBlob = null;
  let lastFilename = 'sin-filtro-historia.png';
  let lastShareText = `¿Te animás a responder esta? 🔥 Jugá gratis en ${PUBLIC_URL}`;
  let previewObjectUrl = null;
  let isGenerating = false;

  /**
   * Ajusta texto multilínea en Canvas dividiendo también palabras extensas (en cualquier posición)
   * respetando puntos de código Unicode para no partir emojis (surrogate pairs).
   */
  function wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let currentLine = '';

    const pushOversizedWord = (word) => {
      let chunk = '';
      for (const ch of Array.from(word)) {
        if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      currentLine = chunk;
    };

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else if (!currentLine) {
        pushOversizedWord(word);
      } else {
        lines.push(currentLine);
        if (ctx.measureText(word).width > maxWidth) {
          pushOversizedWord(word);
        } else {
          currentLine = word;
        }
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
    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Continuar con fuentes disponibles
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

    const glowBottom = ctx.createRadialGradient(540, 1660, 40, 540, 1660, 740);
    glowBottom.addColorStop(0, `${cfg.accentHex2}52`);
    glowBottom.addColorStop(1, 'transparent');
    ctx.fillStyle = glowBottom;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // 2. Marco glassmorphism principal (IG-Safe: y = 248..1464, deja 248px arriba y 456px abajo)
    const cardX = 84;
    const cardY = 248;
    const cardW = 912;
    const cardH = 1216;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 56);
    const cardBg = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
    cardBg.addColorStop(0, 'rgba(28, 28, 44, 0.90)');
    cardBg.addColorStop(1, 'rgba(16, 16, 26, 0.92)');
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = card.level === 'giro' ? `${cfg.accentHex}99` : 'rgba(255, 255, 255, 0.16)';
    ctx.stroke();

    // Brillo interior sutil
    drawRoundedRect(ctx, cardX + 12, cardY + 12, cardW - 24, cardH - 24, 48);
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
    const pillY = 308;
    const pillH = 72;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 36);
    ctx.fillStyle = `${cfg.accentHex}30`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `${cfg.accentHex}8C`;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, CANVAS_WIDTH / 2, pillY + pillH / 2 + 1);

    // 4. Código de carta discreto (legible tras compresión JPEG de Instagram)
    const idY = 1422;
    ctx.font = '600 22px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.54)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${card.id}`, CANVAS_WIDTH / 2, idY);

    // 5. Pastilla Previa / Sin alcohol adaptada (anclada desde abajo para evitar colisión)
    const adaptedPrevia = getAdaptedPreviaRule(card, state.previa);
    let textAreaBottom = 1362;

    if (adaptedPrevia) {
      const meta = getPreviaVisualMeta(state.previa);
      const previaText = `${meta.emoji} ${meta.label}: ${adaptedPrevia}`;
      ctx.font = '600 28px Inter, system-ui, sans-serif';
      const pLines = wrapLines(ctx, previaText, 740).slice(0, 4);
      const pLineHeight = 38;
      const boxH = pLines.length * pLineHeight + 40;
      const previaBottom = 1378;
      const boxY = previaBottom - boxH;
      textAreaBottom = boxY - 40;

      drawRoundedRect(ctx, 136, boxY, 808, boxH, 28);
      ctx.fillStyle = meta.isNoAlcohol
        ? 'rgba(139, 92, 246, 0.16)'
        : 'rgba(245, 158, 11, 0.16)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = meta.isNoAlcohol
        ? 'rgba(167, 139, 250, 0.48)'
        : 'rgba(251, 191, 36, 0.45)';
      ctx.stroke();

      ctx.fillStyle = meta.isNoAlcohol ? '#DDD6FE' : '#FDE68A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const pStartY = boxY + (boxH - pLines.length * pLineHeight) / 2 + pLineHeight / 2;
      pLines.forEach((line, idx) => {
        ctx.fillText(line, CANVAS_WIDTH / 2, pStartY + idx * pLineHeight);
      });
    }

    // 6. Texto principal auto-escalado con control real de altura (cero solapamiento)
    const textAreaTop = pillY + pillH + 46;
    const availableHeight = Math.max(240, textAreaBottom - textAreaTop);
    const maxTextWidth = 776;

    let fontSize = card.text.length > 150 ? 50 : card.text.length > 90 ? 58 : 66;
    ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
    let lines = wrapLines(ctx, card.text, maxTextWidth);
    let lineHeight = fontSize * 1.30;

    while (lines.length * lineHeight > availableHeight && fontSize > 32) {
      fontSize -= 2;
      ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
      lines = wrapLines(ctx, card.text, maxTextWidth);
      lineHeight = fontSize * 1.30;
    }

    const totalTextHeight = lines.length * lineHeight;
    const centerY = (textAreaTop + textAreaBottom) / 2;
    const startY = centerY - totalTextHeight / 2 + lineHeight / 2;

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      ctx.fillText(line, CANVAS_WIDTH / 2, startY + idx * lineHeight);
    });

    // 7. Pie con Branding + CTA y URL oficial en zona 100% segura para IG Stories
    //    Termina en y = 1636 -> 284px de margen inferior libre (por encima de "Enviar mensaje")
    ctx.font = '700 26px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SIN FILTRO  •  Jugá gratis en', CANVAS_WIDTH / 2, 1528);

    const urlChipW = 548;
    const urlChipH = 70;
    const urlChipX = (CANVAS_WIDTH - urlChipW) / 2;
    const urlChipY = 1566;
    drawRoundedRect(ctx, urlChipX, urlChipY, urlChipW, urlChipH, 35);
    ctx.fillStyle = 'rgba(22, 22, 34, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = `${cfg.accentHex}99`;
    ctx.stroke();

    ctx.font = '800 32px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(PUBLIC_HOST, CANVAS_WIDTH / 2, urlChipY + urlChipH / 2 + 1);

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

  /**
   * Renderiza la placa 1080×1920 IG-Safe de "Resumen de la noche" con métricas reales.
   */
  async function renderSummaryBlob(summary) {
    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Continuar con fuentes disponibles
      }
    }

    const cfg = modes[summary.modeId] || modes.amigos;
    const accentHex = summary.accentHex || cfg.accentHex;
    const accentHex2 = summary.accentHex2 || cfg.accentHex2;
    const modeName = String(summary.modeName || cfg.name || 'Sin Filtro').slice(0, 28);
    const modeEmoji = String(summary.modeEmoji || cfg.emoji || '🔥').slice(0, 4);

    const played = Math.max(0, Number(summary.played) || 0);
    const totalInMode = Math.max(played || 1, Number(summary.totalInMode) || 100);
    const girosPlayed = Math.max(0, Number(summary.girosPlayed) || 0);
    const favoritesCount = Math.max(0, Number(summary.favoritesCount) || 0);
    const passed = Math.max(0, Number(summary.passed) || 0);
    const shieldsUsed = Math.max(0, Number(summary.shieldsUsed) || 0);
    const heatJumps = Math.max(0, Number(summary.heatJumps) || 0);
    const playersCount = Math.max(0, Number(summary.playersCount) || 0);
    const isComplete = played >= totalInMode;
    const completedPct = isComplete
      ? 100
      : Math.min(99, Math.round((played / totalInMode) * 100));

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

    const glowTop = ctx.createRadialGradient(540, 250, 40, 540, 250, 800);
    glowTop.addColorStop(0, `${accentHex}70`);
    glowTop.addColorStop(1, 'transparent');
    ctx.fillStyle = glowTop;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const glowBottom = ctx.createRadialGradient(540, 1660, 40, 540, 1660, 760);
    glowBottom.addColorStop(0, `${accentHex2}58`);
    glowBottom.addColorStop(1, 'transparent');
    ctx.fillStyle = glowBottom;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // 2. Tarjeta glass principal (IG-Safe: y = 224..1468, deja 224px arriba y 452px abajo)
    const cardX = 84;
    const cardY = 224;
    const cardW = 912;
    const cardH = 1244;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 56);
    const cardBg = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
    cardBg.addColorStop(0, 'rgba(28, 28, 44, 0.92)');
    cardBg.addColorStop(1, 'rgba(15, 15, 24, 0.95)');
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = `${accentHex}99`;
    ctx.stroke();

    drawRoundedRect(ctx, cardX + 12, cardY + 12, cardW - 24, cardH - 24, 48);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.stroke();

    // 3. Pill superior "RESUMEN DE LA NOCHE"
    const topPillText = '🏆  RESUMEN DE LA NOCHE';
    ctx.font = '800 24px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    const topPillW = Math.min(760, ctx.measureText(topPillText).width + 76);
    const topPillX = (CANVAS_WIDTH - topPillW) / 2;
    const topPillY = 282;
    const topPillH = 66;
    drawRoundedRect(ctx, topPillX, topPillY, topPillW, topPillH, 33);
    ctx.fillStyle = `${accentHex}33`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `${accentHex}94`;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(topPillText, CANVAS_WIDTH / 2, topPillY + topPillH / 2 + 1);

    // 4. Subtítulo Modo/Pack + estado Previa / Sin alcohol
    const deckKindLabel = cfg.isPack ? 'PACK' : 'MODO';
    let modeMetaLabel = `${modeEmoji} ${deckKindLabel} ${modeName.toUpperCase()}`;
    if (summary.previaEnabled) {
      const previaTag =
        summary.previaIntensity === 'prenda'
          ? 'SIN ALCOHOL'
          : summary.previaIntensity === 'picante'
            ? 'PREVIA PICANTE'
            : 'MODO PREVIA';
      modeMetaLabel += `  •  ${previaTag}`;
    }
    ctx.font = '700 24px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(228, 228, 231, 0.84)';
    ctx.fillText(modeMetaLabel, CANVAS_WIDTH / 2, 396);

    // 5. Titular principal dinámico
    let headline = 'Arrancamos Sin Filtro';
    if (isComplete) {
      headline = '¡Completamos el mazo Sin Filtro!';
    } else if (played >= 25) {
      headline = 'Sobrevivimos a una noche Sin Filtro';
    } else if (played >= 10) {
      headline = `Noche Sin Filtro · ${modeName}`;
    }

    let headFontSize = 62;
    ctx.font = `800 ${headFontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
    let headLines = wrapLines(ctx, headline, 780);
    while (headLines.length > 2 && headFontSize > 42) {
      headFontSize -= 2;
      ctx.font = `800 ${headFontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
      headLines = wrapLines(ctx, headline, 780);
    }
    headLines = headLines.slice(0, 2);
    const headLH = headFontSize * 1.18;
    const headCenterY = 512;
    const headStartY = headCenterY - ((headLines.length - 1) * headLH) / 2;
    ctx.fillStyle = '#FFFFFF';
    headLines.forEach((line, idx) => {
      ctx.fillText(line, CANVAS_WIDTH / 2, headStartY + idx * headLH);
    });

    // 6. Grilla 2×2 de tarjetas de estadísticas reales
    const showShieldsMetric =
      shieldsUsed > 0 ||
      (summary.modeId === 'amigos' &&
        playersCount > 0 &&
        summary.previaEnabled &&
        summary.previaIntensity !== 'prenda');

    const tile3 = showShieldsMetric
      ? { value: `🛡️ ${shieldsUsed}`, label: 'ESCUDOS USADOS' }
      : favoritesCount > 0
        ? { value: `❤️ ${favoritesCount}`, label: 'FAVORITAS' }
        : heatJumps > 0
          ? { value: `🔥 ${heatJumps}`, label: 'SUBIDAS DE CALOR' }
          : { value: `${passed}`, label: 'CARTAS EN PASO' };

    const tile4 =
      playersCount > 0
        ? { value: `👥 ${playersCount}`, label: playersCount === 1 ? 'JUGADOR' : 'EN LA MESA' }
        : summary.previaEnabled
          ? summary.previaIntensity === 'prenda'
            ? { value: '🎯 0%', label: 'SIN ALCOHOL' }
            : {
                value: summary.previaIntensity === 'picante' ? '🔥 2×' : '🍻 1×',
                label: summary.previaIntensity === 'picante' ? 'PREVIA PICANTE' : 'PREVIA SUAVE'
              }
          : { value: `${completedPct}%`, label: 'DEL MAZO' };

    const statTiles = [
      { value: `${played}`, label: played === 1 ? 'CARTA JUGADA' : 'CARTAS JUGADAS', accent: true },
      { value: `✦ ${girosPlayed}`, label: girosPlayed === 1 ? 'GIRO SUPERADO' : 'GIROS SUPERADOS', accent: false },
      { ...tile3, accent: false },
      { ...tile4, accent: false }
    ];

    const gridStartX = 136;
    const gridStartY = 636;
    const tileW = 390;
    const tileH = 200;
    const tileGap = 28;

    statTiles.forEach((tile, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const tx = gridStartX + col * (tileW + tileGap);
      const ty = gridStartY + row * (tileH + tileGap);

      drawRoundedRect(ctx, tx, ty, tileW, tileH, 32);
      ctx.fillStyle = tile.accent ? `${accentHex}24` : 'rgba(255, 255, 255, 0.045)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = tile.accent ? `${accentHex}88` : 'rgba(255, 255, 255, 0.11)';
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 66px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(tile.value, tx + tileW / 2, ty + 84);

      ctx.font = '700 21px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(212, 212, 216, 0.82)';
      ctx.fillText(tile.label, tx + tileW / 2, ty + 148);
    });

    // 7. Barra de progreso del mazo + cierre destacado
    const barX = 136;
    const barY = 1118;
    const barW = 808;
    const barH = 18;
    drawRoundedRect(ctx, barX, barY, barW, barH, 9);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.fill();

    const fillW = Math.max(barH, Math.round((barW * Math.min(100, completedPct)) / 100));
    drawRoundedRect(ctx, barX, barY, fillW, barH, 9);
    const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    barGrad.addColorStop(0, accentHex);
    barGrad.addColorStop(1, accentHex2);
    ctx.fillStyle = barGrad;
    ctx.fill();

    ctx.font = '700 24px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(228, 228, 231, 0.86)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `${played} de ${totalInMode} cartas completadas (${completedPct}%)`,
      CANVAS_WIDTH / 2,
      1174
    );

    // Highlight opcional (frase favorita del modo o tagline de cierre)
    const rawHighlight =
      typeof summary.highlightText === 'string' ? summary.highlightText.trim() : '';
    const boxY = 1226;
    const boxH = 182;
    drawRoundedRect(ctx, 136, boxY, 808, boxH, 28);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.stroke();

    if (rawHighlight) {
      ctx.font = '700 20px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
      ctx.fillStyle = '#FDA4AF';
      ctx.fillText('❤️ FAVORITA DE LA NOCHE', CANVAS_WIDTH / 2, boxY + 40);

      ctx.font = '600 27px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      const quoteMaxW = 736;
      const quoteLines = wrapLines(ctx, `“${rawHighlight}”`, quoteMaxW);
      const clamped = quoteLines.slice(0, 2);
      if (quoteLines.length > 2) {
        const chars = Array.from(clamped[1].replace(/”$/, '').trim());
        while (chars.length > 0 && ctx.measureText(`${chars.join('').trim()}…”`).width > quoteMaxW) {
          chars.pop();
        }
        clamped[1] = `${chars.join('').trim()}…”`;
      }
      const qLH = 36;
      const qStartY = boxY + 104 - ((clamped.length - 1) * qLH) / 2;
      clamped.forEach((line, idx) => {
        ctx.fillText(line, CANVAS_WIDTH / 2, qStartY + idx * qLH);
      });
    } else {
      ctx.font = '700 28px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('¿Se animan a superar esta ronda?', CANVAS_WIDTH / 2, boxY + 72);
      ctx.font = '600 23px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(212, 212, 216, 0.78)';
      ctx.fillText('Gratis · Sin registro · Con o sin alcohol', CANVAS_WIDTH / 2, boxY + 122);
    }

    // 8. Pie IG-Safe con Branding + URL oficial (termina en y = 1636 -> 284px libres abajo)
    ctx.font = '700 26px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SIN FILTRO  •  Jugá gratis en', CANVAS_WIDTH / 2, 1528);

    const urlChipW = 548;
    const urlChipH = 70;
    const urlChipX = (CANVAS_WIDTH - urlChipW) / 2;
    const urlChipY = 1566;
    drawRoundedRect(ctx, urlChipX, urlChipY, urlChipW, urlChipH, 35);
    ctx.fillStyle = 'rgba(22, 22, 34, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = `${accentHex}99`;
    ctx.stroke();

    ctx.font = '800 32px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(PUBLIC_HOST, CANVAS_WIDTH / 2, urlChipY + urlChipH / 2 + 1);

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('No se pudo generar el resumen PNG'));
        }
      }, 'image/png');
    });
  }

  async function openPreview() {
    if (isGenerating) return;
    const card = getCurrentCard();
    if (!card) {
      showToast('No hay una carta activa para compartir');
      return;
    }

    isGenerating = true;
    if (els.openBtn) {
      els.openBtn.disabled = true;
      els.openBtn.setAttribute('aria-busy', 'true');
    }

    try {
      // Ceder un frame para que el tap pinte feedback instantáneo (mejora INP)
      await new Promise((resolve) => window.requestAnimationFrame(resolve));

      const blob = await renderStoryBlob(card);
      const safeId = String(card.id || 'carta').replace(/[^A-Za-z0-9_-]/g, '') || 'carta';
      lastBlob = blob;
      lastFilename = `sin-filtro-${card.mode}-${safeId}.png`;
      lastShareText = `¿Te animás a responder esta? 🔥 Jugá gratis en ${PUBLIC_URL}`;

      if (els.modalTitle) els.modalTitle.textContent = 'Historia 9:16 lista';
      if (els.modalSubtitle) els.modalSubtitle.textContent = '1080×1920px · Ideal para IG o WhatsApp';

      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
      previewObjectUrl = URL.createObjectURL(blob);
      els.previewImg.src = previewObjectUrl;
      els.previewImg.alt = 'Vista previa de historia 9:16';

      openModal('modal-story');
    } catch {
      showToast('No se pudo generar la imagen de historia');
    } finally {
      isGenerating = false;
      if (els.openBtn) {
        els.openBtn.disabled = false;
        els.openBtn.removeAttribute('aria-busy');
      }
    }
  }

  async function openSummaryPreview(summary) {
    if (isGenerating) return;
    if (!summary || !summary.played || summary.played <= 0) {
      showToast('Jugá al menos 1 carta en este modo para armar tu resumen 🏆');
      return;
    }

    isGenerating = true;
    try {
      await new Promise((resolve) => window.requestAnimationFrame(resolve));

      const blob = await renderSummaryBlob(summary);
      const safeMode = String(summary.modeId || 'noche').replace(/[^A-Za-z0-9_-]/g, '') || 'noche';
      const modeName = String(summary.modeName || 'Sin Filtro');
      lastBlob = blob;
      lastFilename = `sin-filtro-resumen-${safeMode}.png`;
      const playedLabel = summary.played === 1 ? '1 carta' : `${summary.played} cartas`;
      lastShareText = `Jugamos ${playedLabel} en Sin Filtro (${modeName}) 🏆 Probá gratis en ${PUBLIC_URL}`;

      if (els.modalTitle) els.modalTitle.textContent = 'Resumen de la noche';
      if (els.modalSubtitle) els.modalSubtitle.textContent = 'Placa 9:16 (1080×1920px) lista para Stories';

      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
      previewObjectUrl = URL.createObjectURL(blob);
      els.previewImg.src = previewObjectUrl;
      els.previewImg.alt = `Resumen de la noche Sin Filtro modo ${modeName}`;

      openModal('modal-story');
    } catch {
      showToast('No se pudo generar el resumen de la noche');
    } finally {
      isGenerating = false;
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
    const shareText = lastShareText;

    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'Sin Filtro',
          text: shareText
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    download();
    showToast('Tu navegador no soporta compartir directo: descargamos el PNG ⬇️');
  }

  function bindEvents({ bindOpenBtn = true } = {}) {
    if (bindOpenBtn && els.openBtn) {
      els.openBtn.addEventListener('click', openPreview);
    }
    els.shareBtn.addEventListener('click', share);
    els.downloadBtn.addEventListener('click', download);
  }

  return {
    bindEvents,
    openPreview,
    openSummaryPreview,
    share,
    download
  };
}
