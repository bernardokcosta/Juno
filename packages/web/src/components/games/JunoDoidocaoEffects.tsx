import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { JUNO_DOIDOCAO_MS, type JunoMove, type JunoView } from '@juno/engine';
import { JUNO_ASSETS } from './junoAssets';
import { junoSeats } from './junoSeats';
import { DOIDOCAO_ARRIVAL_MS, DOIDOCAO_RUN_MS, doidocaoRoute, type DoidocaoPoint } from './junoDoidocaoTimeline';
import { layoutPixels } from '../../platform/interfaceScale';

interface Props {
  move: JunoMove | null;
  players: JunoView['players'];
  viewerId?: string;
  resolution: JunoView['doidocaoResolution'];
  active: boolean;
}

/** `ui/doidocao-run.webp`: 40 pickup frames followed by an eight-frame run cycle. */
const SHEET = { columns: 8, rows: 6, pickup: 40, run: 8, ratio: 228 / 360 };
/** Where the deck sits inside a frame, lying on the table and carried in the mouth. */
const DECK = { x: .793, restY: .837, carriedY: .62 };
/** Distance from the deck to the tail and to the ears, so edge seats keep the dog in view. */
const DOG = { reach: .56, height: .6 };
const RUN_FRAME_MS = 45;
const FADE_MS = 220;

function sheetFrames(): Keyframe[] {
  const total = DOIDOCAO_ARRIVAL_MS + FADE_MS;
  const position = (frame: number) =>
    `${(frame % SHEET.columns) / (SHEET.columns - 1) * 100}% ${Math.floor(frame / SHEET.columns) / (SHEET.rows - 1) * 100}%`;
  const frames: Keyframe[] = Array.from({ length: SHEET.pickup }, (_, i) => ({
    backgroundPosition: position(i), offset: i / SHEET.pickup * DOIDOCAO_RUN_MS / total, easing: 'step-end',
  }));
  for (let i = 0, at = DOIDOCAO_RUN_MS; at < total; i++, at += RUN_FRAME_MS) {
    frames.push({ backgroundPosition: position(SHEET.pickup + i % SHEET.run), offset: at / total, easing: 'step-end' });
  }
  frames.push({ backgroundPosition: frames[frames.length - 1]!.backgroundPosition, offset: 1 });
  return frames;
}

