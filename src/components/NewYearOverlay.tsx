import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNewYearTheme } from '../utils/newYearTheme';
import { useJutsuColorMode, useSiteDesign } from '../utils/testDesign';

interface NewYearOverlayProps {
  hidden?: boolean;
}

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  alpha: number;
  tier: 0 | 1 | 2;
}

const SWAG_COUNT = 4;
const WIRE_VIEWBOX_WIDTH = 1200;
const WIRE_VIEWBOX_HEIGHT = 32;
const SWAG_TOP_Y = 2;
const SWAG_CTRL_Y = 25;
const SWAG_SPAN = WIRE_VIEWBOX_WIDTH / SWAG_COUNT;
const SWAG_BULB_TS = [0.16, 0.38, 0.62, 0.84] as const;
const BULB_COLOR_PATTERN = ['is-warm', 'is-ruby', 'is-ice', 'is-warm', 'is-emerald'] as const;

function readPotatoDataset(): boolean {
  if (typeof document === 'undefined' || !document.documentElement) return false;
  return document.documentElement.dataset.vdpPotato === 'true';
}

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function createSnowflake(width: number, height: number, scatterY: boolean): Snowflake {
  const roll = Math.random();
  const tier: 0 | 1 | 2 = roll < 0.55 ? 0 : roll < 0.88 ? 1 : 2;

  let radius: number;
  let speedY: number;
  let alpha: number;
  let driftAmp: number;

  if (tier === 0) {
    radius = 0.9 + Math.random() * 0.8;
    speedY = 0.35 + Math.random() * 0.28;
    alpha = 0.32 + Math.random() * 0.24;
    driftAmp = 0.2 + Math.random() * 0.22;
  } else if (tier === 1) {
    radius = 1.7 + Math.random() * 1.0;
    speedY = 0.6 + Math.random() * 0.35;
    alpha = 0.5 + Math.random() * 0.26;
    driftAmp = 0.35 + Math.random() * 0.28;
  } else {
    radius = 2.8 + Math.random() * 1.2;
    speedY = 0.9 + Math.random() * 0.35;
    alpha = 0.65 + Math.random() * 0.25;
    driftAmp = 0.45 + Math.random() * 0.35;
  }

  return {
    x: Math.random() * width,
    y: scatterY ? Math.random() * height : -10 - Math.random() * 30,
    radius,
    speedY,
    driftAmp,
    driftFreq: 0.45 + Math.random() * 0.75,
    phase: Math.random() * Math.PI * 2,
    alpha,
    tier,
  };
}

function getFlakeCount(width: number): number {
  if (width < 640) return 38;
  if (width < 1200) return 60;
  return 80;
}

function evalSwagY(t: number): number {
  return SWAG_TOP_Y + 2 * (SWAG_CTRL_Y - SWAG_TOP_Y) * t * (1 - t);
}

function buildPrimaryCordPath(): string {
  let d = `M 0 ${SWAG_TOP_Y}`;
  for (let s = 0; s < SWAG_COUNT; s++) {
    const cx = ((s + 0.5) * SWAG_SPAN).toFixed(2);
    const ex = ((s + 1) * SWAG_SPAN).toFixed(2);
    d += ` Q ${cx} ${SWAG_CTRL_Y} ${ex} ${SWAG_TOP_Y}`;
  }
  return d;
}

function buildTwistedStrandPath(): string {
  const parts: string[] = [];
  for (let x = 0; x <= WIRE_VIEWBOX_WIDTH; x += 10) {
    const t = (x % SWAG_SPAN) / SWAG_SPAN;
    const baseY = x === WIRE_VIEWBOX_WIDTH ? SWAG_TOP_Y : evalSwagY(t);
    const y = baseY + Math.sin(x * 0.17) * 1.45;
    parts.push(`${x === 0 ? 'M' : 'L'} ${x} ${y.toFixed(2)}`);
  }
  return parts.join(' ');
}

