import { TEXTURE_PRESETS, type TextureId } from '../../types/project';

export function getTexturePatternId(texture: TextureId): string {
  return `wdg-tex-${texture}`;
}

export function getTexturePreset(texture: TextureId) {
  return (
    TEXTURE_PRESETS.find((t) => t.id === texture) ?? TEXTURE_PRESETS[0]
  );
}

interface CanvasPatternsProps {
  panX: number;
  panY: number;
  dotStepPx: number;
  dotGridId?: string;
}

export function CanvasPatterns({
  panX,
  panY,
  dotStepPx,
  dotGridId = 'wdg-dot-grid',
}: CanvasPatternsProps) {
  const safeStep = Math.max(8, dotStepPx);
  const half = safeStep / 2;
  const offsetX = (((panX - half) % safeStep) + safeStep) % safeStep;
  const offsetY = (((panY - half) % safeStep) + safeStep) % safeStep;

  return (
    <defs>
      {/* Tactile dot-matrix snap points aligned to world (0,0) */}
      <pattern
        id={dotGridId}
        patternUnits="userSpaceOnUse"
        x={offsetX}
        y={offsetY}
        width={safeStep}
        height={safeStep}
      >
        <circle cx={half} cy={half} r={1.2} fill="#CEC4B1" />
      </pattern>

      {/* Subtle diagonal hatch ticks for Workbench Floor (v <= 0) */}
      <pattern
        id="wdg-floor-hatch"
        patternUnits="userSpaceOnUse"
        width={10}
        height={10}
        patternTransform="rotate(40)"
      >
        <line
          x1={0}
          y1={0}
          x2={0}
          y2={10}
          stroke="#B5A084"
          strokeWidth={1}
          strokeOpacity={0.34}
        />
      </pattern>

      {/* Subtle shadow for floating on-canvas dimension & status pills */}
      <filter id="wdg-pill-shadow" x="-20%" y="-20%" width="140%" height="150%">
        <feDropShadow
          dx={0}
          dy={1.5}
          stdDeviation={2}
          floodColor="#2B2318"
          floodOpacity={0.12}
        />
      </filter>

      {/* Craft Wood & Monochrome Streaky SVG Fill Patterns */}
      {TEXTURE_PRESETS.map((preset) => {
        const patternId = getTexturePatternId(preset.id);
        if (preset.category === 'wood') {
          return (
            <pattern
              key={preset.id}
              id={patternId}
              patternUnits="userSpaceOnUse"
              width={84}
              height={42}
            >
              <rect width={84} height={42} fill={preset.baseHex} />
              <path
                d="M 0 7 Q 22 4, 42 7 T 84 7"
                fill="none"
                stroke={preset.streakHex}
                strokeWidth={1.2}
                strokeOpacity={0.55}
              />
              <path
                d="M 0 18 Q 28 22, 52 17 T 84 18"
                fill="none"
                stroke={preset.streakHex}
                strokeWidth={1.5}
                strokeOpacity={0.48}
              />
              <path
                d="M 0 29 Q 18 26, 44 30 T 84 29"
                fill="none"
                stroke={preset.streakHex}
                strokeWidth={1.1}
                strokeOpacity={0.52}
              />
              <path
                d="M 10 38 Q 38 35, 74 39"
                fill="none"
                stroke={preset.streakHex}
                strokeWidth={1.0}
                strokeOpacity={0.4}
              />
              {/* Subtle knot/cathedral grain arc */}
              <path
                d="M 24 13 Q 36 10, 48 13"
                fill="none"
                stroke={preset.streakHex}
                strokeWidth={0.9}
                strokeOpacity={0.38}
              />
            </pattern>
          );
        }

        // Monochrome brushed craft streaks
        return (
          <pattern
            key={preset.id}
            id={patternId}
            patternUnits="userSpaceOnUse"
            width={68}
            height={34}
            patternTransform="rotate(-8)"
          >
            <rect width={68} height={34} fill={preset.baseHex} />
            <line
              x1={3}
              y1={6}
              x2={38}
              y2={6}
              stroke={preset.streakHex}
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeOpacity={0.5}
            />
            <line
              x1={45}
              y1={8}
              x2={65}
              y2={8}
              stroke={preset.streakHex}
              strokeWidth={1.1}
              strokeLinecap="round"
              strokeOpacity={0.38}
            />
            <line
              x1={10}
              y1={17}
              x2={58}
              y2={17}
              stroke={preset.streakHex}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeOpacity={0.44}
            />
            <line
              x1={0}
              y1={27}
              x2={29}
              y2={27}
              stroke={preset.streakHex}
              strokeWidth={1.3}
              strokeLinecap="round"
              strokeOpacity={0.48}
            />
            <line
              x1={36}
              y1={26}
              x2={64}
              y2={26}
              stroke={preset.streakHex}
              strokeWidth={1.1}
              strokeLinecap="round"
              strokeOpacity={0.36}
            />
          </pattern>
        );
      })}
    </defs>
  );
}
