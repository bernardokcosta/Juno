import { describe, expect, it } from 'vitest';
import {
  MEMORY_KEEPSAKES, MEMORY_PAUSE_MS, MEMORY_WALK_FRAME_MS, MEMORY_WALK_SHEET, memoryKeepsakes, memoryThoughts, memoryWalk, memoryWalkFrames,
} from './junoMemoryTimeline';
import { JUNO_ASSETS } from './junoAssets';

describe('Memory walker', () => {
  it('crosses the cursed hand with the stop in its middle', () => {
    const walk = memoryWalk({ x: 640, width: 480 }, 150, 1280);
    expect(walk).toMatchObject({ from: 400, stop: 640, to: 880 });
    expect(walk.leaveMs - walk.arriveMs).toBe(MEMORY_PAUSE_MS);
    expect(walk.totalMs - walk.leaveMs).toBeCloseTo(walk.arriveMs);
  });

  it('stays inside the table and ends in time for any hand', () => {
    for (const tableWidth of [320, 390, 1280, 2560]) {
      for (const x of [0, 40, tableWidth / 2, tableWidth]) {
        for (const width of [20, 90, 700, 2400]) {
          const walk = memoryWalk({ x, width }, 110, tableWidth);
          expect(walk.from).toBeGreaterThan(0);
          expect(walk.to).toBeLessThan(tableWidth);
          expect(walk.from).toBeLessThanOrEqual(walk.stop);
          expect(walk.stop).toBeLessThanOrEqual(walk.to);
          expect(walk.totalMs).toBeLessThan(6_000);
        }
      }
    }
  });

  it('walks, forgets, then walks again using every pose of the sheet', () => {
    const walk = memoryWalk({ x: 640, width: 600 }, 150, 1280), frames = memoryWalkFrames(walk);
    const { walk: cycle, pause, columns, rows } = MEMORY_WALK_SHEET;
    expect(cycle + pause).toBe(columns * rows);
    expect(new Set(frames.map(({ frame }) => frame)).size).toBe(columns * rows);
    expect(frames[0]).toEqual({ at: 0, frame: 0 });
    expect(frames.find(({ at }) => at === walk.arriveMs)?.frame).toBe(cycle);
    expect(frames.find(({ at }) => at === walk.leaveMs)?.frame).toBe(0);
    frames.forEach(({ at }, i) => { if (i) expect(at).toBeGreaterThan(frames[i - 1]!.at); });
    expect(walk.totalMs - frames[frames.length - 1]!.at).toBeLessThanOrEqual(MEMORY_WALK_FRAME_MS);
    expect(JUNO_ASSETS.memoryWalk).toBe('./games/juno/ui/memory-walk.webp');
  });
});

describe('Lost memories', () => {
  const table = { width: 1000, height: 640 };
  const own = { own: true, left: 180, right: 840, top: 480, bottom: 610 };
  const top = { own: false, left: 520, right: 590, top: 20, bottom: 60 };
  const left = { own: false, left: 40, right: 130, top: 300, bottom: 390 };

  it('shows each picture of the card once and stays inside the table', () => {
    for (const hand of [own, top, left]) {
      const items = memoryKeepsakes(hand, table, 80);
      expect(items.flatMap(({ sprite }) => sprite ?? []).sort()).toEqual(Array.from({ length: MEMORY_KEEPSAKES }, (_, i) => i));
      for (const { from, hover, to, delay, duration } of items) {
        for (const { x, y } of [from, hover, to]) {
          expect(x).toBeGreaterThan(0);
          expect(x).toBeLessThan(table.width);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(table.height);
        }
        expect(delay + duration).toBeLessThan(4_000);
      }
    }
  });

  it('drifts from every seat towards the middle of the table', () => {
    for (const { from, hover } of memoryKeepsakes(own, table, 80)) expect(hover.y).toBeLessThan(from.y);
    for (const { from, hover } of memoryKeepsakes(top, table, 50)) expect(hover.y).toBeGreaterThan(from.y);
    for (const { from, hover } of memoryKeepsakes(left, table, 50)) expect(hover.x).toBeGreaterThan(from.x);
  });

  it('grows the thought on its way to the player', () => {
    const thoughts = memoryThoughts({ x: 500, y: 200 }, own, 80);
    thoughts.forEach(({ size, y }, i) => {
      if (!i) return;
      expect(size).toBeGreaterThan(thoughts[i - 1]!.size);
      expect(y).toBeGreaterThan(thoughts[i - 1]!.y);
    });
  });
});
