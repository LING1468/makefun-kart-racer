// Turbo Picnic Grand Prix - race engine and SVG renderer.
// Revision note: AI skill was trimmed after a simulated race in
// which a no-steer player finished last; a player who steers to
// the racing line and uses items now wins that same simulation,
// and kart bumps shove half as hard as the first build.
// One closed Catmull-Rom circuit, eight karts, three laps.
// Every kart is tracked by arc-length progress along the centre
// line plus a lateral offset, which keeps collisions, laps and
// rankings exact while steering still feels like driving: the
// player trades speed for lateral movement, drifts for boost,
// and slows on the grass. The renderer builds one SVG string
// per frame; index.html drops it into the page, and the same
// builder renders the entry screenshots offline, so what the
// screenshots show is exactly what the game draws.

export const VIEW_W = 960;
export const VIEW_H = 540;
export const LAPS = 3;
export const TRACK_HALF = 46;

// Control points of the circuit, a picnic-blanket loop with a
// hairpin at the top right and a long sweep along the bottom.
const CONTROL = [
  [0, -420], [330, -400], [560, -260], [520, -60], [660, 90],
  [560, 300], [300, 380], [40, 320], [-220, 420], [-520, 340],
  [-640, 120], [-520, -80], [-620, -300], [-330, -430],
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Sample the loop densely once; every later lookup is a table
// read indexed by arc length, never a spline evaluation.
export const TRACK = (() => {
  const pts = [];
  const n = CONTROL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i + n - 1) % n], p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n], p3 = CONTROL[(i + 2) % n];
    for (let j = 0; j < 40; j++) pts.push(catmull(p0, p1, p2, p3, j / 40));
  }
  const cum = [0];
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1], b = pts[i % pts.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return { pts, cum, length: cum[pts.length] };
})();

// Position, heading and curvature at arc length s (wraps).
export function trackAt(s) {
  const L = TRACK.length;
  s = ((s % L) + L) % L;
  let lo = 0, hi = TRACK.pts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (TRACK.cum[mid + 1] < s) lo = mid + 1; else hi = mid;
  }
  const i = lo, pts = TRACK.pts;
  const a = pts[i], b = pts[(i + 1) % pts.length];
  const seg = TRACK.cum[i + 1] - TRACK.cum[i] || 1;
  const t = (s - TRACK.cum[i]) / seg;
  const x = a[0] + (b[0] - a[0]) * t;
  const y = a[1] + (b[1] - a[1]) * t;
  const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const c = pts[(i + 6) % pts.length];
  const ahead = Math.atan2(c[1] - b[1], c[0] - b[0]);
  let turn = ahead - heading;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  return { x, y, heading, turn };
}

export function kartXY(kart) {
  const p = trackAt(kart.s);
  const nx = -Math.sin(p.heading), ny = Math.cos(p.heading);
  return {
    x: p.x + nx * kart.d,
    y: p.y + ny * kart.d,
    heading: p.heading + kart.yaw,
    turn: p.turn,
  };
}

// Deterministic scenery: trees, tyre stacks and picnic blankets
// scattered off the racing surface by a seeded generator, so
// every visit and every screenshot shows the same circuit.
export const SCENERY = (() => {
  let seed = 20261223;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const items = [];
  for (let i = 0; i < 150; i++) {
    const s = rand() * TRACK.length;
    const side = rand() < 0.5 ? -1 : 1;
    const d = side * (TRACK_HALF + 34 + rand() * 260);
    const p = trackAt(s);
    const x = p.x - Math.sin(p.heading) * d;
    const y = p.y + Math.cos(p.heading) * d;
    const kind = rand();
    items.push({
      x, y,
      kind: kind < 0.62 ? "tree" : kind < 0.82 ? "tyres" : "blanket",
      size: 0.8 + rand() * 0.9,
      hue: Math.floor(rand() * 360),
    });
  }
  return items;
})();

// Item boxes sit in two rows across the track at fixed points;
// boost pads reward the racing line on corner exits.
export const ITEM_BOXES = [];
for (const frac of [0.14, 0.38, 0.62, 0.86]) {
  for (const d of [-24, 0, 24]) {
    ITEM_BOXES.push({ s: frac * TRACK.length, d, taken: 0 });
  }
}
export const BOOST_PADS = [0.27, 0.52, 0.76, 0.97].map((frac) => ({
  s: frac * TRACK.length, d: 0,
}));

