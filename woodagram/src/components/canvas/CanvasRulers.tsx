import { useId } from 'react';
import type { DisplayUnit, WorldPoint2D } from '../../types/project';
import {
  RULER_LEFT,
  RULER_TOP,
  computeRulerConfig,
  screenToWorld,
  worldToScreen,
} from './canvasHelpers';

interface CanvasRulersProps {
  width: number;
  height: number;
  panX: number;
  panY: number;
  zoom: number;
  unit: DisplayUnit;
  cursorWorld: WorldPoint2D | null;
}

export function CanvasRulers({
  width,
  height,
  panX,
  panY,
  zoom,
  unit,
  cursorWorld,
}: CanvasRulersProps) {
  const reactId = useId().replace(/:/g, '');
  const topClipId = `wdg-top-ruler-clip-${reactId}`;
  const leftClipId = `wdg-left-ruler-clip-${reactId}`;

  if (width <= RULER_LEFT || height <= RULER_TOP) {
    return null;
  }

  const config = computeRulerConfig(unit, zoom);
  const { majorStepMm, minorStepMm, formatTick } = config;

  // Visible world range for horizontal ruler [RULER_LEFT .. width]
  const minWorld = screenToWorld(RULER_LEFT, height, panX, panY, zoom);
  const maxWorld = screenToWorld(width, RULER_TOP, panX, panY, zoom);

  const uStartMinor = Math.floor(minWorld.u / minorStepMm) * minorStepMm;
  const uEndMinor = Math.ceil(maxWorld.u / minorStepMm) * minorStepMm;

  const vStartMinor = Math.floor(minWorld.v / minorStepMm) * minorStepMm;
  const vEndMinor = Math.ceil(maxWorld.v / minorStepMm) * minorStepMm;

  const uTicks: Array<{ x: number; isMajor: boolean; isZero: boolean; label?: string }> = [];
  const maxTicks = 600;
  let uCount = 0;
  for (
    let u = uStartMinor;
    u <= uEndMinor + minorStepMm * 0.1 && uCount < maxTicks;
    u += minorStepMm, uCount++
  ) {
    const x = panX + u * zoom;
    if (x < RULER_LEFT - 1 || x > width + 1) continue;
    const ratio = Math.abs(u / majorStepMm);
    const isMajor = Math.abs(ratio - Math.round(ratio)) < 1e-4;
    const isZero = Math.abs(u) < 1e-4;
    uTicks.push({
      x,
      isMajor,
      isZero,
      label: isMajor ? formatTick(Math.round(u * 1000) / 1000) : undefined,
    });
  }

  const vTicks: Array<{ y: number; isMajor: boolean; isZero: boolean; label?: string }> = [];
  let vCount = 0;
  for (
    let v = vStartMinor;
    v <= vEndMinor + minorStepMm * 0.1 && vCount < maxTicks;
    v += minorStepMm, vCount++
  ) {
    const y = panY - v * zoom;
    if (y < RULER_TOP - 1 || y > height + 1) continue;
    const ratio = Math.abs(v / majorStepMm);
    const isMajor = Math.abs(ratio - Math.round(ratio)) < 1e-4;
    const isZero = Math.abs(v) < 1e-4;
    vTicks.push({
      y,
      isMajor,
      isZero,
      label: isMajor ? formatTick(Math.round(v * 1000) / 1000) : undefined,
    });
  }

  const cursorScreen = cursorWorld
    ? worldToScreen(cursorWorld.u, cursorWorld.v, panX, panY, zoom)
    : null;

  return (
    <>
      <div className="wdg-ruler-corner" title={`Active display unit: ${unit}`}>
        {unit}
      </div>
      <svg
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 11,
        }}
        aria-hidden="true"
      >
        <defs>
          <clipPath id="wdg-top-ruler-clip">
            <rect
              x={RULER_LEFT}
              y={0}
              width={Math.max(0, width - RULER_LEFT)}
              height={RULER_TOP}
            />
          </clipPath>
          <clipPath id="wdg-left-ruler-clip">
            <rect
              x={0}
              y={RULER_TOP}
              width={RULER_LEFT}
              height={Math.max(0, height - RULER_TOP)}
            />
          </clipPath>
        </defs>

        {/* Top Horizontal Ruler (u) */}
        <g clipPath="url(#wdg-top-ruler-clip)">
          <rect
            x={RULER_LEFT}
            y={0}
            width={Math.max(0, width - RULER_LEFT)}
            height={RULER_TOP}
            fill="#F4EFE4"
          />
          {uTicks.map((t, idx) => (
            <g key={idx}>
              <line
                x1={t.x}
                y1={t.isMajor ? 4 : 18}
                x2={t.x}
                y2={RULER_TOP}
                stroke={t.isZero ? '#B8542C' : t.isMajor ? '#8E8372' : '#C5BBA9'}
                strokeWidth={t.isZero ? 1.5 : 1}
              />
              {t.label !== undefined && (
                <text
                  x={t.x + 3.5}
                  y={14}
                  fill={t.isZero ? '#9E431E' : '#5E5548'}
                  fontFamily="'JetBrains Mono', monospace"
                  fontSize={9.5}
                  fontWeight={t.isZero ? 700 : 500}
                >
                  {t.label}
                </text>
              )}
            </g>
          ))}
          {cursorScreen && cursorScreen.x >= RULER_LEFT && (
            <line
              x1={cursorScreen.x}
              y1={0}
              x2={cursorScreen.x}
              y2={RULER_TOP}
              stroke="#C85A32"
              strokeWidth={1.5}
            />
          )}
          <line
            x1={RULER_LEFT}
            y1={RULER_TOP - 0.5}
            x2={width}
            y2={RULER_TOP - 0.5}
            stroke="#D5CCB8"
            strokeWidth={1}
          />
        </g>

        {/* Left Vertical Ruler (v) */}
        <g clipPath="url(#wdg-left-ruler-clip)">
          <rect
            x={0}
            y={RULER_TOP}
            width={RULER_LEFT}
            height={Math.max(0, height - RULER_TOP)}
            fill="#F4EFE4"
          />
          {vTicks.map((t, idx) => (
            <g key={idx}>
              <line
                x1={t.isMajor ? 5 : 24}
                y1={t.y}
                x2={RULER_LEFT}
                y2={t.y}
                stroke={t.isZero ? '#B8542C' : t.isMajor ? '#8E8372' : '#C5BBA9'}
                strokeWidth={t.isZero ? 1.5 : 1}
              />
              {t.label !== undefined && (
                <text
                  x={15}
                  y={t.y - 3.5}
                  transform={`rotate(-90, 15, ${t.y - 3.5})`}
                  fill={t.isZero ? '#9E431E' : '#5E5548'}
                  fontFamily="'JetBrains Mono', monospace"
                  fontSize={9.5}
                  fontWeight={t.isZero ? 700 : 500}
                >
                  {t.label}
                </text>
              )}
            </g>
          ))}
          {cursorScreen && cursorScreen.y >= RULER_TOP && (
            <line
              x1={0}
              y1={cursorScreen.y}
              x2={RULER_LEFT}
              y2={cursorScreen.y}
              stroke="#C85A32"
              strokeWidth={1.5}
            />
          )}
          <line
            x1={RULER_LEFT - 0.5}
            y1={RULER_TOP}
            x2={RULER_LEFT - 0.5}
            y2={height}
            stroke="#D5CCB8"
            strokeWidth={1}
          />
        </g>
      </svg>
    </>
  );
}
