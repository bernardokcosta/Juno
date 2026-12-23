import { junoScatter, type JunoHandAnchor, type JunoPoint } from './junoEffectAnchors';

/** `ui/memory-walk.webp`: a 16-frame walk cycle held in place, then 32 frames of forgetting where he was going. */
export const MEMORY_WALK_SHEET = { columns: 8, rows: 6, walk: 16, pause: 32, ratio: 616 / 400, feetY: 608 / 616, body: 466 / 616 };
export const MEMORY_WALK_FRAME_MS = 28;
export const MEMORY_PAUSE_MS = MEMORY_WALK_SHEET.pause * 70;
export const MEMORY_FADE_MS = 200;
/** The supplied art advances 16.5 px per frame with a 466 px tall body, so the feet never slide. */
const BODIES_PER_MS = 16.5 / 466 / MEMORY_WALK_FRAME_MS;

export interface MemoryWalk {
  from: number;
  stop: number;
  to: number;
  arriveMs: number;
  leaveMs: number;
  totalMs: number;
}

/** Crosses the cursed hand from left to right with a confused stop in the middle, always inside the table. */
export function memoryWalk(hand: { x: number; width: number }, body: number, tableWidth: number): MemoryWalk {
  const margin = Math.min(body * .42, tableWidth / 2);
  const inside = (x: number) => Math.min(Math.max(x, margin), tableWidth - margin);
  const reach = Math.min(Math.max(hand.width / 2, body * 1.1), body * 2);
  const stop = inside(hand.x), from = inside(stop - reach), to = inside(stop + reach);
  const time = (distance: number) => Math.max(MEMORY_FADE_MS, distance / (body * BODIES_PER_MS));
  const arriveMs = time(stop - from), leaveMs = arriveMs + MEMORY_PAUSE_MS;
  return { from, stop, to, arriveMs, leaveMs, totalMs: leaveMs + time(to - stop) };
}

/** Which sheet frame shows at each moment of the walk. */
export function memoryWalkFrames({ arriveMs, leaveMs, totalMs }: MemoryWalk): { at: number; frame: number }[] {
  const { walk, pause } = MEMORY_WALK_SHEET;
  const frames: { at: number; frame: number }[] = [];
  const stroll = (start: number, end: number) => {
    for (let i = 0; start + i * MEMORY_WALK_FRAME_MS < end; i++) frames.push({ at: start + i * MEMORY_WALK_FRAME_MS, frame: i % walk });
  };
  stroll(0, arriveMs);
  for (let i = 0; i < pause; i++) frames.push({ at: arriveMs + i * MEMORY_PAUSE_MS / pause, frame: walk + i });
  stroll(leaveMs, totalMs);
  return frames;
}

/** `ui/memory-keepsakes.webp`: cat, mountains, coffee and calendar, cut from the card art. */
export const MEMORY_KEEPSAKES = 4;
const LOOSE_THOUGHTS = 6;

export interface MemoryKeepsake {
  /** Sheet index, or null for a loose question mark. */
  sprite: number | null;
  size: number;
  delay: number;
  duration: number;
  tilt: number;
  from: JunoPoint;
  hover: JunoPoint;
  to: JunoPoint;
}

/** Memories slip out of the cursed hand towards the middle of the table, hang there, then fade away. */
export function memoryKeepsakes(hand: JunoHandAnchor, table: { width: number; height: number }, size: number): MemoryKeepsake[] {
  const center = { x: (hand.left + hand.right) / 2, y: (hand.top + hand.bottom) / 2 };
  const toX = hand.own ? 0 : table.width / 2 - center.x, toY = hand.own ? -1 : table.height / 2 - center.y;
  const length = Math.hypot(toX, toY) || 1, ux = toX / length, uy = toY / length;
  const spread = Math.max(size * 3.4, Math.min(hand.right - hand.left, size * 7));
  const count = MEMORY_KEEPSAKES + LOOSE_THOUGHTS;
  const inside = ({ x, y }: JunoPoint): JunoPoint => ({
    x: Math.min(Math.max(x, size * .6), table.width - size * .6),
    y: Math.min(Math.max(y, size * .6), table.height - size * .6),
  });
  return Array.from({ length: count }, (_, i) => {
    // Pictures take the even slots in the middle, question marks fill the gaps around them.
    const picture = i < MEMORY_KEEPSAKES;
    const lane = picture ? (i + .5) / MEMORY_KEEPSAKES - .5 : (i - MEMORY_KEEPSAKES) / (LOOSE_THOUGHTS - 1) - .5;
    const across = lane * spread, reach = size * (picture ? 1.75 + (i % 2) * .5 : 1.3 + junoScatter(i, 1) * 1.7);
    const at = (side: number, out: number) => inside({ x: center.x - uy * side + ux * out, y: center.y + ux * side + uy * out });
    return {
      sprite: picture ? i : null,
      size: size * (picture ? 1 : .42 + junoScatter(i, 2) * .2),
      delay: 260 + (picture ? [1, 0, 3, 2][i]! * 130 : junoScatter(i, 3) * 620),
      duration: 2_300 + junoScatter(i, 4) * 400,
      tilt: (junoScatter(i, 5) - .5) * 34,
      from: at(across * .7, 0),
      hover: at(across, reach),
      to: at(across * 1.12, reach + size * .9),
    };
  });
}

/** The three-dot trail of a thought bubble, growing from the pile to the forgetful player. */
export function memoryThoughts(pile: JunoPoint, hand: JunoHandAnchor, size: number): (JunoPoint & { size: number; delay: number })[] {
  const target = { x: (hand.left + hand.right) / 2, y: (hand.top + hand.bottom) / 2 };
  return Array.from({ length: 6 }, (_, i) => {
    const t = (i + 1) / 7;
    return {
      x: pile.x + (target.x - pile.x) * t + Math.sin(t * Math.PI) * size * .5 * (i % 2 ? 1 : -1) * .4,
      y: pile.y + (target.y - pile.y) * t,
      size: size * (.16 + t * .36),
      delay: i * 70,
    };
  });
}