const RACERS = [
  ["You", "#e63b2e"], ["Pip", "#2e7de6"], ["Mabel", "#f2a007"],
  ["Otto", "#37b24d"], ["Zelda", "#9775fa"], ["Bram", "#15aabf"],
  ["Noor", "#e64980"], ["Felix", "#868e96"],
];

export function newRace() {
  const karts = RACERS.map(([name, color], i) => {
    const row = Math.floor(i / 2), col = i % 2;
    return {
      name, color, index: i,
      // Grid slots behind the start line, player in pole.
      s: -30 - row * 34,
      d: col === 0 ? -20 : 20,
      speed: 0, yaw: 0, drift: 0, boost: 0, spin: 0, star: 0,
      item: null, finished: 0, lap: 1, bestLap: 0, lapStart: 0,
      skill: i === 0 ? 1.015 : 0.90 + ((i * 37) % 10) / 110,
      wander: (i * 1.7) % (Math.PI * 2),
    };
  });
  for (const box of ITEM_BOXES) box.taken = 0;
  return {
    karts, player: karts[0], phase: "countdown", clock: 0,
    countdown: 3.999, bananas: [], shells: [], particles: [],
    message: "", messageUntil: 0, winner: null,
  };
}

const ITEMS = ["mushroom", "star", "banana", "shell"];
let itemSeed = 987654321;
function rollItem(position) {
  itemSeed = (itemSeed * 1103515245 + 12345) & 0x7fffffff;
  const r = itemSeed / 0x7fffffff;
  // Trailing karts draw stronger items, the leader gets defence.
  if (position <= 2) return r < 0.55 ? "banana" : "mushroom";
  if (position >= 6) return r < 0.45 ? "star" : r < 0.8 ? "mushroom" : "shell";
  return ITEMS[Math.floor(r * ITEMS.length)];
}

export function rankings(race) {
  return [...race.karts].sort((a, b) => {
    const fa = a.finished || Infinity, fb = b.finished || Infinity;
    if (fa !== fb) return fa - fb;
    return b.s - a.s;
  });
}

function useItem(race, kart) {
  if (!kart.item || kart.spin > 0) return;
  const item = kart.item;
  kart.item = null;
  if (item === "mushroom") kart.boost = Math.max(kart.boost, 1.1);
  if (item === "star") { kart.star = 4; kart.boost = Math.max(kart.boost, 2.2); }
  if (item === "banana") {
    race.bananas.push({ s: kart.s - 26, d: kart.d, owner: kart.index });
  }
  if (item === "shell") {
    race.shells.push({ s: kart.s + 30, d: kart.d, owner: kart.index, speed: kart.speed + 240 });
  }
  if (kart.index === 0) {
    race.message = { mushroom: "Mushroom boost!", star: "Star power!",
      banana: "Banana dropped", shell: "Shell away!" }[item];
    race.messageUntil = race.clock + 1.6;
  }
}