/** One dog per hand grabs the deck and runs it to the next player. Public seats only, no card data. */
export function JunoDoidocaoEffects(props: Props) {
  const { move, resolution, active } = props;
  const { t } = useTranslation('voice');
  const layer = useRef<HTMLDivElement>(null);
  const seen = useRef(move?.id);
  const latest = useRef(props);
  const stop = useRef<(() => void) | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const id = move?.id, resolutionId = resolution?.id;

  useEffect(() => { latest.current = props; }, [props]);
  // Keep the sheet warm: the pickup starts the instant the play is confirmed.
  useEffect(() => { new Image().src = JUNO_ASSETS.doidocaoRun; }, []);
  // A player leaving ends the pause early; the final hands are already on screen.
  useEffect(() => { if (!active || resolutionId !== id) stop.current?.(); }, [active, resolutionId, id]);

  useEffect(() => {
    if (!id || id === seen.current) return;
    seen.current = id;
    const current = latest.current;
    const passes = current.move?.handPasses;
    if (!current.active || current.move?.type !== 'play' || current.move.card?.face !== 'doidocao'
      || !passes?.length || current.resolution?.id !== id) return;
    const elapsed = Math.max(0, JUNO_DOIDOCAO_MS - current.resolution.remainingMs);
    if (elapsed > 1_500) return;

    const root = layer.current;
    const match = root?.closest('.juno-match');
    const animations: Animation[] = [];
    setBanner(id);
    const cleanup = () => {
      window.clearTimeout(timer);
      for (const animation of animations) animation.cancel();
      root?.replaceChildren();
      setBanner(previous => (previous === id ? null : previous));
      if (stop.current === cleanup) stop.current = null;
    };
    const timer = window.setTimeout(cleanup, JUNO_DOIDOCAO_MS - elapsed);
    stop.current = cleanup;
    if (!root || !match || typeof root.animate !== 'function'
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return cleanup;

    try {
      const box = root.getBoundingClientRect();
      if (!box.width || !box.height) return cleanup;
      const tableWidth = layoutPixels(box.width), tableHeight = layoutPixels(box.height);
      const width = Math.max(136, Math.min(270, tableWidth * .22, tableHeight * .44));
      const height = width * SHEET.ratio;

      const anchors = new Map<string, DoidocaoPoint>();
      for (const [position, person] of Object.entries(junoSeats(current.players, current.viewerId))) {
        if (!person) continue;
        const seat = match.querySelector(`[data-seat="${position}"]`);
        const cards = person.userId === current.viewerId
          ? match.querySelector('.juno-hand')
          : seat?.querySelector('.juno-opponent-cards, .juno-partner-hand');
        let rect = cards?.getBoundingClientRect();
        if (!rect?.width || !rect.height) rect = seat?.getBoundingClientRect();
        if (!rect?.width || !rect.height) continue;
        anchors.set(person.userId, {
          x: layoutPixels(rect.x + rect.width / 2 - box.x),
          y: layoutPixels(rect.y + rect.height / 2 - box.y),
        });
      }

      const center = { x: tableWidth / 2, y: tableHeight / 2 };
      const spin = sheetFrames();
      for (const pass of passes) {
        const origin = anchors.get(pass.fromUserId), destination = anchors.get(pass.toUserId);
        if (!origin || !destination) continue;
        const { facing } = doidocaoRoute(origin, destination, center);
        const visible = (point: DoidocaoPoint): DoidocaoPoint => ({
          x: facing === 1 ? Math.max(point.x, width * DOG.reach) : Math.min(point.x, tableWidth - width * DOG.reach),
          y: Math.min(Math.max(point.y, height * DOG.height), tableHeight - height * .1),
        });
        const from = visible(origin), to = visible(destination);
        const { path } = doidocaoRoute(from, to, center);
        const total = DOIDOCAO_ARRIVAL_MS + FADE_MS;
        const carriedDrop = height * (DECK.restY - DECK.carriedY);
        const at = (x: number, y: number) => `translate3d(${x}px, ${y}px, 0)`;

        const dog = document.createElement('span');
        dog.className = 'juno-doidocao-dog';
        dog.style.width = `${width}px`;
        dog.style.height = `${height}px`;
        dog.style.left = `${-width * (facing === 1 ? DECK.x : 1 - DECK.x)}px`;
        dog.style.top = `${-height * DECK.restY}px`;
        const sprite = document.createElement('i');
        sprite.className = 'juno-doidocao-sprite';
        sprite.style.backgroundImage = `url("${JUNO_ASSETS.doidocaoRun}")`;
        if (facing === -1) sprite.style.transform = 'scaleX(-1)';
        dog.append(sprite);
        root.append(dog);

        const travel: Keyframe[] = [{ transform: at(from.x, from.y), opacity: 1, offset: 0 }];
        path.forEach((point, i) => {
          const progress = i / (path.length - 1);
          travel.push({
            transform: at(point.x, point.y + carriedDrop * progress),
            opacity: 1,
            offset: (DOIDOCAO_RUN_MS + progress * (DOIDOCAO_ARRIVAL_MS - DOIDOCAO_RUN_MS)) / total,
          });
        });
        travel.push({ transform: at(to.x + facing * width * .16, to.y + carriedDrop), opacity: 0, offset: 1 });
        const timing: KeyframeAnimationOptions = { duration: total, delay: -elapsed, fill: 'both' };
        animations.push(dog.animate(travel, timing), sprite.animate(spin, timing));

        const landing = document.createElement('span');
        landing.className = 'juno-doidocao-landing';
        const size = height * .8;
        landing.style.width = landing.style.height = `${size}px`;
        landing.style.left = landing.style.top = `${-size / 2}px`;
        root.append(landing);
        animations.push(landing.animate(
          [
            { transform: `${at(destination.x, destination.y)} scale(.3)`, opacity: 0 },
            { transform: `${at(destination.x, destination.y)} scale(.9)`, opacity: .9, offset: .3 },
            { transform: `${at(destination.x, destination.y)} scale(1.5)`, opacity: 0 },
          ],
          { duration: 560, delay: DOIDOCAO_ARRIVAL_MS - 40 - elapsed, easing: 'ease-out', fill: 'both' },
        ));
      }
    } catch {
      // Decorative animation failure must never interrupt gameplay.
    }
    return cleanup;
  }, [id]);

  return (
    <>
      <div ref={layer} className="juno-effects juno-doidocao-effects" aria-hidden="true" />
      {banner && (
        <div key={banner} className="juno-doidocao-banner glass" role="status" aria-live="polite">
          <div className="juno-doidocao-banner-head">
            <img className="juno-doidocao-banner-icon" src={JUNO_ASSETS.doidocao} alt="" aria-hidden="true" draggable={false} />
            <strong>{t('juno.doidocao.banner')}</strong>
          </div>
          <span className="juno-doidocao-banner-copy">{t('juno.doidocao.passed')}</span>
        </div>
      )}
    </>
  );
}
