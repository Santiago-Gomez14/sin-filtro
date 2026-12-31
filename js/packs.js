/**
 * @file packs.js
 * Registro centralizado, extensible y seguro de modos clásicos y packs temáticos.
 * - Para escalar a un nuevo pack en el futuro:
 *   1) Sumar `data/packs/<id>.json` (esquema estándar de Sin Filtro)
 *   2) Registrar el pack en `EXTRA_PACKS` y su ruta en `PACK_FILE_ALLOWLIST`
 *   3) Agregar su paleta WCAG AA en `css/tokens.css` y `.mode-card--<id>` en `css/components.css`
 * - Seguridad anti-Path Traversal: las rutas de fetch se resuelven EXCLUSIVAMENTE
 *   desde `PACK_FILE_ALLOWLIST` (objeto congelado sin interpolación de entrada de usuario).
 */

const nullProtoFreeze = (obj) => Object.freeze(Object.assign(Object.create(null), obj));

export const CORE_MODES = nullProtoFreeze({
  amigos: nullProtoFreeze({
    id: 'amigos',
    slug: 'amigos',
    name: 'Amigos',
    shortDesc: 'Confesiones, duelos y previas sin caretas',
    emoji: '⚡',
    expectedCount: 100,
    isPack: false,
    accentHex: '#8B5CF6',
    accentHex2: '#06B6D4',
    levelLabels: nullProtoFreeze({
      '1': 'Nivel 1 · Rompehielo',
      '2': 'Nivel 2 · Confesiones',
      '3': 'Nivel 3 · Sin caretas'
    })
  }),
  parejas: nullProtoFreeze({
    id: 'parejas',
    slug: 'parejas',
    name: 'Parejas',
    shortDesc: 'Coqueteo, deseos y giros picantes',
    emoji: '🔥',
    expectedCount: 100,
    isPack: false,
    accentHex: '#F43F5E',
    accentHex2: '#EC4899',
    levelLabels: nullProtoFreeze({
      '1': 'Nivel 1 · Coqueteo',
      '2': 'Nivel 2 · Deseos',
      '3': 'Nivel 3 · Sin filtro'
    })
  }),
  conociendo: nullProtoFreeze({
    id: 'conociendo',
    slug: 'citas',
    name: 'Citas',
    shortDesc: 'Primeras salidas, chispa y recién conociéndose',
    emoji: '✨',
    expectedCount: 100,
    isPack: false,
    accentHex: '#F59E0B',
    accentHex2: '#FB7185',
    levelLabels: nullProtoFreeze({
      '1': 'Nivel 1 · Chispa inicial',
      '2': 'Nivel 2 · Conexión',
      '3': 'Nivel 3 · Coqueteo'
    })
  })
});

export const EXTRA_PACKS = Object.freeze([
  Object.freeze({
    id: 'deep-3am',
    slug: 'deep-3am',
    name: '3 AM / Deep',
    shortDesc: 'Charlas profundas, dilemas y confesiones de madrugada',
    emoji: '🌙',
    expectedCount: 50,
    isPack: true,
    accentHex: '#6366F1',
    accentHex2: '#38BDF8',
    levelLabels: Object.freeze({
      '1': 'Nivel 1 · Desvelos',
      '2': 'Nivel 2 · Grietas',
      '3': 'Nivel 3 · Al hueso'
    })
  }),
  Object.freeze({
    id: 'sobremesa',
    slug: 'sobremesa',
    name: 'Sobremesa',
    shortDesc: 'Anécdotas, debates y risas 100% ATP para toda la mesa',
    emoji: '🍷',
    expectedCount: 50,
    isPack: true,
    accentHex: '#10B981',
    accentHex2: '#F59E0B',
    levelLabels: Object.freeze({
      '1': 'Nivel 1 · Picada',
      '2': 'Nivel 2 · Sobremesa larga',
      '3': 'Nivel 3 · Sin protocolo'
    })
  }),
  Object.freeze({
    id: 'viaje-ruta',
    slug: 'viaje-ruta',
    name: 'Viaje en ruta',
    shortDesc: 'Historias de viaje, dilemas y juegos sin distraer al volante',
    emoji: '🚗',
    expectedCount: 50,
    isPack: true,
    accentHex: '#F97316',
    accentHex2: '#14B8A6',
    levelLabels: Object.freeze({
      '1': 'Nivel 1 · Kilómetro cero',
      '2': 'Nivel 2 · Desvío',
      '3': 'Nivel 3 · Horizonte'
    })
  })
]);

/** Allowlist estática cerrada de archivos JSON de packs (anti-Path Traversal y null-prototype) */
export const PACK_FILE_ALLOWLIST = nullProtoFreeze({
  'deep-3am': './data/packs/deep-3am.json',
  sobremesa: './data/packs/sobremesa.json',
  'viaje-ruta': './data/packs/viaje-ruta.json'
});

const allDecksMap = Object.create(null);
for (const key of Object.keys(CORE_MODES)) {
  allDecksMap[key] = CORE_MODES[key];
}
for (const pack of EXTRA_PACKS) {
  allDecksMap[pack.id] = pack;
}

export const ALL_DECKS = Object.freeze(allDecksMap);
export const VALID_DECK_IDS = Object.freeze(Object.keys(ALL_DECKS));

export const DECK_ALIASES = nullProtoFreeze({
  amigos: 'amigos',
  parejas: 'parejas',
  conociendo: 'conociendo',
  citas: 'conociendo',
  'deep-3am': 'deep-3am',
  '3am': 'deep-3am',
  deep: 'deep-3am',
  sobremesa: 'sobremesa',
  familia: 'sobremesa',
  'viaje-ruta': 'viaje-ruta',
  ruta: 'viaje-ruta',
  viaje: 'viaje-ruta'
});

export function isPackId(id) {
  return typeof id === 'string' && Object.hasOwn(PACK_FILE_ALLOWLIST, id);
}

export function getPackFileUrl(id) {
  return isPackId(id) ? PACK_FILE_ALLOWLIST[id] : null;
}

export function getDeckSlug(id) {
  if (typeof id === 'string' && Object.hasOwn(ALL_DECKS, id)) {
    return ALL_DECKS[id].slug;
  }
  return 'amigos';
}

export function getTotalCatalogCount() {
  let total = 0;
  for (const id of VALID_DECK_IDS) {
    total += ALL_DECKS[id].expectedCount;
  }
  return total;
}
