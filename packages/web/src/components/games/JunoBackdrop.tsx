import { memo, useEffect, useRef } from 'react';
import type { JunoColor } from '@juno/engine';
import './junoBackdrop.css';

interface JunoBackdropProps {
  activeColor?: JunoColor | null;
  variant?: 'table' | 'lobby';
  reducedMotionOverride?: boolean;
  /** Off screen inside Veyvox, where the page itself still counts as visible. */
  paused?: boolean;
}

interface Star {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  baseAlpha: number;
  twinkleSpeed: number;
  twinklePhase: number;
  color: string;
  tintIndex: number;
  layer: 0 | 1 | 2;
}

interface SparkleStar {
  x: number;
  y: number;
  size: number;
  vx: number;
  vy: number;
  phase: number;
  speed: number;
  tint: string;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  life: number;
  maxLife: number;
  tint: string;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const ACTIVE_COLOR_RGB: Record<JunoColor, Rgb> = {
  coral: { r: 255, g: 49, b: 94 },
  amber: { r: 255, g: 206, b: 41 },
  mint: { r: 49, g: 228, b: 60 },
  sky: { r: 18, g: 151, b: 255 },
};

const NEUTRAL_RGB: Rgb = { r: 108, g: 92, b: 238 };

const STAR_TINTS = ['#ffffff', '#dceaff', '#e9dcff', '#fff4d6', '#c5e8ff'] as const;
const SPARKLE_TINTS = ['#ffffff', '#d8ecff', '#f3e4ff', '#fff3c4'] as const;

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createRadialSprite(
  size: number,
  stops: ReadonlyArray<readonly [number, string]>,
): HTMLCanvasElement | null {
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return null;
  const half = size * 0.5;
  const grad = octx.createRadialGradient(half, half, 0, half, half, half);
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i]!;
    grad.addColorStop(stop[0], stop[1]);
  }
  octx.fillStyle = grad;
  octx.fillRect(0, 0, size, size);
  return off;
}

function buildStars(count: number, rand: () => number): Star[] {
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    const roll = rand();
    const layer: 0 | 1 | 2 = roll < 0.56 ? 0 : roll < 0.88 ? 1 : 2;
    const speedScale = layer === 0 ? 0.0045 : layer === 1 ? 0.01 : 0.018;
    const angle = -0.35 + (rand() - 0.5) * 0.25;
    const tintIndex = Math.floor(rand() * STAR_TINTS.length);
    stars.push({
      x: rand(),
      y: rand(),
      radius: layer === 0 ? 0.55 + rand() * 0.55 : layer === 1 ? 0.95 + rand() * 0.7 : 1.45 + rand() * 0.95,
      vx: Math.cos(angle) * speedScale * (0.7 + rand() * 0.6),
      vy: Math.sin(angle) * speedScale * (0.7 + rand() * 0.6),
      baseAlpha: layer === 0 ? 0.26 + rand() * 0.34 : layer === 1 ? 0.44 + rand() * 0.38 : 0.64 + rand() * 0.32,
      twinkleSpeed: 0.7 + rand() * 1.9,
      twinklePhase: rand() * Math.PI * 2,
      color: STAR_TINTS[tintIndex] ?? '#ffffff',
      tintIndex,
      layer,
    });
  }
  return stars;
}

function buildSparkles(count: number, rand: () => number): SparkleStar[] {
  const sparkles: SparkleStar[] = [];
  for (let i = 0; i < count; i++) {
    sparkles.push({
      x: 0.06 + rand() * 0.88,
      y: 0.06 + rand() * 0.88,
      size: 6.5 + rand() * 6.5,
      vx: 0.004 + rand() * 0.005,
      vy: -0.0018 + (rand() - 0.5) * 0.0022,
      phase: rand() * Math.PI * 2,
      speed: 0.9 + rand() * 1.1,
      tint: SPARKLE_TINTS[Math.floor(rand() * SPARKLE_TINTS.length)] ?? '#ffffff',
    });
  }
  return sparkles;
}

function wrap01(v: number): number {
  const m = v % 1;
  return m < 0 ? m + 1 : m;
}

function drawFourPointSparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  alpha: number,
  tint: string,
  glowSprite: HTMLCanvasElement | null,
): void {
  ctx.globalAlpha = alpha;

  const glowR = size * 1.25;
  if (glowSprite) {
    ctx.drawImage(glowSprite, x - glowR, y - glowR, glowR * 2, glowR * 2);
  }

  ctx.fillStyle = tint;
  ctx.beginPath();
  const inner = size * 0.12;
  ctx.moveTo(x, y - size);
  ctx.quadraticCurveTo(x + inner, y - inner, x + size, y);
  ctx.quadraticCurveTo(x + inner, y + inner, x, y + size);
  ctx.quadraticCurveTo(x - inner, y + inner, x - size, y);
  ctx.quadraticCurveTo(x - inner, y - inner, x, y - size);
  ctx.closePath();
  ctx.fill();
}

interface CornerArcSpec {
  color: JunoColor;
  cx: number;
  cy: number;
  startAngle: number;
  endAngle: number;
  mainStroke: string;
  glowStroke: string;
}

interface CornerArcLayout {
  rx: number;
  ry: number;
  lineWidth: number;
  corners: CornerArcSpec[];
}

function buildCornerArcLayout(width: number, height: number, isCompact: boolean): CornerArcLayout {
  const minDim = Math.min(width, height);
  const rx = Math.max(width * 0.26, minDim * (isCompact ? 0.34 : 0.32));
  const ry = Math.max(height * 0.24, minDim * (isCompact ? 0.3 : 0.32));
  const lineWidth = Math.max(12, Math.min(34, minDim * (isCompact ? 0.042 : 0.046)));

  return {
    rx,
    ry,
    lineWidth,
    corners: [
      {
        color: 'coral',
        cx: -rx * 0.18,
        cy: -ry * 0.18,
        startAngle: 0,
        endAngle: Math.PI * 0.5,
        mainStroke: '#ff2f5e',
        glowStroke: 'rgba(255, 47, 94, 0.45)',
      },
      {
        color: 'amber',
        cx: width + rx * 0.18,
        cy: -ry * 0.18,
        startAngle: Math.PI * 0.5,
        endAngle: Math.PI,
        mainStroke: '#ffc41e',
        glowStroke: 'rgba(255, 196, 30, 0.42)',
      },
      {
        color: 'mint',
        cx: -rx * 0.18,
        cy: height + ry * 0.18,
        startAngle: Math.PI * 1.5,
        endAngle: Math.PI * 2,
        mainStroke: '#24dd3a',
        glowStroke: 'rgba(36, 221, 58, 0.42)',
      },
      {
        color: 'sky',
        cx: width + rx * 0.18,
        cy: height + ry * 0.18,
        startAngle: Math.PI,
        endAngle: Math.PI * 1.5,
        mainStroke: '#1297ff',
        glowStroke: 'rgba(18, 151, 255, 0.45)',
      },
    ],
  };
}