// Advance the race. input: {up, down, left, right, item} booleans.
export function stepRace(race, input, dt) {
  dt = Math.min(dt, 0.05);
  if (race.phase === "countdown") {
    race.countdown -= dt;
    if (race.countdown <= 0) {
      race.phase = "racing";
      race.message = "GO!";
      race.messageUntil = race.clock + 1;
      for (const k of race.karts) k.lapStart = 0;
    }
    return;
  }
  if (race.phase !== "racing") return;
  race.clock += dt;
  const order = rankings(race);
  const positionOf = new Map(order.map((k, i) => [k.index, i + 1]));

  for (const kart of race.karts) {
    const here = trackAt(kart.s);
    const offTrack = Math.abs(kart.d) > TRACK_HALF;
    let top = 305 * kart.skill;
    // Corners cap speed by curvature; the hairpin bites hardest.
    top *= 1 - Math.min(0.42, Math.abs(here.turn) * 1.15);
    if (offTrack) top *= 0.45;
    if (kart.boost > 0) { top += 150; kart.boost -= dt; }
    if (kart.star > 0) kart.star -= dt;

    if (kart.spin > 0) {
      kart.spin -= dt;
      kart.speed = Math.max(0, kart.speed - 420 * dt);
      kart.yaw += dt * 14;
    } else if (kart.index === 0) {
      const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const drifting = steer !== 0 && kart.speed > 190;
      kart.yaw += ((steer * (drifting ? 0.62 : 0.34)) - kart.yaw) * Math.min(1, dt * 9);
      kart.d += steer * (drifting ? 128 : 96) * dt * (kart.speed / 305);
      if (drifting) {
        kart.drift += dt;
        race.particles.push({ s: kart.s - 14, d: kart.d, life: 0.5, drift: kart.drift });
      } else if (kart.drift > 0.55) {
        kart.boost = Math.max(kart.boost, Math.min(1.2, kart.drift * 0.7));
        race.message = "Drift boost!";
        race.messageUntil = race.clock + 1.2;
        kart.drift = 0;
      } else kart.drift = 0;
      if (input.up) kart.speed += 235 * dt;
      else if (input.down) kart.speed -= 330 * dt;
      else kart.speed -= 60 * dt;
      if (input.item) useItem(race, kart);
    } else {
      // AI: chase a wandering line, brake for curvature, and
      // rubber-band gently so the pack stays a race, not a parade.
      const gap = race.player.s - kart.s;
      top *= 1 + Math.max(-0.045, Math.min(0.07, gap / 9000));
      kart.wander += dt * 0.55;
      const targetD = Math.sin(kart.wander + kart.index) * 26
        - here.turn * 150;
      kart.d += Math.max(-70 * dt, Math.min(70 * dt, (targetD - kart.d) * dt * 1.6));
      kart.yaw = Math.max(-0.4, Math.min(0.4, (targetD - kart.d) / 90));
      kart.speed += (kart.speed < top ? 215 : -300) * dt;
      if (kart.item && Math.random() < dt * 0.35) useItem(race, kart);
    }
    kart.speed = Math.max(0, Math.min(kart.speed, top + (kart.boost > 0 ? 60 : 0)));
    kart.d = Math.max(-TRACK_HALF - 52, Math.min(TRACK_HALF + 52, kart.d));
    const beforeLap = Math.floor(Math.max(0, kart.s) / TRACK.length);
    kart.s += kart.speed * dt;
    const afterLap = Math.floor(Math.max(0, kart.s) / TRACK.length);
    if (afterLap > beforeLap && kart.s > 0) {
      const lapTime = race.clock - kart.lapStart;
      if (!kart.bestLap || lapTime < kart.bestLap) kart.bestLap = lapTime;
      kart.lapStart = race.clock;
      kart.lap = afterLap + 1;
      if (kart.index === 0 && afterLap < LAPS) {
        race.message = afterLap === LAPS - 1 ? "Final lap!" : `Lap ${afterLap + 1}`;
        race.messageUntil = race.clock + 1.8;
      }
      if (afterLap >= LAPS && !kart.finished) {
        kart.finished = race.clock;
        if (!race.winner) race.winner = kart;
        if (kart.index === 0) {
          race.phase = "finished";
          race.message = "Finish!";
          race.messageUntil = race.clock + 3;
        }
      }
    }
    // Item boxes and boost pads, checked by wrapped distance.
    for (const box of ITEM_BOXES) {
      if (box.taken > race.clock) continue;
      let ds = Math.abs(((kart.s - box.s) % TRACK.length + TRACK.length * 1.5) % TRACK.length - TRACK.length / 2);
      if (ds < 20 && Math.abs(kart.d - box.d) < 22 && !kart.item) {
        kart.item = rollItem(positionOf.get(kart.index));
        box.taken = race.clock + 6;
        if (kart.index === 0) {
          race.message = `Got a ${kart.item}! Space to use`;
          race.messageUntil = race.clock + 1.6;
        }
      }
    }
    for (const pad of BOOST_PADS) {
      let ds = Math.abs(((kart.s - pad.s) % TRACK.length + TRACK.length * 1.5) % TRACK.length - TRACK.length / 2);
      if (ds < 22 && Math.abs(kart.d - pad.d) < 30) {
        kart.boost = Math.max(kart.boost, 0.85);
      }
    }
  }

  // Bananas and shells.
  race.bananas = race.bananas.filter((b) => {
    for (const kart of race.karts) {
      if (kart.index === b.owner || kart.star > 0 || kart.spin > 0) continue;
      let ds = Math.abs(((kart.s - b.s) % TRACK.length + TRACK.length * 1.5) % TRACK.length - TRACK.length / 2);
      if (ds < 17 && Math.abs(kart.d - b.d) < 18) {
        kart.spin = 1.15;
        if (kart.index === 0) { race.message = "Banana!"; race.messageUntil = race.clock + 1.4; }
        return false;
      }
    }
    return true;
  });
  race.shells = race.shells.filter((shell) => {
    shell.s += shell.speed * dt;
    for (const kart of race.karts) {
      if (kart.index === shell.owner || kart.star > 0 || kart.spin > 0) continue;
      const ds = kart.s - shell.s;
      if (ds > -16 && ds < 16 && Math.abs(kart.d - shell.d) < 20) {
        kart.spin = 1.3;
        if (kart.index === 0) { race.message = "Shelled!"; race.messageUntil = race.clock + 1.4; }
        return false;
      }
    }
    return shell.s < race.player.s + TRACK.length;
  });

  // Kart-to-kart bumps: the slower kart gets shoved sideways.
  for (let i = 0; i < race.karts.length; i++) {
    for (let j = i + 1; j < race.karts.length; j++) {
      const a = race.karts[i], b = race.karts[j];
      if (Math.abs(a.s - b.s) < 30 && Math.abs(a.d - b.d) < 24) {
        const push = (a.d < b.d ? -1 : 1) * 15 * dt;
        a.d += push; b.d -= push;
        const slow = a.speed < b.speed ? a : b;
        const fast = slow === a ? b : a;
        if (fast.star > 0 && slow.spin <= 0) slow.spin = 1.1;
        else slow.speed = Math.max(slow.speed, fast.speed * 0.82);
      }
    }
  }
  race.particles = race.particles.filter((p) => (p.life -= dt) > 0);
  if (race.karts.every((k) => k.finished)) race.phase = "finished";
}

