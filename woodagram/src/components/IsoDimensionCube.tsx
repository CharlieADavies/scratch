import type { PlaneId } from '../types/project';

export interface IsoDimensionCubeProps {
  activePlane: PlaneId;
  highlightAxis: 'x' | 'y' | 'z' | null;
  onSelectAxis?: (axis: 'x' | 'y' | 'z') => void;
}

/**
 * Interactive 3D isometric micro-diagram showing:
 * - Which face of the 3D block the user is currently looking at in 2D (`front`, `side`, or `top`)
 * - How Width (X, brick), Height (Y, sage), and Depth (Z, cobalt) map onto the 3D piece
 */
export function IsoDimensionCube({
  activePlane,
  highlightAxis,
  onSelectAxis,
}: IsoDimensionCubeProps) {
  // Isometric vertices of a clean craft block centered in an 84x70 viewBox:
  // Top diamond: T(42, 8), R(70, 22), F(42, 36), L(14, 22)
  // Bottom:      RB(70, 48), FB(42, 62), LB(14, 48)
  const frontActive = activePlane === 'front';
  const sideActive = activePlane === 'side';
  const topActive = activePlane === 'top';

  const wHot = highlightAxis === 'x';
  const hHot = highlightAxis === 'y';
  const dHot = highlightAxis === 'z';

  return (
    <div
      className="iso-dim-cube"
      title={`Viewing ${activePlane.toUpperCase()} face (highlighted) • Click W, H, or D to edit`}
    >
      <svg
        width="82"
        height="68"
        viewBox="0 0 84 70"
        fill="none"
        aria-hidden="true"
      >
        {/* Top Face (W × D) */}
        <polygon
          points="42,8 70,22 42,36 14,22"
          fill={topActive ? 'rgba(200, 90, 40, 0.28)' : '#F5EFE4'}
          stroke={topActive ? '#C85A28' : '#C4B9A6'}
          strokeWidth={topActive ? 1.5 : 1}
          strokeLinejoin="round"
        />

        {/* Front-Left Face = FRONT VIEW (W × H) */}
        <polygon
          points="14,22 42,36 42,62 14,48"
          fill={frontActive ? 'rgba(200, 90, 40, 0.28)' : '#EAE2D3'}
          stroke={frontActive ? '#C85A28' : '#C4B9A6'}
          strokeWidth={frontActive ? 1.5 : 1}
          strokeLinejoin="round"
        />

        {/* Front-Right Face = SIDE VIEW (D × H) */}
        <polygon
          points="42,36 70,22 70,48 42,62"
          fill={sideActive ? 'rgba(200, 90, 40, 0.28)' : '#DFD6C4'}
          stroke={sideActive ? '#C85A28' : '#C4B9A6'}
          strokeWidth={sideActive ? 1.5 : 1}
          strokeLinejoin="round"
        />

        {/* Color-Coded Dimension Edges */}
        {/* Width (X) — bottom-left edge (14,48) -> (42,62) */}
        <g
          style={{ cursor: onSelectAxis ? 'pointer' : 'default' }}
          onClick={() => onSelectAxis?.('x')}
        >
          <line
            x1="14"
            y1="48"
            x2="42"
            y2="62"
            stroke="#A63D2F"
            strokeWidth={wHot ? 3.4 : 2.1}
            strokeLinecap="round"
          />
          <text
            x="23"
            y="64"
            fill="#A63D2F"
            fontSize="9.5"
            fontWeight="800"
            fontFamily="var(--font-mono)"
            textAnchor="middle"
          >
            W
          </text>
        </g>

        {/* Depth (Z) — bottom-right edge (42,62) -> (70,48) */}
        <g
          style={{ cursor: onSelectAxis ? 'pointer' : 'default' }}
          onClick={() => onSelectAxis?.('z')}
        >
          <line
            x1="42"
            y1="62"
            x2="70"
            y2="48"
            stroke="#2B5B84"
            strokeWidth={dHot ? 3.4 : 2.1}
            strokeLinecap="round"
          />
          <text
            x="61"
            y="64"
            fill="#2B5B84"
            fontSize="9.5"
            fontWeight="800"
            fontFamily="var(--font-mono)"
            textAnchor="middle"
          >
            D
          </text>
        </g>

        {/* Height (Y) — left vertical edge (14,22) -> (14,48) */}
        <g
          style={{ cursor: onSelectAxis ? 'pointer' : 'default' }}
          onClick={() => onSelectAxis?.('y')}
        >
          <line
            x1="14"
            y1="22"
            x2="14"
            y2="48"
            stroke="#2F6F4E"
            strokeWidth={hHot ? 3.4 : 2.1}
            strokeLinecap="round"
          />
          <text
            x="6.5"
            y="38"
            fill="#2F6F4E"
            fontSize="9.5"
            fontWeight="800"
            fontFamily="var(--font-mono)"
            textAnchor="middle"
          >
            H
          </text>
        </g>
      </svg>
    </div>
  );
}

export default IsoDimensionCube;