function drawCornerArcs(
  ctx: CanvasRenderingContext2D,
  layout: CornerArcLayout,
  activeColor: JunoColor | null | undefined,
  time: number,
): void {
  const { rx, ry, lineWidth, corners } = layout;
  const thinWidth = Math.max(1.25, lineWidth * 0.08);
  ctx.lineCap = 'round';

  for (let i = 0; i < corners.length; i++) {
    const arc = corners[i]!;
    const isActive = activeColor === arc.color;
    const breathe = 0.5 + 0.5 * Math.sin(time * 0.85 + i * 1.55);
    const baseOpacity = activeColor
      ? isActive
        ? 0.92 + breathe * 0.08
        : 0.42 + breathe * 0.08
      : 0.78 + breathe * 0.12;

    ctx.globalAlpha = baseOpacity;

    // Outer soft neon aura
    ctx.beginPath();
    ctx.ellipse(arc.cx, arc.cy, rx, ry, 0, arc.startAngle, arc.endAngle);
    ctx.strokeStyle = arc.glowStroke;
    ctx.lineWidth = lineWidth * (isActive ? 2.15 : 1.7);
    ctx.stroke();

    // Main vibrant band
    ctx.strokeStyle = arc.mainStroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();

    // Signature thin inner white highlight line
    ctx.strokeStyle = isActive ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = thinWidth;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export const JunoBackdrop = memo(function JunoBackdrop({ activeColor = null, variant = 'table', reducedMotionOverride = false, paused = false }: JunoBackdropProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeColorRef = useRef<JunoColor | null>(activeColor);
  const reducedMotionOverrideRef = useRef<boolean>(reducedMotionOverride);
  const pausedRef = useRef(paused);
  const staticRedrawRef = useRef<(() => void) | null>(null);
  activeColorRef.current = activeColor;
  reducedMotionOverrideRef.current = reducedMotionOverride;
  pausedRef.current = paused;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    // Phones and tablets: slow stars look the same at 30 fps and 1.5x, for a fraction of the battery.
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const maxDpr = touch ? 1.5 : 2;
    // Every frame drawn here makes the whole table be put together again, up to 300 times a second on a fast
    // monitor. Only a shooting star moves enough to need that.
    const calmFrameMs = touch ? 30 : 1000 / 60, meteorFrameMs = touch ? 30 : 8;
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches || reducedMotionOverrideRef.current;

    const rand = createSeededRandom(variant === 'lobby' ? 918273 : 424242);
    let width = Math.max(1, container.clientWidth);
    let height = Math.max(1, container.clientHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    const isCompactViewport = () => width < 600;
    const starCount = () => (isCompactViewport() ? 85 : 135);
    const sparkleCount = () => (isCompactViewport() ? 7 : 11);

    // Pre-render static radial gradient sprites once to avoid per-frame gradient allocations and full-screen overdraw.
    const nebulaSpriteA = createRadialSprite(256, [
      [0, 'rgba(54, 34, 138, 0.24)'],
      [1, 'rgba(6, 10, 39, 0)'],
    ]);
    const nebulaSpriteB = createRadialSprite(256, [
      [0, 'rgba(28, 52, 138, 0.22)'],
      [1, 'rgba(6, 10, 39, 0)'],
    ]);
    const nebulaSpriteC = createRadialSprite(256, [
      [0, 'rgba(64, 28, 128, 0.2)'],
      [1, 'rgba(6, 10, 39, 0)'],
    ]);
    const starHaloSprites = STAR_TINTS.map((tint) =>
      createRadialSprite(64, [
        [0, tint],
        [0.4, 'rgba(180, 210, 255, 0.25)'],
        [1, 'rgba(180, 210, 255, 0)'],
      ]),
    );
    const sparkleGlowSprite = createRadialSprite(64, [
      [0, 'rgba(255, 255, 255, 0.75)'],
      [0.35, 'rgba(190, 220, 255, 0.22)'],
      [1, 'rgba(190, 220, 255, 0)'],
    ]);

    // Reusable offscreen sprite for the active-color ambient nebula (only re-rendered when RGB/alpha actually changes).
    const tintNebulaCanvas = document.createElement('canvas');
    tintNebulaCanvas.width = 256;
    tintNebulaCanvas.height = 256;
    const tintNebulaCtx = tintNebulaCanvas.getContext('2d');
    let lastTintKey = '';

    let stars = buildStars(starCount(), rand);
    let sparkles = buildSparkles(sparkleCount(), rand);
    const meteors: ShootingStar[] = [];
    let nextMeteorAt = 2.4 + Math.random() * 3.5;

    const currentTint: Rgb = {
      ...(activeColorRef.current ? ACTIVE_COLOR_RGB[activeColorRef.current] : NEUTRAL_RGB),
    };

    let bgGrad: CanvasGradient | null = null;
    let cornerLayout = buildCornerArcLayout(width, height, isCompactViewport());

    const resize = () => {
      const nextWidth = Math.max(1, container.clientWidth);
      const nextHeight = Math.max(1, container.clientHeight);
      const nextDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const prevCompact = width < 600;
      width = nextWidth;
      height = nextHeight;
      dpr = nextDpr;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        0,
        width * 0.5,
        height * 0.5,
        Math.hypot(width, height) * 0.68,
      );
      bgGrad.addColorStop(0, '#0d1438');
      bgGrad.addColorStop(0.55, '#080c29');
      bgGrad.addColorStop(1, '#04071a');
      cornerLayout = buildCornerArcLayout(width, height, isCompactViewport());

      if (prevCompact !== (width < 600)) {
        stars = buildStars(starCount(), createSeededRandom(variant === 'lobby' ? 918273 : 424242));
        sparkles = buildSparkles(sparkleCount(), createSeededRandom(variant === 'lobby' ? 518273 : 724242));
      }
    };

    resize();

    let rafId = 0;
    let timerId = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    const spawnMeteor = () => {
      const fromRight = Math.random() > 0.35;
      const startX = fromRight ? width * (0.45 + Math.random() * 0.5) : width * (0.05 + Math.random() * 0.45);
      const startY = height * (0.05 + Math.random() * 0.38);
      const speed = Math.min(width, height) * (0.55 + Math.random() * 0.35);
      const angle = fromRight ? Math.PI * (0.72 + Math.random() * 0.12) : Math.PI * (0.16 + Math.random() * 0.12);
      meteors.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        length: 55 + Math.random() * 65,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.45,
        tint: Math.random() > 0.4 ? '#d9ecff' : '#ffe8b6',
      });
    };

    const updateTintNebulaSprite = (r: number, g: number, b: number, a: number) => {
      const key = `${r},${g},${b},${a}`;
      if (key === lastTintKey || !tintNebulaCtx) return;
      lastTintKey = key;
      tintNebulaCtx.clearRect(0, 0, 256, 256);
      const grad = tintNebulaCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${a})`);
      grad.addColorStop(1, 'rgba(6, 10, 39, 0)');
      tintNebulaCtx.fillStyle = grad;
      tintNebulaCtx.fillRect(0, 0, 256, 256);
    };

    const renderFrame = (dt: number) => {
      elapsed += dt;

      // Smoothly interpolate ambient tint toward active Juno color
      const targetRgb = activeColorRef.current ? ACTIVE_COLOR_RGB[activeColorRef.current] : NEUTRAL_RGB;
      const lerp = reducedMotion ? 1 : Math.min(1, dt * 2.4);
      currentTint.r += (targetRgb.r - currentTint.r) * lerp;
      currentTint.g += (targetRgb.g - currentTint.g) * lerp;
      currentTint.b += (targetRgb.b - currentTint.b) * lerp;

      // 1. Deep cosmic base gradient (cached on resize)
      ctx.fillStyle = bgGrad ?? '#080c29';
      ctx.fillRect(0, 0, width, height);

      // 2. Drifting cosmic nebulae (GPU-blitted offscreen sprites)
      const maxDim = Math.max(width, height);
      if (nebulaSpriteA) {
        const r = maxDim * 0.42;
        const x = width * (0.24 + Math.sin(elapsed * 0.13) * 0.06);
        const y = height * (0.28 + Math.cos(elapsed * 0.11) * 0.05);
        ctx.drawImage(nebulaSpriteA, x - r, y - r, r * 2, r * 2);
      }
      if (nebulaSpriteB) {
        const r = maxDim * 0.4;
        const x = width * (0.78 + Math.cos(elapsed * 0.1) * 0.06);
        const y = height * (0.26 + Math.sin(elapsed * 0.14) * 0.05);
        ctx.drawImage(nebulaSpriteB, x - r, y - r, r * 2, r * 2);
      }
      if (nebulaSpriteC) {
        const r = maxDim * 0.44;
        const x = width * (0.72 + Math.sin(elapsed * 0.09 + 2) * 0.05);
        const y = height * (0.76 + Math.cos(elapsed * 0.12 + 1) * 0.05);
        ctx.drawImage(nebulaSpriteC, x - r, y - r, r * 2, r * 2);
      }
      {
        const r = maxDim * 0.48;
        const x = width * (0.5 + Math.cos(elapsed * 0.16) * 0.04);
        const y = height * (0.48 + Math.sin(elapsed * 0.14) * 0.04);
        updateTintNebulaSprite(
          Math.round(currentTint.r),
          Math.round(currentTint.g),
          Math.round(currentTint.b),
          activeColorRef.current ? 0.11 : 0.08,
        );
        ctx.drawImage(tintNebulaCanvas, x - r, y - r, r * 2, r * 2);
      }

      // 3. Multi-layer drifting & twinkling stars
      for (let i = 0; i < stars.length; i++) {
        const star = stars[i]!;
        if (!reducedMotion) {
          star.x = wrap01(star.x + star.vx * dt);
          star.y = wrap01(star.y + star.vy * dt);
        }
        const sx = star.x * width;
        const sy = star.y * height;
        const twinkle = reducedMotion
          ? 1
          : 0.58 + 0.42 * Math.sin(elapsed * star.twinkleSpeed + star.twinklePhase);
        ctx.globalAlpha = star.baseAlpha * twinkle;

        if (star.layer === 2) {
          const haloSprite = starHaloSprites[star.tintIndex];
          if (haloSprite) {
            const haloR = star.radius * 3.2;
            ctx.drawImage(haloSprite, sx - haloR, sy - haloR, haloR * 2, haloR * 2);
          }
        }
        ctx.fillStyle = star.color;
        ctx.beginPath();
        ctx.arc(sx, sy, star.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 4. Signature 4-point sparkle stars
      for (let i = 0; i < sparkles.length; i++) {
        const sp = sparkles[i]!;
        if (!reducedMotion) {
          sp.x = wrap01(sp.x + sp.vx * dt);
          sp.y = wrap01(sp.y + sp.vy * dt);
        }
        const pulse = reducedMotion ? 0.78 : 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(elapsed * sp.speed + sp.phase));
        drawFourPointSparkle(
          ctx,
          sp.x * width,
          sp.y * height,
          sp.size * (0.78 + 0.3 * pulse),
          0.35 + pulse * 0.6,
          sp.tint,
          sparkleGlowSprite,
        );
      }
      ctx.globalAlpha = 1;

      // 5. Occasional shooting stars
      if (!reducedMotion) {
        if (elapsed >= nextMeteorAt) {
          spawnMeteor();
          nextMeteorAt = elapsed + 4.2 + Math.random() * 5.2;
        }
        for (let i = meteors.length - 1; i >= 0; i--) {
          const m = meteors[i]!;
          m.life += dt;
          if (m.life >= m.maxLife) {
            meteors.splice(i, 1);
            continue;
          }
          m.x += m.vx * dt;
          m.y += m.vy * dt;
          const progress = m.life / m.maxLife;
          const fade = progress < 0.2 ? progress / 0.2 : 1 - (progress - 0.2) / 0.8;
          const speed = Math.hypot(m.vx, m.vy) || 1;
          const tailX = m.x - (m.vx / speed) * m.length;
          const tailY = m.y - (m.vy / speed) * m.length;

          const grad = ctx.createLinearGradient(m.x, m.y, tailX, tailY);
          grad.addColorStop(0, `rgba(255, 255, 255, ${(fade * 0.92).toFixed(3)})`);
          grad.addColorStop(0.35, `rgba(186, 224, 255, ${(fade * 0.45).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(186, 224, 255, 0)');

          ctx.strokeStyle = grad;
          ctx.lineWidth = 2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();

          ctx.fillStyle = m.tint;
          ctx.globalAlpha = fade;
          ctx.beginPath();
          ctx.arc(m.x, m.y, 1.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // 6. Signature Juno colored corner arcs
      drawCornerArcs(ctx, cornerLayout, activeColorRef.current, elapsed);
    };

    const hidden = () => pausedRef.current || document.visibilityState === 'hidden';

    const requestFrame = () => {
      timerId = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId || timerId || reducedMotion || hidden()) return;
      lastTs = performance.now();
      requestFrame();
    };

    const stopLoop = () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      rafId = timerId = 0;
    };

    const tick = (now: number) => {
      rafId = 0;
      if (reducedMotion || hidden()) return;
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      renderFrame(dt);
      // Sleeps through the frames in between: asking for them costs the page a style pass each, drawn or not.
      const wait = Math.floor((meteors.length ? meteorFrameMs : calmFrameMs) - (performance.now() - now)) - 2;
      if (wait > 0) timerId = window.setTimeout(requestFrame, wait);
      else requestFrame();
    };

    const handleVisibility = () => {
      if (hidden()) {
        stopLoop();
      } else if (!reducedMotion) {
        startLoop();
      }
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches || reducedMotionOverrideRef.current;
      stopLoop();
      if (reducedMotion) {
        renderFrame(0);
      } else {
        startLoop();
      }
    };

    const observer = new ResizeObserver(() => {
      resize();
      if (reducedMotion) renderFrame(0);
    });
    observer.observe(container);
    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery.addEventListener('change', handleMotionChange);

    staticRedrawRef.current = () => {
      reducedMotion = motionQuery.matches || reducedMotionOverrideRef.current;
      if (reducedMotion) {
        stopLoop();
        renderFrame(0);
      } else {
        startLoop();
      }
    };

    if (reducedMotion) {
      renderFrame(0);
    } else {
      startLoop();
    }

    return () => {
      staticRedrawRef.current = null;
      stopLoop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, [variant]);

  useEffect(() => {
    staticRedrawRef.current?.();
  }, [activeColor, reducedMotionOverride, paused]);

  return (
    <div ref={containerRef} className="juno-backdrop" aria-hidden="true">
      <canvas ref={canvasRef} className="juno-backdrop-canvas" />
    </div>
  );
});
