/**
 * @file analytics.js
 * Inicializador externo de la cola de Vercel Web Analytics.
 * Evita scripts inline para mantener intacta la CSP estricta (script-src 'self').
 */

window.va = window.va || function () {
  (window.vaq = window.vaq || []).push(arguments);
};
