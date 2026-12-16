import {
  computeAssemblyBounds,
  formatLength,
  getPartBounds2D,
  getPartWorldOutline2D,
} from '../engine';
import {
  PLANE_META,
  TEXTURE_PRESETS,
  type DisplayUnit,
  type PlaneId,
  type ProjectStage,
  type TextureId,
  type TexturePresetMeta,
  type WoodPart,
  type WoodagramProject,
} from '../types/project';

const FONT_SANS =
  "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const FONT_MONO =
  "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";

const TEXTURE_MAP = new Map<TextureId, TexturePresetMeta>(
  TEXTURE_PRESETS.map((preset) => [preset.id, preset])
);

export function escapeXml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildBlueprintDefs(): string {
  return `
  <defs>
    <!-- Subtle vellum drafting dot grid -->
    <pattern id="bp-drafting-dots" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="12" cy="12" r="0.9" fill="#D8CFC0" />
    </pattern>

    <!-- Floor ground hatch pattern -->
    <pattern id="bp-floor-hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="10" stroke="#C8BEAC" stroke-width="1.2" />
    </pattern>

    <!-- 1. Light Birch (light-wood) -->
    <pattern id="bp-tex-light-wood" width="120" height="72" patternUnits="userSpaceOnUse">
      <rect width="120" height="72" fill="#EAD3AC" />
      <path d="M0 12 Q 32 7, 64 13 T 120 12" fill="none" stroke="#D5B584" stroke-width="1.4" opacity="0.72" />
      <path d="M0 28 Q 40 34, 78 26 T 120 28" fill="none" stroke="#DFC295" stroke-width="1.2" opacity="0.8" />
      <path d="M0 45 Q 28 39, 62 46 T 120 45" fill="none" stroke="#D5B584" stroke-width="1.5" opacity="0.68" />
      <path d="M0 61 Q 35 66, 76 59 T 120 61" fill="none" stroke="#CCA974" stroke-width="1.1" opacity="0.6" />
      <line x1="14" y1="20" x2="42" y2="20" stroke="#C9A56F" stroke-width="0.8" opacity="0.5" />
      <line x1="72" y1="53" x2="104" y2="53" stroke="#C9A56F" stroke-width="0.8" opacity="0.5" />
    </pattern>

    <!-- 2. Warm Oak (medium-wood) -->
    <pattern id="bp-tex-medium-wood" width="120" height="72" patternUnits="userSpaceOnUse">
      <rect width="120" height="72" fill="#C9935B" />
      <path d="M0 10 Q 30 4, 60 11 T 120 10" fill="none" stroke="#A76F3B" stroke-width="1.7" opacity="0.76" />
      <path d="M0 24 Q 36 31, 74 23 T 120 24" fill="none" stroke="#B67F48" stroke-width="1.3" opacity="0.8" />
      <path d="M0 39 Q 26 33, 58 41 T 120 39" fill="none" stroke="#9B6330" stroke-width="1.6" opacity="0.68" />
      <path d="M0 55 Q 42 62, 82 53 T 120 55" fill="none" stroke="#A76F3B" stroke-width="1.5" opacity="0.75" />
      <line x1="18" y1="17" x2="36" y2="17" stroke="#8C5627" stroke-width="1" opacity="0.55" />
      <line x1="68" y1="47" x2="94" y2="47" stroke="#8C5627" stroke-width="1" opacity="0.55" />
    </pattern>

    <!-- 3. Rich Walnut (dark-wood) -->
    <pattern id="bp-tex-dark-wood" width="120" height="72" patternUnits="userSpaceOnUse">
      <rect width="120" height="72" fill="#6F4932" />
      <path d="M0 11 Q 34 5, 68 12 T 120 11" fill="none" stroke="#4E301F" stroke-width="1.8" opacity="0.82" />
      <path d="M0 27 Q 30 34, 66 26 T 120 27" fill="none" stroke="#84593E" stroke-width="1.3" opacity="0.65" />
      <path d="M0 43 Q 38 37, 74 45 T 120 43" fill="none" stroke="#482B1B" stroke-width="1.8" opacity="0.8" />
      <path d="M0 59 Q 32 65, 70 57 T 120 59" fill="none" stroke="#5A3925" stroke-width="1.5" opacity="0.78" />
      <line x1="22" y1="35" x2="52" y2="35" stroke="#3E2416" stroke-width="1" opacity="0.6" />
    </pattern>

    <!-- 4. Streaky White (streaky-white) -->
    <pattern id="bp-tex-streaky-white" width="110" height="64" patternUnits="userSpaceOnUse">
      <rect width="110" height="64" fill="#F3F1EC" />
      <line x1="0" y1="9" x2="110" y2="8" stroke="#FFFFFF" stroke-width="2.4" opacity="0.9" />
      <line x1="6" y1="18" x2="92" y2="19" stroke="#D7D3CA" stroke-width="1.4" opacity="0.75" />
      <line x1="18" y1="31" x2="106" y2="30" stroke="#E4E0D8" stroke-width="2" opacity="0.85" />
      <line x1="0" y1="43" x2="84" y2="44" stroke="#CFCAC0" stroke-width="1.3" opacity="0.65" />
      <line x1="24" y1="55" x2="110" y2="54" stroke="#FFFFFF" stroke-width="2.2" opacity="0.85" />
    </pattern>

    <!-- 5. Streaky Grey (streaky-grey) -->
    <pattern id="bp-tex-streaky-grey" width="110" height="64" patternUnits="userSpaceOnUse">
      <rect width="110" height="64" fill="#9FA4AA" />
      <line x1="0" y1="10" x2="96" y2="11" stroke="#B8BDC3" stroke-width="2.1" opacity="0.78" />
      <line x1="12" y1="22" x2="108" y2="21" stroke="#777D84" stroke-width="1.5" opacity="0.72" />
      <line x1="0" y1="35" x2="110" y2="36" stroke="#898F96" stroke-width="1.8" opacity="0.7" />
      <line x1="20" y1="47" x2="102" y2="46" stroke="#B8BDC3" stroke-width="1.7" opacity="0.72" />
      <line x1="4" y1="57" x2="88" y2="58" stroke="#72787F" stroke-width="1.4" opacity="0.68" />
    </pattern>

    <!-- 6. Streaky Black (streaky-black) -->
    <pattern id="bp-tex-streaky-black" width="110" height="64" patternUnits="userSpaceOnUse">
      <rect width="110" height="64" fill="#35383C" />
      <line x1="0" y1="11" x2="100" y2="10" stroke="#555A60" stroke-width="2" opacity="0.8" />
      <line x1="14" y1="23" x2="110" y2="24" stroke="#232629" stroke-width="1.6" opacity="0.8" />
      <line x1="2" y1="36" x2="94" y2="35" stroke="#4A4F55" stroke-width="1.8" opacity="0.75" />
      <line x1="22" y1="49" x2="108" y2="48" stroke="#5D636A" stroke-width="1.5" opacity="0.7" />
      <line x1="0" y1="58" x2="84" y2="59" stroke="#25282C" stroke-width="1.5" opacity="0.78" />
    </pattern>
  </defs>`;
}

