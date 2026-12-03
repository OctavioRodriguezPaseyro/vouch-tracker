export const STALE_THRESHOLD_DAYS = 7;

export function checkAge(checkedAt, now = Date.now(), thresholdDays = STALE_THRESHOLD_DAYS) {
  const checked = Date.parse(checkedAt);
  if (!Number.isFinite(checked)) throw new Error("invalid checked_at");
  const ageDays = (now - checked) / 86_400_000;
  return { checked_at: checkedAt, age_days: Number(ageDays.toFixed(2)), threshold_days: thresholdDays, stale: ageDays > thresholdDays };
}
