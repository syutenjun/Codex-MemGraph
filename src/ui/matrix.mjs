// Five columns per glyph. Each column's low bit is the top LED.
const glyphs = {
  M: [127, 2, 12, 2, 127], E: [127, 73, 73, 73, 65], G: [62, 65, 73, 73, 122],
  R: [127, 9, 25, 41, 70], A: [126, 9, 9, 9, 126], P: [127, 9, 9, 9, 6], H: [127, 8, 8, 8, 127],
  0: [62, 65, 65, 65, 62], 1: [0, 66, 127, 64, 0], 2: [98, 81, 73, 73, 70],
  3: [34, 65, 73, 73, 54], 4: [24, 20, 18, 127, 16], 5: [39, 69, 69, 69, 57],
  6: [62, 73, 73, 73, 50], 7: [1, 113, 9, 5, 3], 8: [54, 73, 73, 73, 54],
  9: [38, 73, 73, 73, 62],
};

// Pack LEDs that move together into the same path, including the static text.
function display(width, height, paint, label) {
  const paths = new Map();
  const dot = (x, y, tone = 'lit', part = '', phase = 0) => {
    const point = `M${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}h0`;
    const key = `${tone} ${part} ${phase}`;
    if (!paths.has(key)) paths.set(key, { tone, part, phase, d: '' });
    paths.get(key).d += point;
  };
  const overlay = paint(dot) || '';
  const body = [...paths.values()].map(({ tone, part, phase, d }) => {
    const delay = phase ? ` style="--phase:${phase}"` : '';
    return `<path class="led-${tone}${part ? ' ' + part : ''}"${delay} d="${d}"/>`;
  }).join('');
  const name = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg ${name} viewBox="0 0 ${width} ${height}" fill="none" stroke="currentColor" stroke-linecap="round">${body}${overlay}</svg>`;
}

export function matrixText(value) {
  const text = String(value);
  return display((text.length * 6 - 1) * 4, 28, dot => {
    [...text].forEach((c, i) => glyphs[c].forEach((bits, x) => {
      for (let y = 0; y < 7; y++) {
        if (bits & (1 << y)) dot(2 + i * 24 + x * 4, 2 + y * 4);
      }
    }));
  }, text);
}

const icons = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
  graph: '<circle cx="12" cy="5" r="2.8"/><circle cx="5" cy="18" r="2.8"/><circle cx="19" cy="18" r="2.8"/><path d="m10.7 7.5-4.4 8m7-8 4.4 8M8 18h8"/>',
  list: '<path d="M3 5h1.5M9 5h12M3 12h1.5M9 12h12M3 19h1.5M9 19h12"/>',
  inbox: '<path d="m2.5 13 3.6-8a1.5 1.5 0 0 1 1.4-.9h9a1.5 1.5 0 0 1 1.4.9l3.6 8v5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2Zm0 0h5.8l1.9 3h3.6l1.9-3h5.8"/>',
  sync: '<path d="M21 4v5.5h-5.5M3 20v-5.5h5.5M21 9.5a9.4 9.4 0 0 0-17-2M3 14.5a9.4 9.4 0 0 0 17 2"/>',
  moon: '<path d="M20.8 14.8A9.2 9.2 0 0 1 9.2 3.2a9.1 9.1 0 1 0 11.6 11.6Z"/>',
  sun: '<circle cx="12" cy="12" r="4.3"/><path d="M12 2v2M12 20v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/>',
  settings: '<path d="M10 2.5h4l.7 2.3 2.1 1.2 2.4-.5 2 3.5-1.7 1.8v2.4l1.7 1.8-2 3.5-2.4-.5-2.1 1.2-.7 2.3h-4l-.7-2.3L7.2 18l-2.4.5-2-3.5 1.7-1.8v-2.4L2.8 9l2-3.5 2.4.5 2.1-1.2Z"/><circle cx="12" cy="12" r="3.3"/>',
  add: '<path d="M4 12h16M12 4v16"/>',
  minus: '<path d="M4 12h16"/>',
  fit: '<path d="M9 3H5a2 2 0 0 0-2 2v4m12-6h4a2 2 0 0 1 2 2v4M3 15v4a2 2 0 0 0 2 2h4m12-6v4a2 2 0 0 1-2 2h-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  submit: '<path d="M12 20V4m-7 7 7-7 7 7"/>',
  back: '<path d="m15.5 5-7 7 7 7"/>',
  next: '<path d="m8.5 5 7 7-7 7"/>',
  close: '<path d="m5.5 5.5 13 13m0-13-13 13"/>',
  arrowUpRight: '<path d="M5 19 19 5M6 5h13v13"/>',
  link: '<circle cx="5" cy="12" r="3"/><path d="M8 12h8"/><circle cx="19" cy="12" r="3"/>',
};

export function iconSvg(name) {
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
}

function ring(dot, cx, cy, r, n, tone, start = 0, end = n, part) {
  for (let i = start; i < end; i++) {
    const a = i * 2 * Math.PI / n;
    dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r, tone, part);
  }
}

const artwork = {
  workflow(dot) {
    for (let x = -25; x <= 25; x++) {
      const h = 1 + 10 * Math.exp(-((x + 7) ** 2) / 34) + 7 * Math.exp(-((x - 10) ** 2) / 43);
      const levels = Math.round(h * (.32 + .68 * Math.abs(Math.cos(x * .46))));
      const tone = x >= -12 && x <= -3 ? 'hot' : 'lit';
      for (let y = -levels; y <= levels; y++) {
        const fixed = Math.abs(y) <= levels * .32;
        const phase = Math.round((x + 25) / 2 + Math.abs(y) * .55) % 10;
        dot(120 + x * 4.4, 58 + y * 4.4, tone, fixed ? '' : 'wave', fixed ? 0 : phase);
      }
    }
  },
  user(dot) {
    ring(dot, 120, 58, 48, 64, 'dim');
    ring(dot, 120, 58, 42.5, 56, 'lit');
    for (const side of [-1, 1]) {
      for (let y = -1.5; y <= 1.5; y++) {
        for (let x = 0; x < 2; x++) dot(120 + side * (13 + x * 4.6), 49 + y * 4.6, 'hot', 'eyes');
      }
      for (let i = -2; i <= 2; i++) dot(120 + 54 * side, 58 + 5 * i, 'hot');
    }
    ring(dot, 120, 55, 23, 32, 'lit', 4, 13, 'smile');
  },
  project(dot) {
    for (let layer = 0; layer < 3; layer++) {
      const top = 9 + layer * 20;
      const part = ['plate-top', '', 'plate-base'][layer];
      for (const side of [-1, 1]) {
        for (let i = 0; i < 12; i++) {
          const color = layer === 1 ? 'hot' : side === 1 ? 'soft' : 'lit';
          if (!layer || i > 4) dot(120 + side * i * 5, top + i * 2.4, color, part);
          dot(120 + side * (12 - i) * 5, top + (12 + i) * 2.4, color, part);
        }
      }
      dot(120, top + 57.6, layer === 1 ? 'hot' : 'lit', part);
    }
    for (let x = -8; x <= 8; x++) {
      for (let y = -4; y <= 4; y++) {
        if (Math.abs(x) + Math.abs(y * 2) <= 8) dot(120 + x * 5, 38 + y * 5, 'dim', 'plate-top');
      }
    }
  },
  correction(dot) {
    for (let r = 38; r <= 48; r += 5) {
      ring(dot, 120, 58, r, 52, 'lit', -13, 19, 'dial');
      ring(dot, 120, 58, r, 52, 'dim', 19, 28, 'dial');
      ring(dot, 120, 58, r, 52, 'hot', 28, 39, 'dial');
    }
    for (let i = 0; i <= 10; i++) {
      const y = 57 + (i < 3 ? i : 6 - i) * 3.7;
      dot(101 + i * 3.7, y, 'hot', 'check');
      dot(101 + i * 3.7, y + 5, 'hot', 'check');
    }
  },
  decision(dot) {
    ring(dot, 36, 58, 10, 14, 'lit');
    for (let i = 0; i <= 10; i++) dot(51 + 5 * i, 58);
    let route = 'M36 58H101';
    for (const dir of [0, 1, -1]) {
      for (let i = 1; i <= 18; i++) {
        const t = Math.min(1, i / 12);
        const x = 101 + i * 5;
        const y = 58 + dir * 36 * t * t * (3 - 2 * t);
        dot(x, y, dir === -1 ? 'hot' : 'dim');
        if (dir === -1) route += `L${x} ${y.toFixed(1)}`;
      }
      ring(dot, 206, 58 + dir * 36, 10, 14, dir === -1 ? 'hot' : 'soft');
    }
    ring(dot, 206, 22, 4.7, 6, 'hot', 0, 6, 'target');
    dot(206, 22, 'hot', 'target');
    return `<path class="led-hot signal" pathLength="1" d="${route}H206"/>`;
  },
  experience(dot) {
    ring(dot, 120, 48, 31, 42, 'lit', 7, 36);
    for (const side of [-1, 1]) {
      for (let i = 0; i <= 2; i++) dot(120 + side * (15 - i * 2), 75 + i * 4.4);
      for (let i = 0; i < 4; i++) dot(120 + side * (13 - i * 3), 46 + i * 4, 'hot', 'filament');
      for (let i = 0; i < 5; i++) dot(120 + side * 4, 62 + i * 4.7, 'hot', 'filament');
    }
    for (let i = -2; i <= 2; i++) {
      dot(120 + i * 5, 90);
      dot(120 + i * 5, 96, 'soft');
      if (Math.abs(i) < 2) dot(120 + i * 5, 102, 'soft');
    }
    for (let i = -4; i <= 0; i++) {
      const angle = i * Math.PI / 4;
      for (let j = 0; j < 3; j++) {
        const r = 39 + j * 5;
        dot(120 + r * Math.cos(angle), 52 + r * Math.sin(angle), 'hot', 'rays', j);
      }
    }
  },
};

export function panelGraphic(category) {
  return display(240, 116, artwork[category]);
}
