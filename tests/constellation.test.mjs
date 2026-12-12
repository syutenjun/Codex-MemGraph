import assert from 'node:assert/strict';
import test from 'node:test';
import { constellationPath, constellationPositions, constellationSize } from '../src/ui/constellation.mjs';

// Sample SVG cubics in graph coordinates, including any horizontal tail under a card.
function* samples(path) {
  let x = 0, y = 0;
  for (const [, command, args] of path.matchAll(/([CH])([^CH]+)/g)) {
    const values = args.trim().split(/\s+/).map(Number);
    const [a, b, c, d, endX, endY] = command === 'C' ? values : [x, y, values[0], y, values[0], y];
    for (let i = 1; i <= 60; i++) {
      const t = i / 60, s = 1 - t;
      yield [
        s ** 3 * x + 3 * s * s * t * a + 3 * s * t * t * c + t ** 3 * endX,
        s ** 3 * y + 3 * s * s * t * b + 3 * s * t * t * d + t ** 3 * endY,
      ];
    }
    x = endX;
    y = endY;
  }
}

test('category and topic fans fit wide and narrow graph areas, including partially filled pages', () => {
  for (const [width, height] of [[320, 394], [390, 514], [640, 634], [680, 394], [1024, 514], [1440, 704]]) {
    const area = { width, height };
    const size = constellationSize(area);
    for (let count = 1; count <= size; count++) {
      const positions = constellationPositions(count, area);
      assert.equal(positions.length, count);
      const halfWidth = Math.max(150, ...positions.map(p => Math.abs(p.x) + 120));
      const halfHeight = Math.max(...positions.map(p => Math.abs(p.y) + 32));
      assert.ok(Math.min((width - 28) / (2 * halfWidth), height / (2 * halfHeight)) >= 0.9);
      for (const p of positions) {
        assert.ok(Math.abs(p.x) >= 202 || Math.abs(p.y) >= 61, 'card overlaps the 180 × 54 center');
        const path = constellationPath(p, area);
        const points = [...samples(path)];
        assert.deepEqual(points.at(-1), [p.x, p.y]);
        for (const q of positions) {
          if (q === p) continue;
          assert.ok(Math.abs(p.x - q.x) >= 214 || Math.abs(p.y - q.y) >= 58, 'cards overlap');
          assert.ok(!points.some(([x, y]) => Math.abs(x - q.x) < 106 && Math.abs(y - q.y) < 28),
            `${path} crosses card at (${q.x}, ${q.y})`);
        }
      }
    }
  }
});

test('full pages form two curved wings on desktop and staggered arms above and below on mobile', () => {
  const wide = { width: 1440, height: 704 };
  const narrow = { width: 390, height: 514 };
  const wings = constellationPositions(constellationSize(wide), wide);
  const arms = constellationPositions(constellationSize(narrow), narrow);
  for (const side of [-1, 1]) {
    const wing = wings.filter(p => p.x * side > 0);
    assert.ok(new Set(wing.map(p => p.x)).size >= 4);
    const arm = arms.filter(p => p.y * side > 0);
    assert.ok(arm.some(p => p.x > 0) && arm.some(p => p.x < 0));
  }
});
