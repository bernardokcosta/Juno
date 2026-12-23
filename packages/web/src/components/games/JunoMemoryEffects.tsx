import { useEffect, useRef } from 'react';
import type { JunoMove, JunoView } from '@juno/engine';
import { JUNO_ASSETS } from './junoAssets';
import { junoSeats } from './junoSeats';
import { MEMORY_FADE_MS, MEMORY_WALK_SHEET, memoryWalk, memoryWalkFrames } from './junoMemoryTimeline';
import { layoutPixels } from '../../platform/interfaceScale';

interface Props {
  move: JunoMove | null;
  players: JunoView['players'];
  viewerId?: string;
  curse: JunoView['memoryCurse'];
  active: boolean;
}

/** The forgetful guy strolls over the cursed hand. Public seats only, no card data. */
export function JunoMemoryEffects(props: Props) {
  const { move, viewerId, curse, active } = props;
  const layer = useRef<HTMLDivElement>(null);
  const seen = useRef(move?.id);
  const latest = useRef(props);
  const walker = useRef<{ targetUserId: string; stop: (fade?: boolean) => void } | null>(null);
  const id = move?.id, curseId = curse?.id;

  useEffect(() => { latest.current = props; }, [props]);
  // Keep the sheet warm: he shows up the instant the play is confirmed.
  useEffect(() => { new Image().src = JUNO_ASSETS.memoryWalk; }, []);
  useEffect(() => () => walker.current?.stop(), []);
  useEffect(() => { if (!active) walker.current?.stop(); }, [active]);
  // The viewer's cards are readable again, so nobody may stand on them. Other seats let him finish.
  useEffect(() => { if (!curseId && walker.current?.targetUserId === viewerId) walker.current?.stop(true); }, [curseId, viewerId]);

  // Deliberately not cancelled by the next move: the table does not pause for this card.
  useEffect(() => {
    if (!id || id === seen.current) return;
    seen.current = id;
    const current = latest.current, targetUserId = current.curse?.targetUserId;
    if (!current.active || current.move?.type !== 'play' || current.move.card?.face !== 'memory'
      || !targetUserId || current.curse?.id !== id) return;
    walker.current?.stop();
    const root = layer.current, match = root?.closest('.juno-match');
    if (!root || !match || typeof root.animate !== 'function'
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    try {
      const box = root.getBoundingClientRect();
      const position = Object.entries(junoSeats(current.players, current.viewerId)).find(([, person]) => person?.userId === targetUserId)?.[0];
      const seat = match.querySelector(`[data-seat="${position}"]`);
      const own = targetUserId === current.viewerId;
      const hand = own ? match.querySelector('.juno-hand') : seat?.querySelector('.juno-opponent-cards, .juno-partner-hand');
      let rect = hand?.getBoundingClientRect();
      if (!rect?.width || !rect.height) rect = seat?.getBoundingClientRect();
      if (!box.width || !box.height || !rect?.width) return;
      let { left, right, bottom } = rect;
      const cards = own ? match.querySelectorAll('.juno-hand-card') : [];
      if (cards.length) {
        // The tray spans the whole table; he only crosses the part that has cards on screen.
        const first = cards[0]!.getBoundingClientRect(), last = cards[cards.length - 1]!.getBoundingClientRect();
        left = Math.max(left, Math.min(first.left, last.left));
        right = Math.min(right, Math.max(first.right, last.right));
        bottom = first.bottom;
      }

      const tableWidth = layoutPixels(box.width), tableHeight = layoutPixels(box.height);
      const body = own
        ? Math.min(160, Math.max(92, tableHeight * .2))
        : Math.min(116, Math.max(68, tableHeight * .15));
      const height = body / MEMORY_WALK_SHEET.body, width = height / MEMORY_WALK_SHEET.ratio;
      const walk = memoryWalk({ x: layoutPixels((left + right) / 2 - box.x), width: layoutPixels(right - left) }, body, tableWidth);
      const feet = Math.min(Math.max(layoutPixels(bottom - box.y), height), tableHeight - 2);

      const node = document.createElement('span');
      node.className = 'juno-memory-walker';
      node.style.width = `${width}px`;
      node.style.height = `${height}px`;
      node.style.left = `${-width / 2}px`;
      node.style.top = `${feet - height * MEMORY_WALK_SHEET.feetY}px`;
      const sprite = document.createElement('i');
      sprite.style.backgroundImage = `url("${JUNO_ASSETS.memoryWalk}")`;
      node.append(sprite);
      root.append(node);

      const at = (x: number) => `translate3d(${x}px, 0, 0)`;
      const { columns, rows } = MEMORY_WALK_SHEET;
      const poses: Keyframe[] = memoryWalkFrames(walk).map(({ at: time, frame }) => ({
        backgroundPosition: `${(frame % columns) / (columns - 1) * 100}% ${Math.floor(frame / columns) / (rows - 1) * 100}%`,
        offset: time / walk.totalMs, easing: 'step-end',
      }));
      poses.push({ backgroundPosition: poses[poses.length - 1]!.backgroundPosition, offset: 1 });
      const timing: KeyframeAnimationOptions = { duration: walk.totalMs, fill: 'both' };
      const animations = [
        node.animate([
          { transform: at(walk.from), offset: 0 },
          { transform: at(walk.stop), offset: walk.arriveMs / walk.totalMs },
          { transform: at(walk.stop), offset: walk.leaveMs / walk.totalMs },
          { transform: at(walk.to), offset: 1 },
        ], timing),
        node.animate([
          { opacity: 0, offset: 0 },
          { opacity: 1, offset: MEMORY_FADE_MS / walk.totalMs },
          { opacity: 1, offset: 1 - MEMORY_FADE_MS / walk.totalMs },
          { opacity: 0, offset: 1 },
        ], timing),
        sprite.animate(poses, timing),
      ];

      const remove = () => {
        window.clearTimeout(timer);
        for (const animation of animations) animation.cancel();
        node.remove();
        if (walker.current === entry) walker.current = null;
      };
      let timer = window.setTimeout(remove, walk.totalMs);
      const entry = {
        targetUserId,
        stop: (fade?: boolean) => {
          if (!fade) { remove(); return; }
          window.clearTimeout(timer);
          animations.push(sprite.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MEMORY_FADE_MS, fill: 'both' }));
          timer = window.setTimeout(remove, MEMORY_FADE_MS);
        },
      };
      walker.current = entry;
    } catch {
      // Decorative animation failure must never interrupt gameplay.
    }
  }, [id]);

  return <div ref={layer} className="juno-effects juno-memory-effects" aria-hidden="true" />;
}