/**
 * Sorts visible parts back-to-front so pieces closer to the viewer in `plane` paint on top.
 */
function sortVisiblePartsForPlane(parts: WoodPart[], plane: PlaneId): WoodPart[] {
  const visible = parts.filter((part) => part.visible !== false);
  return [...visible].sort((a, b) => {
    if (plane === 'front') {
      // Looking from -Z toward +Z: larger Z is further back (draw first), smaller Z is closer (draw last)
      const aMidZ = a.z + a.depth * 0.5;
      const bMidZ = b.z + b.depth * 0.5;
      if (Math.abs(bMidZ - aMidZ) > 0.001) {
        return bMidZ - aMidZ;
      }
      return b.z - a.z;
    }
    if (plane === 'side') {
      // Looking from Right (+X) toward -X: smaller X is further away (draw first), larger X+width is closer (draw last)
      const aMidX = a.x + a.width * 0.5;
      const bMidX = b.x + b.width * 0.5;
      if (Math.abs(aMidX - bMidX) > 0.001) {
        return aMidX - bMidX;
      }
      return a.x + a.width - (b.x + b.width);
    }
    // 'top': Looking from +Y down toward -Y: smaller Y is lower (draw first), larger Y+height is higher (draw last)
    const aMidY = a.y + a.height * 0.5;
    const bMidY = b.y + b.height * 0.5;
    if (Math.abs(aMidY - bMidY) > 0.001) {
      return aMidY - bMidY;
    }
    return a.y + a.height - (b.y + b.height);
  });
}

interface PlaneBoundsSummary {
  minPartU: number;
  maxPartU: number;
  minPartV: number;
  maxPartV: number;
  viewMinU: number;
  viewMaxU: number;
  viewMinV: number;
  viewMaxV: number;
}

function computePlaneViewBounds(
  visibleParts: WoodPart[],
  plane: PlaneId
): PlaneBoundsSummary | null {
  if (visibleParts.length === 0) {
    return null;
  }

  let minPartU = Infinity;
  let maxPartU = -Infinity;
  let minPartV = Infinity;
  let maxPartV = -Infinity;

  for (const part of visibleParts) {
    const b = getPartBounds2D(part, plane);
    minPartU = Math.min(minPartU, b.u);
    maxPartU = Math.max(maxPartU, b.u + b.uSpan);
    minPartV = Math.min(minPartV, b.v);
    maxPartV = Math.max(maxPartV, b.v + b.vSpan);
  }

  const viewMinU = minPartU;
  const viewMaxU = maxPartU;
  let viewMinV = minPartV;
  let viewMaxV = maxPartV;

  // Include floor datum v = 0 in front/side views so the workbench floor is anchored cleanly
  if (plane === 'front' || plane === 'side') {
    viewMinV = Math.min(viewMinV, 0);
    viewMaxV = Math.max(viewMaxV, 0);
  }

  return {
    minPartU,
    maxPartU,
    minPartV,
    maxPartV,
    viewMinU,
    viewMaxU,
    viewMinV,
    viewMaxV,
  };
}

function renderHorizontalDimensionArrow(params: {
  x1: number;
  x2: number;
  yTarget: number;
  yArrow: number;
  label: string;
  color?: string;
}): string {
  const { x1, x2, yTarget, yArrow, label, color = '#2B5B84' } = params;
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const midX = round2((left + right) * 0.5);
  const spanPx = right - left;
  const arrowSize = Math.min(7, Math.max(3.5, spanPx * 0.14));
  const dir = yArrow >= yTarget ? 1 : -1;

  const pillW = Math.max(82, label.length * 7.2 + 18);
  const pillH = 22;

  return `
    <g class="bp-dim-horizontal">
      <line x1="${round2(left)}" y1="${round2(yTarget + dir * 4)}" x2="${round2(left)}" y2="${round2(yArrow + dir * 6)}" stroke="${color}" stroke-width="1" stroke-dasharray="3 2" opacity="0.7" />
      <line x1="${round2(right)}" y1="${round2(yTarget + dir * 4)}" x2="${round2(right)}" y2="${round2(yArrow + dir * 6)}" stroke="${color}" stroke-width="1" stroke-dasharray="3 2" opacity="0.7" />
      <line x1="${round2(left)}" y1="${round2(yArrow)}" x2="${round2(right)}" y2="${round2(yArrow)}" stroke="${color}" stroke-width="1.5" />
      <polygon points="${round2(left)},${round2(yArrow)} ${round2(left + arrowSize)},${round2(yArrow - arrowSize * 0.62)} ${round2(left + arrowSize)},${round2(yArrow + arrowSize * 0.62)}" fill="${color}" />
      <polygon points="${round2(right)},${round2(yArrow)} ${round2(right - arrowSize)},${round2(yArrow - arrowSize * 0.62)} ${round2(right - arrowSize)},${round2(yArrow + arrowSize * 0.62)}" fill="${color}" />
      <rect x="${round2(midX - pillW / 2)}" y="${round2(yArrow - pillH / 2)}" width="${round2(pillW)}" height="${pillH}" rx="5" fill="#FAF7F0" stroke="${color}" stroke-width="1.1" />
      <text x="${midX}" y="${round2(yArrow + 4)}" text-anchor="middle" font-family="${FONT_MONO}" font-size="11.5" font-weight="600" fill="${color}">${escapeXml(label)}</text>
    </g>`;
}