// ---- SVG rendering -------------------------------------------------

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const f1 = (n) => Math.round(n * 10) / 10;

function trackPath() {
  return TRACK.pts.map((p, i) =>
    `${i === 0 ? "M" : "L"}${f1(p[0])} ${f1(p[1])}`).join("") + "Z";
}

function kartSvg(kart, scale = 1) {
  const { x, y, heading } = kartXY(kart);
  const deg = (heading * 180) / Math.PI + 90;
  const star = kart.star > 0
    ? `<circle r="30" fill="none" stroke="#ffd43b" stroke-width="4" stroke-dasharray="8 7" opacity="0.95"/>`
    : "";
  const flame = kart.boost > 0
    ? `<path d="M-7 20 L0 44 L7 20 Z" fill="#ff922b"/><path d="M-4 20 L0 34 L4 20 Z" fill="#ffe066"/>`
    : "";
  return `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(deg)}) scale(${scale})">
    <ellipse cx="3" cy="6" rx="19" ry="25" fill="#000" opacity="0.22"/>
    ${flame}
    <rect x="-19" y="-17" width="9" height="15" rx="3" fill="#212529"/>
    <rect x="10" y="-17" width="9" height="15" rx="3" fill="#212529"/>
    <rect x="-20" y="6" width="10" height="16" rx="3" fill="#212529"/>
    <rect x="10" y="6" width="10" height="16" rx="3" fill="#212529"/>
    <path d="M-14 18 L-11 -8 Q-10 -22 0 -24 Q10 -22 11 -8 L14 18 Q0 24 -14 18Z"
      fill="${kart.color}" stroke="#00000055" stroke-width="2"/>
    <rect x="-13" y="12" width="26" height="7" rx="3" fill="#343a40"/>
    <circle cx="0" cy="-4" r="9.5" fill="#ffe3c2"/>
    <path d="M-9.5 -4 A9.5 9.5 0 0 1 9.5 -4 L9.5 -7 A9.5 9.5 0 0 0 -9.5 -7Z" fill="${kart.color}"/>
    <rect x="-9" y="-13" width="18" height="5" rx="2.5" fill="#fff" opacity="0.85"/>
    <circle cx="-3.4" cy="-2" r="1.7" fill="#212529"/>
    <circle cx="3.4" cy="-2" r="1.7" fill="#212529"/>
    <path d="M-3 3 Q0 5.5 3 3" stroke="#212529" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    ${star}
  </g>`;
}

