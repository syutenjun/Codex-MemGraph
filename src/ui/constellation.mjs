const narrow = width => width < 680;

export function constellationSize({ width, height }) {
  const perSide = narrow(width)
    ? Math.min(3, Math.floor((height - 44) / 144))
    : Math.min(10, Math.floor(height / 68));
  return 2 * Math.max(1, perSide);
}

export function constellationPositions(count, { width, height }) {
  const pairs = Math.ceil(count / 2);
  if (narrow(width)) {
    const pitch = Math.min(100, Math.max(74, (height - 68) / (2 * pairs)));
    return Array.from({ length: count }, (_, i) => {
      const side = i % 2 ? 1 : -1;
      const row = Math.floor(i / 2);
      return { x: side * [-24, 24, -12][row], y: side * Math.round((row + 1) * pitch) };
    });
  }

  const radius = Math.min(470, 238 + 25 * pairs, Math.max(242, (width - 276) / 2));
  return Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const rows = side < 0 ? pairs : count - pairs;
    const row = Math.floor(i / 2);
    const t = rows === 1 ? 0 : 2 * row / (rows - 1) - 1;
    // Space cards vertically first, then project onto the ellipse to keep its ends legible.
    const arc = t * Math.min(0.94, 0.18 + 0.135 * rows);
    const reach = Math.max(140, radius * Math.sqrt(1 - arc * arc));
    const span = Math.min(100 * (rows - 1), Math.max(62 * (rows - 1), height - 88));
    const stagger = side * Math.min(10, (rows - 1) * 3);
    return { x: side * Math.round(reach), y: Math.round(t * span / 2 + stagger) };
  });
}

export function constellationPath({ x, y }, { width }) {
  if (narrow(width)) {
    if (Math.abs(y) <= 100) return `M0 0 C0 ${y / 2} ${x} ${y / 2} ${x} ${y}`;
    // Longer arcs pass outside the intervening cards on opposite sides.
    const lane = x < 0 ? -148 : 148;
    return `M0 0 C${lane * 0.75} 0 ${lane} 0 ${lane} ${Math.sign(y) * 46} C${lane} ${y * 0.7} ${lane} ${y} ${x} ${y}`;
  }
  // Finish the bend before the inner edge of even the widest (204 px) card.
  const edge = Math.sign(x) * Math.max(0, Math.abs(x) - 102);
  return `M0 0 C${edge / 2} ${y * 0.18} ${edge / 2} ${y} ${edge} ${y} H${x}`;
}