function renderVerticalDimensionArrow(params: {
  yTop: number;
  yBottom: number;
  xTarget: number;
  xArrow: number;
  label: string;
  color?: string;
}): string {
  const { yTop, yBottom, xTarget, xArrow, label, color = '#2F6F4E' } = params;
  const top = Math.min(yTop, yBottom);
  const bottom = Math.max(yTop, yBottom);
  const midY = round2((top + bottom) * 0.5);
  const spanPx = bottom - top;
  const arrowSize = Math.min(7, Math.max(3.5, spanPx * 0.14));
  const dir = xArrow >= xTarget ? 1 : -1;

  const pillW = Math.max(82, label.length * 7.2 + 18);
  const pillH = 22;

  return `
    <g class="bp-dim-vertical">
      <line x1="${round2(xTarget + dir * 4)}" y1="${round2(top)}" x2="${round2(xArrow + dir * 6)}" y2="${round2(top)}" stroke="${color}" stroke-width="1" stroke-dasharray="3 2" opacity="0.7" />
      <line x1="${round2(xTarget + dir * 4)}" y1="${round2(bottom)}" x2="${round2(xArrow + dir * 6)}" y2="${round2(bottom)}" stroke="${color}" stroke-width="1" stroke-dasharray="3 2" opacity="0.7" />
      <line x1="${round2(xArrow)}" y1="${round2(top)}" x2="${round2(xArrow)}" y2="${round2(bottom)}" stroke="${color}" stroke-width="1.5" />
      <polygon points="${round2(xArrow)},${round2(top)} ${round2(xArrow - arrowSize * 0.62)},${round2(top + arrowSize)} ${round2(xArrow + arrowSize * 0.62)},${round2(top + arrowSize)}" fill="${color}" />
      <polygon points="${round2(xArrow)},${round2(bottom)} ${round2(xArrow - arrowSize * 0.62)},${round2(bottom - arrowSize)} ${round2(xArrow + arrowSize * 0.62)},${round2(bottom - arrowSize)}" fill="${color}" />
      <g transform="translate(${round2(xArrow)}, ${midY}) rotate(-90)">
        <rect x="${round2(-pillW / 2)}" y="${round2(-pillH / 2)}" width="${round2(pillW)}" height="${pillH}" rx="5" fill="#FAF7F0" stroke="${color}" stroke-width="1.1" />
        <text x="0" y="4" text-anchor="middle" font-family="${FONT_MONO}" font-size="11.5" font-weight="600" fill="${color}">${escapeXml(label)}</text>
      </g>
    </g>`;
}

interface ViewportRenderOptions {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  parts: WoodPart[];
  plane: PlaneId;
  unit: DisplayUnit;
  showFrameHeader: boolean;
  compactLabels?: boolean;
  overrideMapping?: {
    scale: number;
    mapU: (u: number) => number;
    mapV: (v: number) => number;
  };
}

function getOverallAxisNames(plane: PlaneId): {
  uTitle: string;
  vTitle: string;
  uColor: string;
  vColor: string;
} {
  if (plane === 'front') {
    return {
      uTitle: 'Overall Width',
      vTitle: 'Overall Height',
      uColor: '#A63D2F',
      vColor: '#2F6F4E',
    };
  }
  if (plane === 'side') {
    return {
      uTitle: 'Overall Depth',
      vTitle: 'Overall Height',
      uColor: '#2B5B84',
      vColor: '#2F6F4E',
    };
  }
  return {
    uTitle: 'Overall Width',
    vTitle: 'Overall Depth',
    uColor: '#A63D2F',
    vColor: '#2B5B84',
  };
}

