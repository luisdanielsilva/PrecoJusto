const { test } = require('node:test');
const assert = require('node:assert');

test('nice ticks cover the range with round steps', async () => {
  const { niceTicks } = await import('../public/js/chart.mjs');
  assert.deepStrictEqual(niceTicks(82, 121), [80, 90, 100, 110, 120, 130]);
  assert.deepStrictEqual(niceTicks(99, 99), [85, 90, 95, 100, 105, 110]);
  const big = niceTicks(1490, 2290);
  assert.ok(big[0] <= 1490 && big.at(-1) >= 2290 && big.length <= 7);
});

test('step path holds the price until the next reading', async () => {
  const { stepPath } = await import('../public/js/chart.mjs');
  const id = (v) => v;
  assert.strictEqual(stepPath([{ t: 0, v: 10 }, { t: 5, v: 20 }, { t: 9, v: 15 }], id, id), 'M0.0,10.0H5.0V20.0H9.0V15.0');
  assert.strictEqual(stepPath([], id, id), '');
});

test('chart model: chains in fixed colour order, last 12 months only, paid dots kept', async () => {
  const { chartModel, chainColorVar } = await import('../public/js/chart.mjs');
  const online = [
    { chain: 'Pingo Doce', day: '2026-11-01', price_cents: 99, promo: 0 },
    { chain: 'Continente', day: '2026-11-01', price_cents: 95, promo: 0 },
    { chain: 'Continente', day: '2025-01-01', price_cents: 50, promo: 0 }, // older than 12 months
  ];
  const m = chartModel(online, [{ day: '2026-11-20', price_cents: 105, store_name: 'Lidl', user_name: 'Ana' }], { today: '2026-12-04' });
  assert.deepStrictEqual(m.series.map((s) => s.chain), ['Continente', 'Pingo Doce']);
  assert.strictEqual(m.series[0].points.length, 1);
  assert.strictEqual(m.dots.length, 1);
  assert.strictEqual(chainColorVar('Pingo Doce'), 'var(--series-2)');
  assert.strictEqual(chainColorVar('Coviran'), 'var(--series-other)');
  assert.strictEqual(chartModel([], [], { today: '2026-12-04' }), null);
});

test('weekDay: the Thursday of an ISO week', async () => {
  const { weekDay } = await import('../public/js/chart.mjs');
  assert.strictEqual(weekDay('2026-W49'), '2026-12-03');
  assert.strictEqual(weekDay('2026-W01'), '2026-01-01');
  assert.strictEqual(weekDay('2027-W01'), '2027-01-07');
});

test('my prices as dots in their chain\'s colour; community lines per chain and city; another city apart', async () => {
  const { chartModel } = await import('../public/js/chart.mjs');
  const paid = [{ day: '2026-12-02', price_cents: 105, store_name: 'Lidl Infias', chain: 'Lidl' }];
  const community = [
    { chain: 'Pingo Doce', city: 'Braga', history: [{ week: '2026-W47', median_cents: 119, n: 3 }, { week: '2026-W49', median_cents: 115, n: 2 }] },
    { chain: 'Lidl', city: 'Guimarães', history: [{ week: '2026-W48', median_cents: 99, n: 1 }] },
    { chain: 'Lidl', city: 'Braga', history: [{ week: '2026-W48', median_cents: 101, n: 4 }] },
    { chain: 'Aldi', city: 'Braga', history: [{ week: '2024-W01', median_cents: 80, n: 1 }] }, // older than 12 months: dropped
  ];
  const m = chartModel([], paid, { today: '2026-12-04', community, homeCity: 'Braga' });
  assert.deepStrictEqual(m.series.map((s) => [s.label, s.kind, Boolean(s.away), s.points.length]),
    [['Pingo Doce', 'community', false, 2], ['Lidl', 'community', false, 1], ['Lidl · Guimarães', 'community', true, 1]]);
  assert.deepStrictEqual(m.dots.map((d) => [d.v, d.chain, d.store]), [[105, 'Lidl', 'Lidl Infias']]);
  assert.ok(chartModel([], paid, { today: '2026-12-04' }), 'one price of my own is enough for a graph');
});
