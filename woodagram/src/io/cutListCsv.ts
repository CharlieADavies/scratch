import { formatLength } from '../engine';
import {
  TEXTURE_PRESETS,
  type ProjectStage,
  type TextureId,
  type WoodagramProject,
} from '../types/project';

const TEXTURE_LABEL_MAP = new Map<TextureId, string>(
  TEXTURE_PRESETS.map((preset) => [preset.id, preset.label])
);

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (
    str.includes(',') ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r') ||
    str !== str.trim()
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatMmNumber(mm: number): string {
  const rounded = Math.round(mm * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function generateCutListCsv(
  project: WoodagramProject,
  stage: ProjectStage
): string {
  const unit = project.unit;
  const headers = [
    'Part Name',
    'Shape',
    'Finish',
    `Width (${unit})`,
    `Height (${unit})`,
    `Depth (${unit})`,
    'Width (mm)',
    'Height (mm)',
    'Depth (mm)',
    'X (mm)',
    'Y (mm)',
    'Z (mm)',
  ];

  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  const visibleParts = stage.parts.filter((part) => part.visible !== false);

  for (const part of visibleParts) {
    const finishLabel = TEXTURE_LABEL_MAP.get(part.texture) ?? part.texture;
    const row = [
      part.name,
      part.shape,
      finishLabel,
      formatLength(part.width, unit, false),
      formatLength(part.height, unit, false),
      formatLength(part.depth, unit, false),
      formatMmNumber(part.width),
      formatMmNumber(part.height),
      formatMmNumber(part.depth),
      formatMmNumber(part.x),
      formatMmNumber(part.y),
      formatMmNumber(part.z),
    ];
    rows.push(row.map(escapeCsvCell).join(','));
  }

  return rows.join('\n');
}