function renderPartCalloutLabel(params: {
  part: WoodPart;
  cx: number;
  cy: number;
  screenW: number;
  screenH: number;
  uSpanMm: number;
  vSpanMm: number;
  unit: DisplayUnit;
  compact?: boolean;
}): string {
  const { part, cx, cy, screenW, screenH, uSpanMm, vSpanMm, unit, compact } = params;
  const dimText = `${formatLength(uSpanMm, unit, false)} × ${formatLength(vSpanMm, unit)}`;
  const fontSizeName = compact ? 10.5 : 11.5;
  const fontSizeDim = compact ? 9.5 : 10.5;

  // Case 1: Roomy horizontal 2-line badge inside part
  if (screenW >= 72 && screenH >= 36) {
    const maxNameChars = Math.max(8, Math.floor((screenW - 14) / 6.4));
    const cleanName = truncateText(part.name, maxNameChars);
    const pillW = Math.min(
      screenW - 8,
      Math.max(cleanName.length * 6.5 + 14, dimText.length * 6.2 + 14, 58)
    );
    const pillH = compact ? 29 : 32;

    return `
      <g class="bp-part-label">
        <rect x="${round2(cx - pillW / 2)}" y="${round2(cy - pillH / 2)}" width="${round2(pillW)}" height="${pillH}" rx="4" fill="#FAF7F0" fill-opacity="0.9" stroke="#C8BEAC" stroke-width="0.8" />
        <text x="${round2(cx)}" y="${round2(cy - 3)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${fontSizeName}" font-weight="700" fill="#221F1B">${escapeXml(cleanName)}</text>
        <text x="${round2(cx)}" y="${round2(cy + 10.5)}" text-anchor="middle" font-family="${FONT_MONO}" font-size="${fontSizeDim}" font-weight="500" fill="#5E584F">${escapeXml(dimText)}</text>
      </g>`;
  }

  // Case 2: Horizontal board / strip (wide enough, short height)
  if (screenW >= 54 && screenH >= 13) {
    const maxChars = Math.max(7, Math.floor((screenW - 10) / 6));
    const fullInline = `${part.name} (${dimText})`;
    const label =
      fullInline.length <= maxChars
        ? fullInline
        : truncateText(part.name, maxChars);
    const pillW = Math.min(screenW - 4, Math.max(44, label.length * 5.9 + 10));
    const pillH = Math.min(screenH - 2, 16);

    return `
      <g class="bp-part-label">
        <rect x="${round2(cx - pillW / 2)}" y="${round2(cy - pillH / 2)}" width="${round2(pillW)}" height="${round2(pillH)}" rx="3" fill="#FAF7F0" fill-opacity="0.88" />
        <text x="${round2(cx)}" y="${round2(cy + 3.5)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="9.5" font-weight="600" fill="#221F1B">${escapeXml(label)}</text>
      </g>`;
  }

  // Case 3: Vertical upright board / panel seen edge-on (tall enough, narrow width)
  if (screenH >= 54 && screenW >= 13) {
    const maxChars = Math.max(7, Math.floor((screenH - 10) / 6));
    const fullInline = `${part.name} (${dimText})`;
    const label =
      fullInline.length <= maxChars
        ? fullInline
        : truncateText(part.name, maxChars);
    const pillW = Math.min(screenH - 4, Math.max(44, label.length * 5.9 + 10));
    const pillH = Math.min(screenW - 2, 16);

    return `
      <g class="bp-part-label" transform="translate(${round2(cx)}, ${round2(cy)}) rotate(-90)">
        <rect x="${round2(-pillW / 2)}" y="${round2(-pillH / 2)}" width="${round2(pillW)}" height="${round2(pillH)}" rx="3" fill="#FAF7F0" fill-opacity="0.88" />
        <text x="0" y="3.5" text-anchor="middle" font-family="${FONT_SANS}" font-size="9.5" font-weight="600" fill="#221F1B">${escapeXml(label)}</text>
      </g>`;
  }

  return '';
}

