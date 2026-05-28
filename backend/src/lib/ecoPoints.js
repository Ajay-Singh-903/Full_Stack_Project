/**
 * Eco-points: reward higher eco-score purchases.
 * Tune multipliers for your business rules (Phase 4).
 */
export function computeEcoPointsForOrder(lines) {
  let points = 0;
  for (const line of lines) {
    const qty = Math.max(1, Number(line.quantity || 1));
    const eco = Math.max(0, Number(line.ecoScoreAtPurchase ?? 50));
    // Spec formula: earnedPoints = floor(ecoScore / 10), per item quantity.
    points += Math.floor(eco / 10) * qty;
  }
  return Math.max(0, points);
}

/** 100 eco-points ~= $1 discount (example) */
export function ecoPointsToDiscountCents(pointsRedeemed) {
  return Math.floor(pointsRedeemed / 100) * 100;
}
