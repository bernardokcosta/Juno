import { useEffect, useRef } from 'react';
import type { JunoMove, JunoView } from '@juno/engine';
import { JUNO_ASSETS } from './junoAssets';
import { canAnimateJuno, junoEffectAnchors } from './junoEffectAnchors';
import { SMOKE_SPRITES, smokeCloud, smokeTrail, type SmokePuff } from './junoIntoxicatedTimeline';

interface Props {
  move: JunoMove | null;
  players: JunoView['players'];
  viewerId?: string;
  intoxication: JunoView['intoxication'];
  active: boolean;
}

const HAZE = Array.from({ length: 7 }, (_, i) => i);
const SMOKE = `url("${JUNO_ASSETS.smoke}")`;

function blow(root: HTMLElement, puffs: SmokePuff[], running: Set<() => void>) {
  const nodes = puffs.map(puff => {
    const node = document.createElement('i');
    node.className = 'juno-smoke';
    node.style.backgroundImage = SMOKE;
    node.style.width = node.style.height = `${puff.size}px`;
    node.style.left = node.style.top = `${-puff.size / 2}px`;
    node.style.backgroundPosition = `${puff.sprite / (SMOKE_SPRITES - 1) * 100}% 0`;
    root.append(node);
    const last = puff.path.length - 1;
    node.animate(puff.path.map(({ x, y, scale }, i) => ({
      transform: `translate3d(${x}px, ${y}px, 0) rotate(${puff.spin * i / last}deg) scale(${scale})`,
    })), { duration: puff.duration, delay: puff.delay, fill: 'both', easing: 'cubic-bezier(.25, .5, .5, 1)' });
    node.animate([
      { opacity: 0, offset: 0 },
      { opacity: puff.opacity, offset: .22 },
      { opacity: puff.opacity * .8, offset: .55 },
      { opacity: 0, offset: 1 },
    ], { duration: puff.duration, delay: puff.delay, fill: 'both' });
    return node;
  });
  const stop = () => {
    window.clearTimeout(timer);
    for (const node of nodes) node.remove();
    running.delete(stop);
  };
  const timer = window.setTimeout(stop, Math.max(...puffs.map(puff => puff.delay + puff.duration)));
  running.add(stop);
}

/** Smoke drifts from the pile to the next player; the haze stays while that player is numb. */
export function JunoIntoxicatedEffects(props: Props) {
  const { move, viewerId, intoxication, active } = props;
  const layer = useRef<HTMLDivElement>(null);
  const seen = useRef(move?.id);
  const latest = useRef(props);
  const running = useRef(new Set<() => void>());
  const id = move?.id;

  useEffect(() => { latest.current = props; }, [props]);
  useEffect(() => { new Image().src = JUNO_ASSETS.smoke; }, []);
  useEffect(() => {
    const effects = running.current;
    if (!active) for (const stop of [...effects]) stop();
    return () => { for (const stop of [...effects]) stop(); };
  }, [active]);

  // Like Alzheimer, never cancelled by the next move: the table does not pause for this card.
  useEffect(() => {
    if (!id || id === seen.current) return;
    seen.current = id;
    const { move: current, players, viewerId: self, intoxication: state, active: live } = latest.current;
    const root = layer.current;
    if (!live || !current || !root || !canAnimateJuno(root)) return;
    const played = current.type === 'play' && state?.id === id;
    const missed = current.type === 'intoxicated_miss';
    if (!played && !missed && !current.intoxicatedColor) return;

    try {
      const anchors = junoEffectAnchors(root, players, self, played ? state.targetUserId : current.userId);
      if (!anchors) return;
      const { person: hand, pile, table } = anchors;
      const size = hand.own
        ? Math.min(290, table.width * .42, Math.max(150, table.height * .36))
        : Math.min(190, table.width * .3, Math.max(100, table.height * .24));
      if (played) blow(root, smokeTrail(pile, hand, size), running.current);
      else if (missed) {
        blow(root, smokeCloud(hand, size * .8, 0, 8), running.current);
        if (hand.own) root.closest('.juno-match')?.querySelector('.juno-hand')?.animate([
          { translate: '0', rotate: '0deg' }, { translate: '-14px 3px', rotate: '-1.4deg' }, { translate: '11px 1px', rotate: '1.1deg' },
          { translate: '-6px 0', rotate: '-.5deg' }, { translate: '0', rotate: '0deg' },
        ], { duration: 620, easing: 'ease-in-out' });
      } else {
        const half = size * .35;
        blow(root, smokeCloud({ own: false, left: pile.x - half, right: pile.x + half, top: pile.y - half, bottom: pile.y + half }, size * .7, 0, 8), running.current);
      }
    } catch {
      // Decorative animation failure must never interrupt gameplay.
    }
  }, [id]);

  const numb = !!viewerId && intoxication?.targetUserId === viewerId;
  return <div className="juno-effects juno-intoxicated-effects" aria-hidden="true">
    <div className={`juno-intoxicated-haze${numb ? ' juno-haze-on' : ''}`}>{HAZE.map(i => <i key={i} className="juno-smoke" style={{ backgroundImage: SMOKE }} />)}</div>
    <div ref={layer} className="juno-intoxicated-smoke" />
  </div>;
}