function renderPlaneViewport(options: ViewportRenderOptions): string {
  const {
    boxX,
    boxY,
    boxW,
    boxH,
    parts,
    plane,
    unit,
    showFrameHeader,
    compactLabels,
    overrideMapping,
  } = options;

  const meta = PLANE_META[plane];
  const headerH = showFrameHeader ? 38 : 0;
  const contentX = boxX;
  const contentY = boxY + headerH;
  const contentW = boxW;
  const contentH = boxH - headerH;

  const sortedParts = sortVisiblePartsForPlane(parts, plane);
  const bounds = computePlaneViewBounds(sortedParts, plane);

  const axisSubtitle =
    plane === 'front'
      ? 'Width (X) × Height (Y)'
      : plane === 'side'
        ? 'Depth (Z) × Height (Y)'
        : 'Width (X) × Depth (Z)';

  const headerSvg = showFrameHeader
    ? `
      <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${headerH}" fill="#F3EEE3" stroke="#DDD5C7" stroke-width="1" />
      <text x="${boxX + 14}" y="${boxY + 24}" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="#221F1B">${escapeXml(meta.label.toUpperCase())}</text>
      <text x="${boxX + boxW - 14}" y="${boxY + 24}" text-anchor="end" font-family="${FONT_MONO}" font-size="11.5" font-weight="500" fill="#5E584F">${escapeXml(axisSubtitle)}</text>`
    : '';

  if (!bounds) {
    return `
      <g class="bp-viewport bp-viewport-${plane}">
        <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" fill="#FAF7F0" stroke="#C8BEAC" stroke-width="1.2" />
        ${headerSvg}
        <rect x="${contentX + 4}" y="${contentY + 4}" width="${contentW - 8}" height="${contentH - 8}" fill="url(#bp-drafting-dots)" />
        <text x="${round2(contentX + contentW / 2)}" y="${round2(contentY + contentH / 2)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="14" fill="#7A7267">No visible wooden pieces in ${escapeXml(meta.label)}</text>
      </g>`;
  }

  const padLeft = 56;
  const padRight = 84;
  const padTop = 36;
  const padBottom = 68;

  const innerW = Math.max(80, contentW - padLeft - padRight);
  const innerH = Math.max(80, contentH - padTop - padBottom);

  const spanU = Math.max(1, bounds.viewMaxU - bounds.viewMinU);
  const spanV = Math.max(1, bounds.viewMaxV - bounds.viewMinV);

  const autoScale = Math.min(innerW / spanU, innerH / spanV);
  const scale = overrideMapping ? overrideMapping.scale : autoScale;

  const drawW = spanU * scale;
  const drawH = spanV * scale;
  const originX = contentX + padLeft + (innerW - drawW) * 0.5;
  const originY = contentY + padTop + (innerH - drawH) * 0.5;

  const mapU = overrideMapping
    ? overrideMapping.mapU
    : (u: number) => originX + (u - bounds.viewMinU) * scale;
  const mapV = overrideMapping
    ? overrideMapping.mapV
    : (v: number) => originY + drawH - (v - bounds.viewMinV) * scale;

  // Floor datum line (v = 0 in front and side views)
  let datumSvg = '';
  if (plane === 'front' || plane === 'side') {
    const floorY = round2(mapV(0));
    const lineLeft = contentX + 18;
    const lineRight = contentX + contentW - 24;
    if (floorY >= contentY + 8 && floorY <= contentY + contentH - 8) {
      datumSvg = `
        <g class="bp-floor-datum">
          <rect x="${lineLeft}" y="${floorY}" width="${lineRight - lineLeft}" height="7" fill="url(#bp-floor-hatch)" opacity="0.7" />
          <line x1="${lineLeft}" y1="${floorY}" x2="${lineRight}" y2="${floorY}" stroke="#8C7F6E" stroke-width="1.4" stroke-dasharray="6 3" />
          <rect x="${lineLeft}" y="${round2(floorY - 19)}" width="118" height="16" rx="3" fill="#F3EEE3" stroke="#C8BEAC" stroke-width="0.9" />
          <text x="${lineLeft + 59}" y="${round2(floorY - 7.5)}" text-anchor="middle" font-family="${FONT_MONO}" font-size="9.5" font-weight="600" fill="#5E584F">FLOOR DATUM (0)</text>
        </g>`;
    }
  }

  // Render visible parts in proper depth order
  const partsSvgList: string[] = [];
  for (const part of sortedParts) {
    const preset = TEXTURE_MAP.get(part.texture) ?? TEXTURE_PRESETS[1];
    const outline = getPartWorldOutline2D(part, plane, 48);
    if (outline.length < 3) {
      continue;
    }

    const ptsAttr = outline
      .map((pt) => `${round2(mapU(pt.u))},${round2(mapV(pt.v))}`)
      .join(' ');

    const b = getPartBounds2D(part, plane);
    const sx1 = mapU(b.u);
    const sx2 = mapU(b.u + b.uSpan);
    const sy1 = mapV(b.v + b.vSpan);
    const sy2 = mapV(b.v);

    const screenW = Math.abs(sx2 - sx1);
    const screenH = Math.abs(sy2 - sy1);
    const cx = (sx1 + sx2) * 0.5;
    const cy = (sy1 + sy2) * 0.5;

    const labelSvg = renderPartCalloutLabel({
      part,
      cx,
      cy,
      screenW,
      screenH,
      uSpanMm: b.uSpan,
      vSpanMm: b.vSpan,
      unit,
      compact: compactLabels,
    });

    partsSvgList.push(`
      <g class="bp-part" data-part-id="${escapeXml(part.id)}">
        <polygon points="${ptsAttr}" fill="url(#bp-tex-${part.texture})" stroke="${preset.borderHex}" stroke-width="1.65" stroke-linejoin="round" />
        ${labelSvg}
      </g>`);
  }

  // Overall assembly dimension arrows
  const { uTitle, vTitle, uColor, vColor } = getOverallAxisNames(plane);
  const assemblyU1 = mapU(bounds.minPartU);
  const assemblyU2 = mapU(bounds.maxPartU);
  const assemblyVTop = mapV(bounds.maxPartV);
  const assemblyVBottom = mapV(bounds.minPartV);

  const floorOrBottomY =
    plane === 'front' || plane === 'side'
      ? Math.max(assemblyVBottom, mapV(0))
      : assemblyVBottom;

  const hArrowY = Math.min(contentY + contentH - 22, floorOrBottomY + 34);
  const vArrowX = Math.min(contentX + contentW - 28, assemblyU2 + 38);

  const uTotalMm = bounds.maxPartU - bounds.minPartU;
  const vTotalMm = bounds.maxPartV - bounds.minPartV;

  const hDimSvg = renderHorizontalDimensionArrow({
    x1: assemblyU1,
    x2: assemblyU2,
    yTarget: assemblyVBottom,
    yArrow: hArrowY,
    label: `${uTitle}: ${formatLength(uTotalMm, unit)}`,
    color: uColor,
  });

  const vDimSvg = renderVerticalDimensionArrow({
    yTop: assemblyVTop,
    yBottom: assemblyVBottom,
    xTarget: assemblyU2,
    xArrow: vArrowX,
    label: `${vTitle}: ${formatLength(vTotalMm, unit)}`,
    color: vColor,
  });

  // Edge orientation cues along viewport sides
  const edgeCuesSvg = `
    <text x="${contentX + 12}" y="${round2(contentY + contentH - 10)}" font-family="${FONT_SANS}" font-size="10" fill="#8A8277">← ${escapeXml(meta.leftEdgeLabel)}  •  ${escapeXml(meta.rightEdgeLabel)} →</text>`;

  return `
    <g class="bp-viewport bp-viewport-${plane}">
      <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" fill="#FAF7F0" stroke="#C8BEAC" stroke-width="1.2" />
      ${headerSvg}
      <rect x="${contentX + 2}" y="${contentY + 2}" width="${contentW - 4}" height="${contentH - 4}" fill="url(#bp-drafting-dots)" />
      ${datumSvg}
      ${partsSvgList.join('')}
      ${hDimSvg}
      ${vDimSvg}
      ${edgeCuesSvg}
    </g>`;
}