function scenerySvg(item) {
  const { x, y, size } = item;
  if (item.kind === "tree") {
    return `<g transform="translate(${f1(x)} ${f1(y)}) scale(${f1(size)})">
      <ellipse cx="4" cy="8" rx="24" ry="10" fill="#000" opacity="0.15"/>
      <rect x="-3" y="2" width="6" height="14" fill="#7a4a21"/>
      <circle cx="0" cy="-12" r="22" fill="hsl(${110 + (item.hue % 40)} 45% 34%)"/>
      <circle cx="-13" cy="-2" r="15" fill="hsl(${105 + (item.hue % 40)} 48% 40%)"/>
      <circle cx="13" cy="-3" r="15" fill="hsl(${115 + (item.hue % 40)} 42% 30%)"/>
      <circle cx="-6" cy="-16" r="3" fill="#e63b2e"/><circle cx="9" cy="-8" r="3" fill="#e63b2e"/>
    </g>`;
  }
  if (item.kind === "tyres") {
    return `<g transform="translate(${f1(x)} ${f1(y)}) scale(${f1(size)})">
      <circle r="15" fill="#343a40"/><circle r="15" fill="none" stroke="#e63b2e" stroke-width="5" stroke-dasharray="12 11"/>
      <circle r="7" fill="#868e96"/>
    </g>`;
  }
  return `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${item.hue % 60 - 30}) scale(${f1(size)})">
    <rect x="-30" y="-22" width="60" height="44" rx="4" fill="#fff"/>
    <path d="M-30 -8 H30 M-30 8 H30 M-15 -22 V22 M15 -22 V22" stroke="#e64980" stroke-width="7" opacity="0.65"/>
    <circle cx="-12" cy="-6" r="6" fill="#f2a007"/><rect x="4" y="2" width="14" height="10" rx="2" fill="#9775fa"/>
  </g>`;
}

function itemBoxSvg(box, clock) {
  if (box.taken > clock) return "";
  const p = trackAt(box.s);
  const x = p.x - Math.sin(p.heading) * box.d;
  const y = p.y + Math.cos(p.heading) * box.d;
  const bob = Math.sin(clock * 3 + box.s) * 3;
  return `<g transform="translate(${f1(x)} ${f1(y + bob)})">
    <rect x="-15" y="-15" width="30" height="30" rx="7" fill="#4dabf7" opacity="0.9"
      stroke="#d0ebff" stroke-width="3"/>
    <text y="8" text-anchor="middle" font-size="21" font-weight="bold" fill="#fff">?</text>
  </g>`;
}

function padSvg(pad) {
  const p = trackAt(pad.s);
  const deg = (p.heading * 180) / Math.PI + 90;
  return `<g transform="translate(${f1(p.x)} ${f1(p.y)}) rotate(${f1(deg)})">
    <rect x="-30" y="-20" width="60" height="40" rx="8" fill="#1864ab" opacity="0.85"/>
    <path d="M-18 10 L0 -12 L18 10 M-18 22 L0 0 L18 22" stroke="#74c0fc"
      stroke-width="7" fill="none" stroke-linecap="round"/>
  </g>`;
}

function bananaSvg(b) {
  const p = trackAt(b.s);
  const x = p.x - Math.sin(p.heading) * b.d;
  const y = p.y + Math.cos(p.heading) * b.d;
  return `<g transform="translate(${f1(x)} ${f1(y)})">
    <path d="M-13 -6 Q0 14 15 -8 Q4 2 -6 -2 Q-11 -4 -13 -6Z" fill="#ffd43b"
      stroke="#e8a100" stroke-width="2"/>
  </g>`;
}

function shellSvg(shell) {
  const p = trackAt(shell.s);
  const x = p.x - Math.sin(p.heading) * shell.d;
  const y = p.y + Math.cos(p.heading) * shell.d;
  return `<g transform="translate(${f1(x)} ${f1(y)})">
    <circle r="13" fill="#37b24d" stroke="#fff" stroke-width="3"/>
    <path d="M-13 0 H13 M0 -13 V13" stroke="#d3f9d8" stroke-width="3"/>
  </g>`;
}

const ITEM_LABEL = {
  mushroom: ["🍄", "Mushroom"], star: ["⭐", "Star"],
  banana: ["🍌", "Banana"], shell: ["🐚", "Shell"],
};

