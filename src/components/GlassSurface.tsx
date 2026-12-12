import React, { useId, useMemo, useRef, useState } from 'react';
import { useLiquidGlass } from '../utils/testDesign';

export interface GlassSurfaceProps {
  children?: React.ReactNode;
  width?: number | string;
  height?: number | string;
  borderRadius?: number;
  borderWidth?: number;
  brightness?: number;
  opacity?: number;
  blur?: number;
  displace?: number;
  backgroundOpacity?: number;
  saturation?: number;
  distortionScale?: number;
  xChannel?: 'R' | 'G' | 'B';
  yChannel?: 'R' | 'G' | 'B';
  mixBlendMode?: 'normal' | 'multiply' | 'screen' | 'overlay' | 'difference';
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const checkSvgFilterSupport = (): boolean => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const isWebkit = /Safari/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent);
  const isFirefox = /Firefox/.test(navigator.userAgent);
  if (isWebkit || isFirefox) return false;
  const div = document.createElement('div');
  div.style.backdropFilter = 'url(#glass-svg-support-check)';
  return div.style.backdropFilter !== '';
};

const MAP_SIZE = 280;

export const GlassSurface: React.FC<GlassSurfaceProps> = ({
  children,
  width = '100%',
  height = '100%',
  borderRadius = 40,
  borderWidth = 0.135,
  brightness = 50,
  opacity = 0.93,
  blur = 17,
  displace = 3.5,
  backgroundOpacity = 0.76,
  saturation = 1,
  distortionScale = -250,
  xChannel = 'R',
  yChannel = 'G',
  mixBlendMode = 'difference',
  disabled = false,
  className = '',
  style = {},
}) => {
  const uniqueId = useId().replace(/:/g, '-');
  const filterId = `glass-filter-${uniqueId}`;
  const redGradId = `red-grad-${uniqueId}`;
  const blueGradId = `blue-grad-${uniqueId}`;

  const [svgSupported] = useState<boolean>(() => checkSvgFilterSupport());
  const useSvgFilter = !disabled && svgSupported;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const liquidGlass = useLiquidGlass();
  const enableSheen = !disabled && liquidGlass;

  const handlePointerMove = enableSheen
    ? (e: React.MouseEvent<HTMLDivElement>) => {
        const el = containerRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        el.style.setProperty('--lg-x', `${x.toFixed(1)}%`);
        el.style.setProperty('--lg-y', `${y.toFixed(1)}%`);
        el.style.setProperty('--lg-sheen', '1');
      }
    : undefined;

  const handlePointerLeave = enableSheen
    ? () => {
        const el = containerRef.current;
        if (!el) return;
        el.style.setProperty('--lg-sheen', '0');
      }
    : undefined;

  const svgDataUrl = useMemo(() => {
    if (!useSvgFilter) return '';
    const edgeSize = MAP_SIZE * (borderWidth * 0.5);
    const innerRadius = Math.max(0, borderRadius - edgeSize);
    const svgContent = `
      <svg width="${MAP_SIZE}" height="${MAP_SIZE}" viewBox="0 0 ${MAP_SIZE} ${MAP_SIZE}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="${redGradId}" x1="100%" y1="0%" x2="0%" y2="0%">
            <stop offset="0%" stop-color="#0000"/>
            <stop offset="100%" stop-color="red"/>
          </linearGradient>
          <linearGradient id="${blueGradId}" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#0000"/>
            <stop offset="100%" stop-color="blue"/>
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="${MAP_SIZE}" height="${MAP_SIZE}" fill="black"/>
        <rect x="0" y="0" width="${MAP_SIZE}" height="${MAP_SIZE}" rx="${borderRadius}" fill="url(#${redGradId})"/>
        <rect x="0" y="0" width="${MAP_SIZE}" height="${MAP_SIZE}" rx="${borderRadius}" fill="url(#${blueGradId})" style="mix-blend-mode:${mixBlendMode}"/>
        <rect x="${edgeSize}" y="${edgeSize}" width="${Math.max(0, MAP_SIZE - edgeSize * 2)}" height="${Math.max(0, MAP_SIZE - edgeSize * 2)}" rx="${innerRadius}" fill="hsl(0 0% ${brightness}% / ${opacity})" style="filter:blur(${blur}px)"/>
      </svg>
    `;
    return `data:image/svg+xml,${encodeURIComponent(svgContent)}`;
  }, [
    useSvgFilter,
    redGradId,
    blueGradId,
    borderRadius,
    borderWidth,
    mixBlendMode,
    brightness,
    opacity,
    blur,
  ]);

  const fallbackBlur = Math.max(14, blur);
  const fallbackSaturation = Math.max(1.25, saturation);

  const containerStyle: React.CSSProperties = {
    width: typeof width === 'number' ? `${width}px` : width,
    height: typeof height === 'number' ? `${height}px` : height,
    borderRadius: `${borderRadius}px`,
    ...(useSvgFilter
      ? {
          background: `hsl(0 0% 0% / ${backgroundOpacity})`,
          backdropFilter: `url(#${filterId}) saturate(${saturation})`,
          WebkitBackdropFilter: `url(#${filterId}) saturate(${saturation})`,
        }
      : disabled
        ? {
            background: 'rgba(18, 18, 22, 0.96)',
          }
        : {}),
    ...style,
  };

  const fallbackBgStyle: React.CSSProperties = {
    background: `hsl(0 0% 0% / ${backgroundOpacity})`,
    backdropFilter: `blur(${fallbackBlur}px) saturate(${fallbackSaturation})`,
    WebkitBackdropFilter: `blur(${fallbackBlur}px) saturate(${fallbackSaturation})`,
  };

  return (
    <div
      ref={containerRef}
      className={`vdp-glass-surface ${!useSvgFilter ? 'vdp-glass-surface-fallback' : ''} ${className}`}
      style={containerStyle}
      onMouseMove={handlePointerMove}
      onMouseLeave={handlePointerLeave}
    >
      {useSvgFilter ? (
        <svg className="vdp-glass-surface-svg" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <filter id={filterId} colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
              <feImage
                href={svgDataUrl}
                x="0"
                y="0"
                width="100%"
                height="100%"
                preserveAspectRatio="none"
                result="map"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="map"
                scale={distortionScale}
                xChannelSelector={xChannel}
                yChannelSelector={yChannel}
                result="displaced"
              />
              <feGaussianBlur in="displaced" stdDeviation={displace} />
            </filter>
          </defs>
        </svg>
      ) : !disabled ? (
        <div className="vdp-glass-surface-fallback-bg" style={fallbackBgStyle} aria-hidden="true" />
      ) : null}
      <div className="vdp-glass-surface-content">{children}</div>
    </div>
  );
};
