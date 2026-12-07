import { getArgentinaDateOnly } from './benefit-dates.js';
import { getPromotionKind } from './benefit-presentation.js';

// Fixed routes so measurement has a holdout. See docs/seo-merchant-snippet-pilot.md.
const PARTICIPANTS = new Set([
  'merchant_69a6ed2cb7ff0ecb9e33b0ee', // Coto
  'merchant_6a4d0dc74551fd2c0df32d7f', // Neumáticos 20 de Junio
  'merchant_6af7a9adf86a5aa67cb266ed', // PCShow Computación
]);

export function getMerchantSeoSnippetPilot(merchantId, name, activeBenefits, now = new Date()) {
  if (!PARTICIPANTS.has(merchantId)) return null;
  const today = getArgentinaDateOnly(now);
  const hasDatedPromotion = activeBenefits.some(benefit => {
    if (getPromotionKind(benefit) === 'sorteo') return false;
    const expiry = typeof benefit.validUntil === 'string' ? benefit.validUntil.trim() : '';
    if (!expiry) return false;
    if (/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
      const timestamp = new Date(expiry);
      return Number.isFinite(timestamp.getTime()) && timestamp.toISOString().startsWith(expiry) && expiry >= today;
    }
    const timestamp = Date.parse(expiry);
    return Number.isFinite(timestamp) && timestamp >= now.getTime();
  });
  if (!hasDatedPromotion) return null;
  return {
    title: `Descuentos en ${name}: qué promos aplican | Blink`,
    description: `Compará las promociones publicadas para ${name}. Revisá con qué medio de pago aplican, los días y el tope cuando está informado.`,
  };
}