function useStaticFestiveMode(): boolean {
  const [potatoMode, setPotatoMode] = useState<boolean>(readPotatoDataset);
  const [reducedMotion, setReducedMotion] = useState<boolean>(readReducedMotion);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.documentElement) return;
    setPotatoMode(readPotatoDataset());
    const observer = new MutationObserver(() => {
      setPotatoMode(readPotatoDataset());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-vdp-potato'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return potatoMode || reducedMotion;
}

/**
 * Festive New Year overlay rendering non-interactive Canvas snowfall.
 */
export const NewYearOverlay: React.FC<NewYearOverlayProps> = ({ hidden = false }) => {
  const newYearEnabled = useNewYearTheme();
  const siteDesign = useSiteDesign();
  const jutsuColorMode = useJutsuColorMode();
  const staticMode = useStaticFestiveMode();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isLightMode = siteDesign === 'jutsu' && jutsuColorMode === 'light';
  const shouldAnimateSnow = newYearEnabled && !hidden && !staticMode;

  useEffect(() => {
    if (!shouldAnimateSnow) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let flakes: Snowflake[] = [];
    let rafId: number | null = null;
    let lastTime = performance.now();
    let elapsedSec = 0;

    const setupCanvas = (scatterY: boolean) => {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = getFlakeCount(width);
      if (scatterY || flakes.length === 0) {
        flakes = Array.from({ length: targetCount }, () => createSnowflake(width, height, true));
      } else if (flakes.length < targetCount) {
        while (flakes.length < targetCount) {
          flakes.push(createSnowflake(width, height, true));
        }
      } else if (flakes.length > targetCount) {
        flakes.length = targetCount;
      }
    };

    const rgb = isLightMode ? '96, 154, 214' : '235, 246, 255';

    const drawFrame = (now: number) => {
      if (document.hidden) {
        rafId = null;
        return;
      }

      const rawDt = now - lastTime;
      lastTime = now;
      const dtMs = Math.min(Math.max(rawDt, 0), 50);
      const step = dtMs / 16.6667;
      elapsedSec += dtMs / 1000;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.speedY * step;
        f.x += Math.sin(elapsedSec * f.driftFreq + f.phase) * f.driftAmp * step;

        if (f.y > height + f.radius + 6) {
          flakes[i] = createSnowflake(width, height, false);
          continue;
        }
        if (f.x > width + f.radius + 8) {
          f.x = -f.radius - 4;
        } else if (f.x < -f.radius - 8) {
          f.x = width + f.radius + 4;
        }

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${f.alpha.toFixed(3)})`;
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    const startLoop = () => {
      if (rafId !== null || document.hidden) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(drawFrame);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const handleResize = () => {
      setupCanvas(false);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    setupCanvas(true);
    startLoop();

    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      stopLoop();
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [shouldAnimateSnow, isLightMode]);

  if (!newYearEnabled || hidden) {
    return null;
  }

  return (
    <div className="vdp-ny-overlay" aria-hidden="true">
      {/* Shared SVG filter for crystalline frost grain + ragged edges + fine ice scratches */}
      <svg
        className="vdp-ny-frost-defs"
        width="0"
        height="0"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <filter
            id="frost"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            {/* 1. High-contrast fine frost crystals (#ffffff / #e6f6ff on transparent) */}
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.78"
              numOctaves="4"
              seed="7"
              result="fineNoise"
            />
            <feColorMatrix
              in="fineNoise"
              type="matrix"
              values="0 0 0 0 0.95  0 0 0 0 0.985  0 0 0 0 1  1 0 0 0 0"
              result="fineAlpha"
            />
            <feComponentTransfer in="fineAlpha" result="fineCrystals">
              <feFuncA type="linear" slope="4.6" intercept="-2.3" />
            </feComponentTransfer>

            {/* 2. Sparse larger white ice flakes near edges (baseFrequency ~0.28, opacity ~0.5) */}
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.28"
              numOctaves="3"
              seed="11"
              result="flakeNoise"
            />
            <feColorMatrix
              in="flakeNoise"
              type="matrix"
              values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 0 0 0 0"
              result="flakeAlpha"
            />
            <feComponentTransfer in="flakeAlpha" result="flakeRaw">
              <feFuncA type="table" tableValues="0 0 0 0 0 0.14 0.85 1" />
            </feComponentTransfer>
            <feComponentTransfer in="flakeRaw" result="largeFlakes">
              <feFuncA type="linear" slope="0.5" />
            </feComponentTransfer>

            {/* 3. Low-frequency patchy noise for ragged, non-uniform edge breakup */}
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.038"
              numOctaves="3"
              seed="19"
              result="patchNoise"
            />
            <feColorMatrix
              in="patchNoise"
              type="matrix"
              values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 0 0 0 0"
              result="patchAlpha"
            />
            <feComponentTransfer in="patchAlpha" result="patchMask">
              <feFuncA type="table" tableValues="0 0 0.18 0.72 1 1" />
            </feComponentTransfer>

            <feComposite in="largeFlakes" in2="fineCrystals" operator="over" result="allCrystals" />
            <feComposite in="allCrystals" in2="patchMask" operator="in" result="raggedCrystals" />

            {/* 4. Thin light frost scratches (anisotropic 0.01 0.6 & 0.6 0.01, opacity ~0.3) */}
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.01 0.6"
              numOctaves="3"
              seed="31"
              result="scratchHNoise"
            />
            <feColorMatrix
              in="scratchHNoise"
              type="matrix"
              values="0 0 0 0 0.92  0 0 0 0 0.97  0 0 0 0 1  1 0 0 0 0"
              result="scratchHAlpha"
            />
            <feComponentTransfer in="scratchHAlpha" result="scratchH">
              <feFuncA type="table" tableValues="0 0 0 0 0 0.2 0.85 1" />
            </feComponentTransfer>

            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.6 0.01"
              numOctaves="2"
              seed="43"
              result="scratchVNoise"
            />
            <feColorMatrix
              in="scratchVNoise"
              type="matrix"
              values="0 0 0 0 0.92  0 0 0 0 0.97  0 0 0 0 1  1 0 0 0 0"
              result="scratchVAlpha"
            />
            <feComponentTransfer in="scratchVAlpha" result="scratchV">
              <feFuncA type="table" tableValues="0 0 0 0 0 0.16 0.78 1" />
            </feComponentTransfer>

            <feComposite in="scratchH" in2="scratchV" operator="over" result="allScratches" />
            <feComposite in="allScratches" in2="patchMask" operator="in" result="raggedScratches" />
            <feComponentTransfer in="raggedScratches" result="softScratches">
              <feFuncA type="linear" slope="0.3" />
            </feComponentTransfer>

            <feComposite in="softScratches" in2="raggedCrystals" operator="over" />
          </filter>
        </defs>
      </svg>

      {!staticMode && <canvas ref={canvasRef} className="vdp-ny-snow-canvas" aria-hidden="true" />}
    </div>
  );
};

/**
 * Holiday garland anchored directly underneath the top navigation bar.
 */
export const NewYearGarland: React.FC<{ className?: string }> = ({ className = '' }) => {
  const newYearEnabled = useNewYearTheme();
  const staticMode = useStaticFestiveMode();

  const primaryCordPath = useMemo(() => buildPrimaryCordPath(), []);
  const twistedStrandPath = useMemo(() => buildTwistedStrandPath(), []);
  const bulbs = useMemo(() => {
    const list: Array<{
      idx: number;
      leftPct: number;
      topPx: number;
      tiltDeg: number;
      colorClass: (typeof BULB_COLOR_PATTERN)[number];
      delaySec: string;
      durationSec: string;
      isSteady: boolean;
    }> = [];

    let idx = 0;
    for (let s = 0; s < SWAG_COUNT; s++) {
      for (const t of SWAG_BULB_TS) {
        const x = (s + t) * SWAG_SPAN;
        const leftPct = (x / WIRE_VIEWBOX_WIDTH) * 100;
        const topPx = evalSwagY(t) - 1;
        const dyDx = (2 * (SWAG_CTRL_Y - SWAG_TOP_Y) * (1 - 2 * t)) / SWAG_SPAN;
        const tangentDeg = Math.atan(dyDx) * (180 / Math.PI);
        const tiltDeg = Number((tangentDeg * 0.65 + (idx % 2 === 0 ? 3.5 : -3.5)).toFixed(1));
        const colorClass = BULB_COLOR_PATTERN[idx % BULB_COLOR_PATTERN.length];
        const delaySec = ((idx * 0.63) % 4.1).toFixed(2);
        const durationSec = (2.8 + ((idx * 7) % 5) * 0.68).toFixed(2);
        const isSteady = idx % 3 === 0;

        list.push({
          idx,
          leftPct,
          topPx,
          tiltDeg,
          colorClass,
          delaySec,
          durationSec,
          isSteady,
        });
        idx += 1;
      }
    }
    return list;
  }, []);

  if (!newYearEnabled) {
    return null;
  }

  return (
    <div
      className={`vdp-ny-garland${staticMode ? ' is-static' : ''}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    >
      <svg
        className="vdp-ny-garland-wire"
        viewBox={`0 0 ${WIRE_VIEWBOX_WIDTH} ${WIRE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path className="vdp-ny-cord-shadow" d={primaryCordPath} fill="none" />
        <path className="vdp-ny-cord-main" d={primaryCordPath} fill="none" />
        <path className="vdp-ny-cord-twist" d={twistedStrandPath} fill="none" />
      </svg>

      {bulbs.map((b) => (
        <span
          key={b.idx}
          className={`vdp-ny-bulb-anchor${b.isSteady ? ' is-steady' : ''}`}
          style={{
            left: `${b.leftPct.toFixed(3)}%`,
            top: `${b.topPx.toFixed(1)}px`,
            ['--ny-tilt' as string]: `${b.tiltDeg}deg`,
          }}
        >
          <span className="vdp-ny-bulb-clip" />
          <span className="vdp-ny-bulb-socket" />
          <span
            className={`vdp-ny-bulb ${b.colorClass}`}
            style={
              staticMode || b.isSteady
                ? undefined
                : {
                    animationDelay: `${b.delaySec}s`,
                    animationDuration: `${b.durationSec}s`,
                  }
            }
          >
            <span className="vdp-ny-bulb-filament" />
            <span className="vdp-ny-bulb-glint" />
          </span>
        </span>
      ))}
    </div>
  );
};
