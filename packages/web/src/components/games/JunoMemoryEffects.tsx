import { useEffect, useRef } from 'react';
import type { JunoMove, JunoView } from '@juno/engine';
import { JUNO_ASSETS } from './junoAssets';
import { canAnimateJuno, junoEffectAnchors, type JunoEffectAnchors } from './junoEffectAnchors';
import { MEMORY_FADE_MS, MEMORY_KEEPSAKES, MEMORY_WALK_SHEET, memoryKeepsakes, memoryThoughts, memoryWalk, memoryWalkFrames } from './junoMemoryTimeline';

interface Props {
  move: JunoMove | null;
  players: JunoView['players'];
  viewerId?: string;
  curse: JunoView['memoryCurse'];
  active: boolean;
  /** Whether this round has the card at all. */
  enabled: boolean;
}

const DRIFTING = [0, 1, 2, 3, 4, 5];

/** A thought reaches the next player and their memories (the pictures of the card) slip away. */
function forget(root: HTMLElement, { hand, pile, table }: JunoEffectAnchors): () => void {
  const size = hand.own ? Math.min(96, Math.max(58, table.height * .13)) : Math.min(66, Math.max(40, table.height * .09));
  const nodes: HTMLElement[] = [];
  let end = 0;
  const add = (className: string, width: number, height = width) => {
    const node = document.createElement('span');
    node.className = className;
    node.style.width = `${width}px`;
    node.style.height = `${height}px`;
    node.style.left = `${-width / 2}px`;
    node.style.top = `${-height / 2}px`;
    root.append(node);
    nodes.push(node);
    return node;
  };
  for (const { x, y, size: width, delay } of memoryThoughts(pile, hand, size)) {
    const at = `translate3d(${x}px, ${y}px, 0)`;
    add('juno-memory-thought', width).animate([
      { transform: `${at} scale(0)`, opacity: 0, easing: 'cubic-bezier(.3, 1.6, .5, 1)' },
      { transform: `${at} scale(1)`, opacity: 1, offset: .3 },
      { transform: `${at} scale(1)`, opacity: 1, offset: .65 },
      { transform: `${at} scale(1.5)`, opacity: 0 },
    ], { duration: 900, delay, fill: 'both' });
  }
  for (const item of memoryKeepsakes(hand, table, size)) {
    const { sprite, size: width, delay, duration, tilt, from, hover, to } = item;
    const node = add(sprite === null ? 'juno-memory-question' : 'juno-memory-keepsake', width, sprite === null ? width : width * 136 / 152);
    if (sprite === null) { node.textContent = '?'; node.style.fontSize = `${width}px`; }
    else {
      node.style.backgroundImage = `url("${JUNO_ASSETS.memoryKeepsakes}")`;
      node.style.backgroundPosition = `${sprite / (MEMORY_KEEPSAKES - 1) * 100}% 0`;
    }
    const at = (x: number, y: number, turn: number, scale: number) => `translate3d(${x}px, ${y}px, 0) rotate(${turn}deg) scale(${scale})`;
    node.animate([
      { transform: at(from.x, from.y, tilt * -2, .2), opacity: 0, filter: 'grayscale(0) blur(0)', easing: 'cubic-bezier(.2, 1.3, .4, 1)' },
      { transform: at(hover.x, hover.y, tilt, 1), opacity: 1, filter: 'grayscale(0) blur(0)', offset: .28, easing: 'ease-in-out' },
      { transform: at(hover.x, hover.y - 5, tilt * .6, 1), opacity: 1, filter: 'grayscale(.25) blur(0)', offset: .58, easing: 'ease-in' },
      { transform: at(to.x, to.y, tilt * 1.7, 1.18), opacity: 0, filter: 'grayscale(1) blur(9px)' },
    ], { duration, delay, fill: 'both' });
    end = Math.max(end, delay + duration);
  }
  const stop = () => {
    window.clearTimeout(timer);
    for (const node of nodes) node.remove();
  };
  const timer = window.setTimeout(stop, end);
  return stop;
}

/** The forgetful guy strolls over the cursed hand. Public seats only, no card data. */
export function JunoMemoryEffects(props: Props) {
  const { move, viewerId, curse, active, enabled } = props;
  const layer = useRef<HTMLDivElement>(null);
  const seen = useRef(move?.id);
  const latest = useRef(props);
  const walker = useRef<{ targetUserId: string; stop: (fade?: boolean) => void } | null>(null);
  const memories = useRef<(() => void) | null>(null);
  const id = move?.id, curseId = curse?.id;

  useEffect(() => { latest.current = props; }, [props]);
  // Keep the sheet warm: he shows up the instant the play is confirmed.
  useEffect(() => { if (enabled) for (const url of [JUNO_ASSETS.memoryWalk, JUNO_ASSETS.memoryKeepsakes]) new Image().src = url; }, [enabled]);
  useEffect(() => () => { walker.current?.stop(); memories.current?.(); }, []);
  useEffect(() => { if (!active) { walker.current?.stop(); memories.current?.(); } }, [active]);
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
    memories.current?.();
    const root = layer.current;
    if (!root || !canAnimateJuno(root)) return;

    try {
      const anchors = junoEffectAnchors(root, current.players, current.viewerId, targetUserId);
      if (!anchors) return;
      memories.current = forget(root, anchors);
      const { left, right, bottom, own } = anchors.hand, { width: tableWidth, height: tableHeight } = anchors.table;
      const body = own
        ? Math.min(160, Math.max(92, tableHeight * .2))
        : Math.min(116, Math.max(68, tableHeight * .15));
      const height = body / MEMORY_WALK_SHEET.body, width = height / MEMORY_WALK_SHEET.ratio;
      const walk = memoryWalk({ x: (left + right) / 2, width: right - left }, body, tableWidth);
      const feet = Math.min(Math.max(bottom, height), tableHeight - 2);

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

  const blind = !!viewerId && curse?.targetUserId === viewerId;
  return <div className="juno-effects juno-memory-effects" aria-hidden="true">
    <div className={`juno-memory-drift${blind ? ' juno-haze-on' : ''}`}>{DRIFTING.map(i => <i key={i} className="juno-memory-question">?</i>)}</div>
    <div ref={layer} className="juno-memory-stage" />
  </div>;
}
