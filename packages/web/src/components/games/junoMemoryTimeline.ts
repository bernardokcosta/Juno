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
