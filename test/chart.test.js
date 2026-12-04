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
