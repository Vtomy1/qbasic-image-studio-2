import { ColorFilterId, ColorFilterPreset } from '../types/qbasic';

export const COLOR_FILTER_PRESETS: ColorFilterPreset[] = [
  {
    id: 'none',
    name: 'Original',
    category: 'none',
    description: 'No color filter applied (raw RGB input).',
    swatch: ['#64748b', '#cbd5e1'],
  },

  // Retro Film Presets
  {
    id: 'vintage_sepia',
    name: 'Sepia 1920',
    category: 'retro_film',
    description: 'Warm archival sepia tone with soft antique contrast.',
    swatch: ['#704214', '#e6c396'],
  },
  {
    id: 'kodachrome',
    name: 'Kodachrome 64',
    category: 'retro_film',
    description: 'Iconic 1970s slide film: warm reds, golden highlights, cool cyan shadows.',
    swatch: ['#b91c1c', '#f59e0b'],
  },
  {
    id: 'polaroid',
    name: 'Polaroid SX-70',
    category: 'retro_film',
    description: 'Instant film look with lifted creamy blacks and nostalgic warm/teal cast.',
    swatch: ['#0f766e', '#fde68a'],
  },
  {
    id: 'technicolor',
    name: 'Technicolor',
    category: 'retro_film',
    description: 'Punchy 1950s dye-transfer cinema colors with vibrant crimson & cyan separation.',
    swatch: ['#dc2626', '#06b6d4'],
  },
  {
    id: 'cross_process',
    name: 'Cross-Process',
    category: 'retro_film',
    description: '90s E-6 in C-41 chemical shift: lime/amber highlights & violet-blue shadows.',
    swatch: ['#4f46e5', '#bef264'],
  },
  {
    id: 'vhs_warm',
    name: '80s VHS Tape',
    category: 'retro_film',
    description: 'Magnetic tape warmth with soft magenta shadow bleed and faded highlights.',
    swatch: ['#a21caf', '#fb923c'],
  },

  // Monochrome Presets
  {
    id: 'mono_bw',
    name: 'Classic B&W',
    category: 'monochrome',
    description: 'Balanced perceptual luminance grayscale before dithering.',
    swatch: ['#18181b', '#f4f4f5'],
  },
  {
    id: 'mono_noir',
    name: 'Film Noir',
    category: 'monochrome',
    description: 'High-contrast silver gelatin S-curve with deep crushed shadows.',
    swatch: ['#000000', '#ffffff'],
  },
  {
    id: 'mono_red_filter',
    name: 'Red #25 B&W',
    category: 'monochrome',
    description: 'Red lens filter monochrome: dramatic dark skies and bright warm tones.',
    swatch: ['#450a0a', '#fca5a5'],
  },
  {
    id: 'mono_cyanotype',
    name: 'Cyanotype',
    category: 'monochrome',
    description: 'Prussian blue architectural blueprint monochrome.',
    swatch: ['#082f49', '#bae6fd'],
  },
  {
    id: 'mono_amber_crt',
    name: 'Amber P3',
    category: 'monochrome',
    description: 'Warm monochrome P3 amber CRT phosphor luminance.',
    swatch: ['#451a03', '#ffb000'],
  },
  {
    id: 'mono_green_crt',
    name: 'Green P1',
    category: 'monochrome',
    description: 'Classic monochrome P1 green terminal phosphor luminance.',
    swatch: ['#052e16', '#33ff33'],
  },
];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * Applies a Retro Film or Monochrome color shift to an RGB pixel prior to dithering.
 */