export function generateSinglePlaneSvg(
  parts: WoodPart[],
  plane: PlaneId,
  unit: DisplayUnit,
  title: string
): string {
  const meta = PLANE_META[plane];
  const visibleCount = parts.filter((p) => p.visible !== false).length;
  const cleanTitle = title.trim() || 'Untitled Woodagram Project';

  const headerSvg = `
    <g class="bp-title-header">
      <rect x="24" y="24" width="1152" height="78" fill="#F3EEE3" stroke="#C8BEAC" stroke-width="1.2" />
      <rect x="24" y="24" width="8" height="78" fill="#C85A28" />
      <text x="48" y="51" font-family="${FONT_SANS}" font-size="11" font-weight="700" letter-spacing="1.4" fill="#C85A28">WOODAGRAM CRAFT BLUEPRINT</text>
      <text x="48" y="79" font-family="${FONT_SANS}" font-size="22" font-weight="800" fill="#221F1B">${escapeXml(truncateText(cleanTitle, 52))}</text>

      <!-- Right metadata cells -->
      <line x1="720" y1="24" x2="720" y2="102" stroke="#DDD5C7" stroke-width="1" />
      <text x="738" y="48" font-family="${FONT_SANS}" font-size="10.5" font-weight="600" fill="#5E584F">ACTIVE VIEW</text>
      <text x="738" y="75" font-family="${FONT_SANS}" font-size="16" font-weight="700" fill="#221F1B">${escapeXml(meta.label)}</text>

      <line x1="930" y1="24" x2="930" y2="102" stroke="#DDD5C7" stroke-width="1" />
      <text x="948" y="48" font-family="${FONT_SANS}" font-size="10.5" font-weight="600" fill="#5E584F">UNITS</text>
      <text x="948" y="75" font-family="${FONT_MONO}" font-size="16" font-weight="700" fill="#221F1B">${escapeXml(unit.toUpperCase())}</text>

      <line x1="1040" y1="24" x2="1040" y2="102" stroke="#DDD5C7" stroke-width="1" />
      <text x="1058" y="48" font-family="${FONT_SANS}" font-size="10.5" font-weight="600" fill="#5E584F">PIECES</text>
      <text x="1058" y="75" font-family="${FONT_MONO}" font-size="16" font-weight="700" fill="#221F1B">${visibleCount}</text>
    </g>`;

  const viewportSvg = renderPlaneViewport({
    boxX: 24,
    boxY: 114,
    boxW: 1152,
    boxH: 712,
    parts,
    plane,
    unit,
    showFrameHeader: false,
    compactLabels: false,
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="850" viewBox="0 0 1200 850">
  ${buildBlueprintDefs()}
  <!-- Warm Vellum Sheet Background & Double Drafting Border -->
  <rect x="0" y="0" width="1200" height="850" fill="#FAF7F0" />
  <rect x="16" y="16" width="1168" height="818" fill="none" stroke="#C8BEAC" stroke-width="1.6" />
  ${headerSvg}
  ${viewportSvg}
</svg>`;
}

function formatBlueprintDate(isoString?: string): string {
  if (isoString) {
    const parsed = new Date(isoString);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return new Date().toISOString().slice(0, 10);
}

function renderTitleBlockAndCutListQuadrant(params: {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  project: WoodagramProject;
  stage: ProjectStage;
}): string {
  const { boxX, boxY, boxW, boxH, project, stage } = params;
  const visibleParts = stage.parts.filter((p) => p.visible !== false);
  const assembly = computeAssemblyBounds(visibleParts);
  const unit = project.unit;

  const overallDimsText = assembly
    ? `${formatLength(assembly.width, unit, false)} × ${formatLength(assembly.height, unit, false)} × ${formatLength(assembly.depth, unit)}`
    : '0 × 0 × 0';

  const dateText = formatBlueprintDate(project.updatedAt);
  const cleanTitle = project.title.trim() || 'Untitled Woodagram Project';
  const cleanStageName = stage.name.trim() || 'Main View';

  const titleCardH = 128;
  const tableY = boxY + titleCardH;
  const tableH = boxH - titleCardH;
  const tableHeaderH = 30;
  const rowH = 25;
  const maxDirectRows = Math.floor((tableH - tableHeaderH - 10) / rowH);
  const hasOverflow = visibleParts.length > maxDirectRows;
  const displayedParts = hasOverflow
    ? visibleParts.slice(0, Math.max(1, maxDirectRows - 1))
    : visibleParts;
  const remainingCount = visibleParts.length - displayedParts.length;

  const colNumX = boxX + 16;
  const colNameX = boxX + 48;
  const colFinishX = boxX + 318;
  const colDimRightX = boxX + boxW - 18;

  const rowsSvg: string[] = [];
  displayedParts.forEach((part, index) => {
    const rowTop = tableY + tableHeaderH + index * rowH;
    const preset = TEXTURE_MAP.get(part.texture) ?? TEXTURE_PRESETS[1];
    const dims = `${formatLength(part.width, unit, false)} × ${formatLength(part.height, unit, false)} × ${formatLength(part.depth, unit)}`;
    const stripeFill = index % 2 === 0 ? '#FFFFFF' : '#FAF7F0';

    rowsSvg.push(`
      <g class="bp-cutlist-row">
        <rect x="${boxX + 1}" y="${rowTop}" width="${boxW - 2}" height="${rowH}" fill="${stripeFill}" />
        <line x1="${boxX + 1}" y1="${rowTop + rowH}" x2="${boxX + boxW - 1}" y2="${rowTop + rowH}" stroke="#EAE3D7" stroke-width="0.9" />
        <text x="${colNumX}" y="${rowTop + 16.5}" font-family="${FONT_MONO}" font-size="11" fill="#7A7267">${index + 1}</text>
        <text x="${colNameX}" y="${rowTop + 16.5}" font-family="${FONT_SANS}" font-size="11.5" font-weight="600" fill="#221F1B">${escapeXml(truncateText(part.name, 34))}</text>
        <rect x="${colFinishX}" y="${rowTop + 6.5}" width="14" height="12" rx="2" fill="url(#bp-tex-${part.texture})" stroke="${preset.borderHex}" stroke-width="0.9" />
        <text x="${colFinishX + 20}" y="${rowTop + 16.5}" font-family="${FONT_SANS}" font-size="11" fill="#5E584F">${escapeXml(preset.label)}</text>
        <text x="${colDimRightX}" y="${rowTop + 16.5}" text-anchor="end" font-family="${FONT_MONO}" font-size="11" font-weight="600" fill="#221F1B">${escapeXml(dims)}</text>
      </g>`);
  });

  if (hasOverflow) {
    const rowTop = tableY + tableHeaderH + displayedParts.length * rowH;
    rowsSvg.push(`
      <g class="bp-cutlist-more">
        <rect x="${boxX + 1}" y="${rowTop}" width="${boxW - 2}" height="${rowH}" fill="#F3EEE3" />
        <text x="${round2(boxX + boxW / 2)}" y="${rowTop + 16.5}" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="600" fill="#5E584F">+ ${remainingCount} more piece${remainingCount === 1 ? '' : 's'} — export Cut List (.csv) for full spreadsheet</text>
      </g>`);
  }

  if (visibleParts.length === 0) {
    rowsSvg.push(`
      <text x="${round2(boxX + boxW / 2)}" y="${round2(tableY + tableH / 2)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="13" fill="#7A7267">No visible pieces in this stage yet</text>`);
  }

  return `
    <g class="bp-title-and-cutlist">
      <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" fill="#FFFFFF" stroke="#C8BEAC" stroke-width="1.2" />

      <!-- Title Block Header -->
      <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${titleCardH}" fill="#F3EEE3" stroke="#C8BEAC" stroke-width="1.2" />
      <rect x="${boxX}" y="${boxY}" width="8" height="${titleCardH}" fill="#C85A28" />
      <text x="${boxX + 22}" y="${boxY + 24}" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" letter-spacing="1.4" fill="#C85A28">WOODAGRAM 3-VIEW CRAFT BLUEPRINT &amp; CUT LIST</text>
      <text x="${boxX + 22}" y="${boxY + 52}" font-family="${FONT_SANS}" font-size="21" font-weight="800" fill="#221F1B">${escapeXml(truncateText(cleanTitle, 44))}</text>

      <!-- Metadata Strip inside Title Block -->
      <line x1="${boxX + 8}" y1="${boxY + 70}" x2="${boxX + boxW}" y2="${boxY + 70}" stroke="#DDD5C7" stroke-width="1" />

      <text x="${boxX + 22}" y="${boxY + 90}" font-family="${FONT_SANS}" font-size="10" font-weight="600" fill="#5E584F">VIEW / STAGE</text>
      <text x="${boxX + 22}" y="${boxY + 111}" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="#221F1B">${escapeXml(truncateText(cleanStageName, 26))}</text>

      <line x1="${boxX + 250}" y1="${boxY + 70}" x2="${boxX + 250}" y2="${boxY + titleCardH}" stroke="#DDD5C7" stroke-width="1" />
      <text x="${boxX + 266}" y="${boxY + 90}" font-family="${FONT_SANS}" font-size="10" font-weight="600" fill="#5E584F">OVERALL SIZE (W × H × D)</text>
      <text x="${boxX + 266}" y="${boxY + 111}" font-family="${FONT_MONO}" font-size="13" font-weight="700" fill="#221F1B">${escapeXml(overallDimsText)}</text>

      <line x1="${boxX + 556}" y1="${boxY + 70}" x2="${boxX + 556}" y2="${boxY + titleCardH}" stroke="#DDD5C7" stroke-width="1" />
      <text x="${boxX + 572}" y="${boxY + 90}" font-family="${FONT_SANS}" font-size="10" font-weight="600" fill="#5E584F">DATE &amp; PIECES</text>
      <text x="${boxX + 572}" y="${boxY + 111}" font-family="${FONT_MONO}" font-size="12.5" font-weight="600" fill="#221F1B">${escapeXml(dateText)} (${visibleParts.length})</text>

      <!-- Cut List Table Header -->
      <rect x="${boxX + 1}" y="${tableY}" width="${boxW - 2}" height="${tableHeaderH}" fill="#EAE3D5" />
      <line x1="${boxX}" y1="${tableY + tableHeaderH}" x2="${boxX + boxW}" y2="${tableY + tableHeaderH}" stroke="#C8BEAC" stroke-width="1.1" />
      <text x="${colNumX}" y="${tableY + 19.5}" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="#5E584F">#</text>
      <text x="${colNameX}" y="${tableY + 19.5}" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="#5E584F">PART NAME</text>
      <text x="${colFinishX}" y="${tableY + 19.5}" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="#5E584F">FINISH</text>
      <text x="${colDimRightX}" y="${tableY + 19.5}" text-anchor="end" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="#5E584F">W × H × D (${escapeXml(unit.toUpperCase())})</text>

      ${rowsSvg.join('')}
    </g>`;
}

export function generateThreeViewBlueprintSvg(
  project: WoodagramProject,
  stage: ProjectStage
): string {
  const leftX = 32;
  const leftW = 758;
  const rightX = 806;
  const rightW = 762;

  const topY = 32;
  const topH = 508;
  const bottomY = 556;
  const bottomH = 512;

  // Compute unified orthographic scale when proportions allow comfortable reading in all 3 views
  const visibleParts = stage.parts.filter((p) => p.visible !== false);
  const assembly = computeAssemblyBounds(visibleParts);

  let topMapping: ViewportRenderOptions['overrideMapping'];
  let frontMapping: ViewportRenderOptions['overrideMapping'];
  let sideMapping: ViewportRenderOptions['overrideMapping'];

  if (assembly) {
    const headerH = 38;
    const padLeft = 56;
    const padRight = 84;
    const padTop = 36;
    const padBottom = 68;

    const minX = assembly.minX;
    const maxX = assembly.maxX;
    const spanX = Math.max(1, maxX - minX);

    const viewMinY = Math.min(assembly.minY, 0);
    const viewMaxY = Math.max(assembly.maxY, 0);
    const spanY = Math.max(1, viewMaxY - viewMinY);

    const minZ = assembly.minZ;
    const maxZ = assembly.maxZ;
    const spanZ = Math.max(1, maxZ - minZ);

    const leftInnerW = leftW - padLeft - padRight;
    const rightInnerW = rightW - padLeft - padRight;
    const topInnerH = topH - headerH - padTop - padBottom;
    const bottomInnerH = bottomH - headerH - padTop - padBottom;

    const unifiedScale = Math.min(
      leftInnerW / spanX,
      topInnerH / spanZ,
      bottomInnerH / spanY,
      rightInnerW / spanZ
    );

    const smallestScreenSpan =
      Math.min(spanX, spanY, spanZ) * unifiedScale;

    // Use true orthographic projection alignment across quadrants whenever all 3 axes stay legible
    if (smallestScreenSpan >= 28) {
      const xOrigin = leftX + padLeft + (leftInnerW - spanX * unifiedScale) * 0.5;
      const mapSharedX = (x: number) => xOrigin + (x - minX) * unifiedScale;

      const zTopDrawH = spanZ * unifiedScale;
      const zTopOriginY =
        topY + headerH + padTop + (topInnerH - zTopDrawH) * 0.5;
      const mapTopZ = (z: number) =>
        zTopOriginY + zTopDrawH - (z - minZ) * unifiedScale;

      const yBottomDrawH = spanY * unifiedScale;
      const yBottomOriginY =
        bottomY + headerH + padTop + (bottomInnerH - yBottomDrawH) * 0.5;
      const mapSharedY = (y: number) =>
        yBottomOriginY + yBottomDrawH - (y - viewMinY) * unifiedScale;

      const zSideOriginX =
        rightX + padLeft + (rightInnerW - spanZ * unifiedScale) * 0.5;
      const mapSideZ = (z: number) =>
        zSideOriginX + (z - minZ) * unifiedScale;

      topMapping = {
        scale: unifiedScale,
        mapU: mapSharedX,
        mapV: mapTopZ,
      };
      frontMapping = {
        scale: unifiedScale,
        mapU: mapSharedX,
        mapV: mapSharedY,
      };
      sideMapping = {
        scale: unifiedScale,
        mapU: mapSideZ,
        mapV: mapSharedY,
      };
    }
  }

  const topViewSvg = renderPlaneViewport({
    boxX: leftX,
    boxY: topY,
    boxW: leftW,
    boxH: topH,
    parts: stage.parts,
    plane: 'top',
    unit: project.unit,
    showFrameHeader: true,
    compactLabels: true,
    overrideMapping: topMapping,
  });

  const frontViewSvg = renderPlaneViewport({
    boxX: leftX,
    boxY: bottomY,
    boxW: leftW,
    boxH: bottomH,
    parts: stage.parts,
    plane: 'front',
    unit: project.unit,
    showFrameHeader: true,
    compactLabels: true,
    overrideMapping: frontMapping,
  });

  const sideViewSvg = renderPlaneViewport({
    boxX: rightX,
    boxY: bottomY,
    boxW: rightW,
    boxH: bottomH,
    parts: stage.parts,
    plane: 'side',
    unit: project.unit,
    showFrameHeader: true,
    compactLabels: true,
    overrideMapping: sideMapping,
  });

  const titleAndCutListSvg = renderTitleBlockAndCutListQuadrant({
    boxX: rightX,
    boxY: topY,
    boxW: rightW,
    boxH: topH,
    project,
    stage,
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100">
  ${buildBlueprintDefs()}
  <!-- Warm Vellum Multi-View Blueprint Sheet -->
  <rect x="0" y="0" width="1600" height="1100" fill="#FAF7F0" />
  <rect x="18" y="18" width="1564" height="1064" fill="none" stroke="#C8BEAC" stroke-width="1.8" />
  ${topViewSvg}
  ${titleAndCutListSvg}
  ${frontViewSvg}
  ${sideViewSvg}
</svg>`;
}

function parseSvgIntrinsicSize(svgString: string): {
  width: number;
  height: number;
} {
  const widthMatch = svgString.match(/\bwidth="(\d+(?:\.\d+)?)"/);
  const heightMatch = svgString.match(/\bheight="(\d+(?:\.\d+)?)"/);
  const width = widthMatch ? Number(widthMatch[1]) : 1200;
  const height = heightMatch ? Number(heightMatch[1]) : 850;
  return {
    width: Number.isFinite(width) && width > 0 ? width : 1200,
    height: Number.isFinite(height) && height > 0 ? height : 850,
  };
}

export async function svgStringToPngBlob(
  svgString: string,
  widthPx?: number,
  heightPx?: number
): Promise<Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('PNG rendering requires a browser canvas environment.');
  }

  const intrinsic = parseSvgIntrinsicSize(svgString);
  const logicalWidth =
    typeof widthPx === 'number' && widthPx > 0 ? widthPx : intrinsic.width;
  const logicalHeight =
    typeof heightPx === 'number' && heightPx > 0 ? heightPx : intrinsic.height;

  // Render at 2x resolution for crisp print & Retina blueprint fidelity
  const pixelRatio = 2;
  const canvasWidth = Math.round(logicalWidth * pixelRatio);
  const canvasHeight = Math.round(logicalHeight * pixelRatio);

  const svgBlob = new Blob([svgString], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error('Could not rasterize SVG blueprint image.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for PNG export.');
    }

    ctx.fillStyle = '#FAF7F0';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to encode blueprint PNG image.'));
        }
      }, 'image/png');
    });

    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