function fmtTime(t) {
  if (!t) return "--:--.-";
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

function hudSvg(race) {
  const order = rankings(race);
  const pos = order.findIndex((k) => k.index === 0) + 1;
  const lap = Math.min(LAPS, race.player.lap);
  const item = race.player.item
    ? `<text x="884" y="66" text-anchor="middle" font-size="34">${ITEM_LABEL[race.player.item][0]}</text>
       <text x="884" y="90" text-anchor="middle" font-size="13" fill="#fff">${ITEM_LABEL[race.player.item][1]} · Space</text>`
    : `<text x="884" y="74" text-anchor="middle" font-size="14" fill="#ced4da">no item</text>`;
  const rows = order.map((k, i) =>
    `<g transform="translate(18 ${118 + i * 24})">
       <rect width="148" height="20" rx="6" fill="#000" opacity="${k.index === 0 ? 0.72 : 0.45}"/>
       <circle cx="14" cy="10" r="7" fill="${k.color}"/>
       <text x="27" y="15" font-size="13" fill="#fff">${i + 1}. ${esc(k.name)}${k.finished ? " 🏁" : ""}</text>
     </g>`).join("");
  // Minimap: the whole loop scaled into the corner, dots per kart.
  const mm = (x, y) => [884 + x * 0.085, 452 + y * 0.085];
  const mmPath = TRACK.pts.filter((_, i) => i % 8 === 0)
    .map((p, i) => { const [x, y] = mm(p[0], p[1]); return `${i ? "L" : "M"}${f1(x)} ${f1(y)}`; })
    .join("") + "Z";
  const dots = race.karts.map((k) => {
    const { x, y } = kartXY(k);
    const [mx, my] = mm(x, y);
    return `<circle cx="${f1(mx)}" cy="${f1(my)}" r="${k.index === 0 ? 5 : 3.6}"
      fill="${k.color}" stroke="#fff" stroke-width="1.4"/>`;
  }).join("");
  const big = race.phase === "countdown"
    ? `<text x="480" y="300" text-anchor="middle" font-size="120" font-weight="bold"
         fill="#fff" stroke="#e63b2e" stroke-width="3">${Math.ceil(race.countdown)}</text>`
    : race.message && race.clock < race.messageUntil
      ? `<text x="480" y="150" text-anchor="middle" font-size="44" font-weight="bold"
           fill="#ffe066" stroke="#7a4a00" stroke-width="1.5">${esc(race.message)}</text>`
      : "";
  return `
  <rect x="14" y="14" width="196" height="88" rx="14" fill="#000" opacity="0.55"/>
  <text x="30" y="58" font-size="40" font-weight="bold" fill="#fff">${pos}<tspan font-size="20" fill="#ced4da"> / 8</tspan></text>
  <text x="30" y="88" font-size="17" fill="#ffe066">Lap ${lap} / ${LAPS}</text>
  <text x="196" y="88" text-anchor="end" font-size="15" fill="#ced4da">${fmtTime(race.clock)}</text>
  ${rows}
  <rect x="806" y="14" width="140" height="88" rx="14" fill="#000" opacity="0.55"/>
  ${item}
  <rect x="806" y="408" width="140" height="118" rx="14" fill="#000" opacity="0.5"/>
  <path d="${mmPath}" fill="none" stroke="#e9ecef" stroke-width="5" opacity="0.8"/>
  ${dots}
  <text x="30" y="522" font-size="15" fill="#fff" opacity="0.9">Arrows / WASD drive · Space item · drift through corners for boost</text>
  ${big}`;
}

function resultsSvg(race) {
  if (race.phase !== "finished") return "";
  const order = rankings(race);
  const pos = order.findIndex((k) => k.index === 0) + 1;
  const rows = order.map((k, i) =>
    `<g transform="translate(300 ${196 + i * 34})">
       <rect width="360" height="28" rx="8" fill="${k.index === 0 ? "#ffe066" : "#f1f3f5"}"/>
       <circle cx="22" cy="14" r="9" fill="${k.color}"/>
       <text x="42" y="20" font-size="17" fill="#212529">${i + 1}. ${esc(k.name)}</text>
       <text x="344" y="20" text-anchor="end" font-size="15" fill="#495057">${k.finished ? fmtTime(k.finished) : "racing…"}</text>
     </g>`).join("");
  return `<rect width="${VIEW_W}" height="${VIEW_H}" fill="#000" opacity="0.45"/>
  <rect x="270" y="92" width="420" height="392" rx="22" fill="#fff"/>
  <text x="480" y="140" text-anchor="middle" font-size="36" font-weight="bold" fill="#e63b2e">
    ${pos === 1 ? "🏆 You win the picnic!" : `You finished ${pos}${["st", "nd", "rd"][pos - 1] || "th"}`}</text>
  <text x="480" y="170" text-anchor="middle" font-size="16" fill="#868e96">
    Best lap ${fmtTime(race.player.bestLap)} · press Enter to race again</text>
  ${rows}`;
}

export function renderRace(race) {
  const player = kartXY(race.player);
  // Camera: player low in frame, world rotated so up is ahead.
  const camDeg = -(player.heading * 180) / Math.PI - 90;
  const path = trackPath();
  const start = trackAt(0);
  const startDeg = (start.heading * 180) / Math.PI + 90;
  const checkers = [];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 8; c++) {
      checkers.push(`<rect x="${-TRACK_HALF + c * (TRACK_HALF / 4)}" y="${r * 12 - 12}"
        width="${TRACK_HALF / 4}" height="12" fill="${(r + c) % 2 ? "#212529" : "#fff"}"/>`);
    }
  }
  const particles = race.particles.map((p) => {
    const at = trackAt(p.s);
    const x = at.x - Math.sin(at.heading) * p.d;
    const y = at.y + Math.cos(at.heading) * p.d;
    const color = p.drift > 1.1 ? "#ff922b" : p.drift > 0.55 ? "#4dabf7" : "#e9ecef";
    return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(6 + (0.5 - p.life) * 22)}"
      fill="${color}" opacity="${f1(p.life * 0.8)}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}"
    width="${VIEW_W}" height="${VIEW_H}" font-family="Verdana, sans-serif">
  <defs>
    <pattern id="grass" width="90" height="90" patternUnits="userSpaceOnUse">
      <rect width="90" height="90" fill="#69b455"/>
      <rect width="45" height="45" fill="#74bd5e"/>
      <rect x="45" y="45" width="45" height="45" fill="#74bd5e"/>
    </pattern>
  </defs>
  <rect width="${VIEW_W}" height="${VIEW_H}" fill="url(#grass)"/>
  <g transform="translate(480 360) rotate(${f1(camDeg)}) translate(${f1(-player.x)} ${f1(-player.y)})">
    <rect x="-1500" y="-1200" width="3000" height="2400" fill="url(#grass)"/>
    ${SCENERY.map(scenerySvg).join("")}
    <path d="${path}" fill="none" stroke="#e63b2e" stroke-width="${TRACK_HALF * 2 + 22}"
      stroke-dasharray="34 34"/>
    <path d="${path}" fill="none" stroke="#fff" stroke-width="${TRACK_HALF * 2 + 22}"
      stroke-dasharray="34 34" stroke-dashoffset="34"/>
    <path d="${path}" fill="none" stroke="#495057" stroke-width="${TRACK_HALF * 2}"/>
    <path d="${path}" fill="none" stroke="#f8f9fa" stroke-width="4" stroke-dasharray="26 30" opacity="0.75"/>
    <g transform="translate(${f1(start.x)} ${f1(start.y)}) rotate(${f1(startDeg)})">${checkers.join("")}</g>
    ${BOOST_PADS.map(padSvg).join("")}
    ${ITEM_BOXES.map((b) => itemBoxSvg(b, race.clock)).join("")}
    ${race.bananas.map(bananaSvg).join("")}
    ${race.shells.map(shellSvg).join("")}
    ${particles}
    ${[...race.karts].sort((a, b) => a.s - b.s).map((k) => kartSvg(k)).join("")}
  </g>
  <rect x="0" y="0" width="${VIEW_W}" height="64" fill="#000" opacity="0.18"/>
  <text x="480" y="42" text-anchor="middle" font-size="27" font-weight="bold" fill="#fff">
    🧺 Turbo Picnic Grand Prix</text>
  ${hudSvg(race)}
  ${resultsSvg(race)}
</svg>`;
}