export function applyColorFilter(
  r: number,
  g: number,
  b: number,
  filterId: ColorFilterId
): [number, number, number] {
  if (filterId === 'none') {
    return [r, g, b];
  }

  switch (filterId) {
    case 'vintage_sepia': {
      const nr = r * 0.393 + g * 0.769 + b * 0.189;
      const ng = r * 0.349 + g * 0.686 + b * 0.168;
      const nb = r * 0.272 + g * 0.534 + b * 0.131;
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    case 'kodachrome': {
      // Rich warm midtones/highlights, slightly cool deep shadows, punchy contrast
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const contrast = 1.15;
      let nr = (r - 128) * contrast + 128;
      let ng = (g - 128) * contrast + 128;
      let nb = (b - 128) * contrast + 128;

      // Boost reds & golden warmth, cool darks slightly with cyan
      nr = nr * 1.08 + 10 * lum;
      ng = ng * 1.01 + 4 * (1 - lum);
      nb = nb * 0.88 + 12 * (1 - lum);
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    case 'polaroid': {
      // Lifted shadows (creamy floor), warm yellow highlights, subtle teal shadows
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const nr = r * 0.92 + 22 + 12 * lum;
      const ng = g * 0.94 + 18;
      const nb = b * 0.84 + 26 * (1 - lum);
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    case 'technicolor': {
      // Vivid 3-strip dye separation: high saturation + crimson/cyan bias
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      let nr = gray + (r - gray) * 1.48;
      let ng = gray + (g - gray) * 1.32;
      let nb = gray + (b - gray) * 1.42;
      // Subtle warm-red highlight & cyan-blue richness
      nr = nr * 1.06 + (r > g ? 8 : -4);
      ng = ng * 0.96 + (b > r ? 6 : 0);
      nb = nb * 1.04 + (b > g ? 8 : -6);
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    case 'cross_process': {
      // E-6 film in C-41: green-yellow highlights, blue-magenta shadows
      const t = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const nr = (r - 128) * 1.18 + 128 + (t > 0.5 ? 14 : 10);
      const ng = (g - 128) * 1.12 + 128 + (t > 0.45 ? 18 : -10);
      const nb = (b - 128) * 1.2 + 128 + (t < 0.5 ? 28 : -18);
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    case 'vhs_warm': {
      // 80s analog tape warmth + lifted magenta shadows
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const nr = r * 0.96 + 18;
      const ng = g * 0.88 + 10;
      const nb = b * 0.92 + 22 * (1 - lum * 0.5);
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    case 'mono_bw': {
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      return [clamp255(y), clamp255(y), clamp255(y)];
    }

    case 'mono_noir': {
      // Dramatic S-curve monochrome
      const yNorm = Math.max(0, Math.min(1, (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255));
      // Smoothstep-weighted contrast curve
      const sCurve = yNorm * yNorm * (3 - 2 * yNorm);
      const blended = (yNorm * 0.25 + sCurve * 0.75) * 255;
      const boosted = (blended - 128) * 1.25 + 124;
      const finalY = clamp255(boosted);
      return [finalY, finalY, finalY];
    }

    case 'mono_red_filter': {
      // #25 Red lens filter: darkens blue skies, brightens reds/oranges
      const y = 0.65 * r + 0.28 * g + 0.07 * b;
      const boosted = (y - 128) * 1.12 + 128;
      const finalY = clamp255(boosted);
      return [finalY, finalY, finalY];
    }

    case 'mono_cyanotype': {
      // Deep Prussian blue (#061a36) to pale ice cyan (#e2f6ff)
      const t = Math.max(0, Math.min(1, (0.299 * r + 0.587 * g + 0.114 * b) / 255));
      const nr = 6 + t * (226 - 6);
      const ng = 26 + t * (246 - 26);
      const nb = 64 + t * (255 - 64);
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    case 'mono_amber_crt': {
      // Map luminance to P3 amber phosphor (#120600 -> #ffb000 -> #ffe399)
      const t = Math.max(0, Math.min(1, (0.299 * r + 0.587 * g + 0.114 * b) / 255));
      const nr = t * 255;
      const ng = Math.pow(t, 1.05) * 176;
      const nb = t > 0.75 ? (t - 0.75) * 4 * 90 : 0;
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    case 'mono_green_crt': {
      // Map luminance to P1 green phosphor (#001204 -> #33ff33)
      const t = Math.max(0, Math.min(1, (0.299 * r + 0.587 * g + 0.114 * b) / 255));
      const nr = t > 0.7 ? (t - 0.7) * 3.33 * 90 : t * 40;
      const ng = Math.pow(t, 0.92) * 255;
      const nb = t > 0.7 ? (t - 0.7) * 3.33 * 90 : t * 40;
      return [clamp255(nr), clamp255(ng), clamp255(nb)];
    }

    default:
      return [r, g, b];
  }
}

/**
 * Helper to apply pre-processing adjustments onto an entire ImageData in place (used for adaptive palette sampling).
 */
export function applyAdjustmentsToImageData(
  imageData: ImageData,
  transformFn: (r: number, g: number, b: number) => [number, number, number]
): ImageData {
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const [nr, ng, nb] = transformFn(data[i], data[i + 1], data[i + 2]);
    data[i] = nr;
    data[i + 1] = ng;
    data[i + 2] = nb;
  }
  return imageData;
}
