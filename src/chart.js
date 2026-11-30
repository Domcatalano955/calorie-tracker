// Small hand-drawn SVG weight chart: dots for weigh-ins, a line for the smoothed trend.
import { addDays, fromKey, formatShortDate } from './dates.js';

const W = 340;
const H = 180;
const PAD = { top: 12, right: 12, bottom: 24, left: 40 };

export function weightChartSvg(trendPoints, rangeDays, today) {
  const start = addDays(today, -(rangeDays - 1));
  const points = trendPoints.filter((p) => p.date >= start && p.date <= today);
  if (points.length === 0) {
    return `<p class="muted center">No weigh-ins in this period yet.</p>`;
  }
  const t0 = fromKey(start).getTime();
  const t1 = fromKey(today).getTime();
  const values = points.flatMap((p) => [p.kg, p.trend]);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = Math.max(0.5, (hi - lo) * 0.15);
  lo = Math.floor((lo - pad) * 2) / 2;
  hi = Math.ceil((hi + pad) * 2) / 2;

  const x = (date) => PAD.left + ((fromKey(date).getTime() - t0) / Math.max(1, t1 - t0)) * (W - PAD.left - PAD.right);
  const y = (kg) => PAD.top + ((hi - kg) / (hi - lo)) * (H - PAD.top - PAD.bottom);

  const grid = [lo, (lo + hi) / 2, hi]
    .map((v) => `<line class="grid" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(v)}" y2="${y(v)}"/>
      <text class="axis" x="${PAD.left - 6}" y="${y(v) + 4}" text-anchor="end">${v.toFixed(1)}</text>`)
    .join('');
  const trend = points.map((p) => `${x(p.date).toFixed(1)},${y(p.trend).toFixed(1)}`).join(' ');
  const dots = points.map((p) => `<circle class="dot" cx="${x(p.date).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="3"/>`).join('');

  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight chart">
    ${grid}
    <polyline class="trend" points="${trend}"/>
    ${dots}
    <text class="axis" x="${PAD.left}" y="${H - 6}">${formatShortDate(start)}</text>
    <text class="axis" x="${W - PAD.right}" y="${H - 6}" text-anchor="end">${formatShortDate(today)}</text>
  </svg>`;
}
