import { BitDepth, ImageAdjustments, PalettePreset, RgbColor } from '../types/qbasic';
import { applyAdjustments, colorDistanceSquared } from './dithering';
import { applyAdjustmentsToImageData } from './colorFilters';
import { PALETTE_PRESETS, STANDARD_VGA_256_PALETTE } from './palettes';

export interface PaletteSuggestion {
  id: string;
  name: string;
  badge: string;
  description: string;
  colors: RgbColor[];
  fitScore: number; // 0-100 perceptual fit estimate
  presetId?: string; // Set when suggestion corresponds to a built-in PalettePreset
  kind: 'frequent' | 'balanced' | 'vibrant' | 'preset';
}

interface ColorBucket {
  r: number;
  g: number;
  b: number;
  count: number;
  luma: number;
  saturation: number;
}

function getTargetPaletteSize(bitDepth: BitDepth): number {
  switch (bitDepth) {
    case '1-bit':
      return 2;
    case '2-bit':
      return 4;
    case '4-bit':
      return 16;
    case '8-bit':
      return 256;
  }
}

function computeLuminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function computeSaturation(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  if (max === min) return 0;
  const l = (max + min) / 2;
  const d = max - min;
  return d / (1 - Math.abs(2 * l - 1));
}

function extractColorBuckets(
  sourceCanvas: HTMLCanvasElement,
  adjustments: ImageAdjustments
): { buckets: ColorBucket[]; totalCount: number; avgSaturation: number } {
  const sampleW = 120;
  const sampleH = 80;
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = sampleW;
  tempCanvas.height = sampleH;
  const ctx = tempCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { buckets: [], totalCount: 0, avgSaturation: 0 };
  }

  ctx.drawImage(sourceCanvas, 0, 0, sampleW, sampleH);
  const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
  applyAdjustmentsToImageData(imgData, (r, g, b) => applyAdjustments(r, g, b, adjustments));

  const data = imgData.data;
  const map = new Map<
    number,
    { sumR: number; sumG: number; sumB: number; count: number }
  >();

  let totalCount = 0;
  let satSum = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 32) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    // 5-bit per channel clustering for fast accurate centroids
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const existing = map.get(key);
    if (existing) {
      existing.sumR += r;
      existing.sumG += g;
      existing.sumB += b;
      existing.count++;
    } else {
      map.set(key, { sumR: r, sumG: g, sumB: b, count: 1 });
    }

    totalCount++;
    satSum += computeSaturation(r, g, b);
  }

  const buckets: ColorBucket[] = [];
  map.forEach((entry) => {
    const r = Math.round(entry.sumR / entry.count);
    const g = Math.round(entry.sumG / entry.count);
    const b = Math.round(entry.sumB / entry.count);
    buckets.push({
      r,
      g,
      b,
      count: entry.count,
      luma: computeLuminance(r, g, b),
      saturation: computeSaturation(r, g, b),
    });
  });

  buckets.sort((a, b) => b.count - a.count);

  return {
    buckets,
    totalCount,
    avgSaturation: totalCount > 0 ? satSum / totalCount : 0,
  };
}

function selectDiverseColors(
  rankedBuckets: ColorBucket[],
  targetCount: number,
  initialMinDistSq: number,
  seedColors: ColorBucket[] = []
): RgbColor[] {
  const chosen: ColorBucket[] = [...seedColors.slice(0, targetCount)];

  const minThresholds = [
    initialMinDistSq,
    Math.round(initialMinDistSq * 0.45),
    Math.round(initialMinDistSq * 0.15),
    0,
  ];

  for (const threshold of minThresholds) {
    if (chosen.length >= targetCount) break;
    for (const candidate of rankedBuckets) {
      if (chosen.length >= targetCount) break;

      let tooClose = false;
      for (const existing of chosen) {
        const distSq = colorDistanceSquared(
          candidate.r,
          candidate.g,
          candidate.b,
          existing.r,
          existing.g,
          existing.b
        );
        if (distSq <= threshold) {
          tooClose = true;
          break;
        }
      }

      if (!tooClose) {
        chosen.push(candidate);
      }
    }
  }

  // Fallback fill if source image had fewer unique colors than targetCount
  let fallbackIdx = 0;
  while (chosen.length < targetCount) {
    const fallback = STANDARD_VGA_256_PALETTE[fallbackIdx % STANDARD_VGA_256_PALETTE.length];
    const exists = chosen.some(
      (c) => c.r === fallback.r && c.g === fallback.g && c.b === fallback.b
    );
    if (!exists || fallbackIdx >= STANDARD_VGA_256_PALETTE.length) {
      chosen.push({
        r: fallback.r,
        g: fallback.g,
        b: fallback.b,
        count: 0,
        luma: computeLuminance(fallback.r, fallback.g, fallback.b),
        saturation: computeSaturation(fallback.r, fallback.g, fallback.b),
      });
    }
    fallbackIdx++;
  }

  // Sort darkest to brightest so index #0 stays background/darkest
  const sorted = chosen.slice(0, targetCount).sort((a, b) => a.luma - b.luma);

  return sorted.map((c, idx) => ({
    r: c.r,
    g: c.g,
    b: c.b,
    name: `Auto #${idx}`,
    qbasicIndex: idx,
  }));
}

function computePaletteFitScore(buckets: ColorBucket[], totalCount: number, palette: RgbColor[]): number {
  if (buckets.length === 0 || totalCount === 0 || palette.length === 0) return 0;

  // Evaluate top 180 buckets (covers >95% of image area cleanly & quickly)
  const sampleBuckets = buckets.slice(0, 180);
  let weightedErr = 0;
  let weightSum = 0;

  for (const b of sampleBuckets) {
    let bestDistSq = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i];
      const d = colorDistanceSquared(b.r, b.g, b.b, p.r, p.g, p.b);
      if (d < bestDistSq) {
        bestDistSq = d;
        if (d === 0) break;
      }
    }
    weightedErr += bestDistSq * b.count;
    weightSum += b.count;
  }

  if (weightSum === 0) return 0;
  const rmsError = Math.sqrt(weightedErr / weightSum);
  // Perceptual Redmean RMS ~0 is 99%, ~180+ is poor
  const score = Math.round(Math.max(12, Math.min(99, 100 - rmsError * 0.24)));
  return score;
}

export function generatePaletteSuggestions(
  sourceCanvas: HTMLCanvasElement | null,
  adjustments: ImageAdjustments,
  bitDepth: BitDepth
): PaletteSuggestion[] {
  if (!sourceCanvas) return [];

  const targetCount = getTargetPaletteSize(bitDepth);
  const { buckets, totalCount, avgSaturation } = extractColorBuckets(sourceCanvas, adjustments);
  if (buckets.length === 0) return [];

  const baseDistSq =
    targetCount === 2
      ? 14000
      : targetCount === 4
      ? 7200
      : targetCount === 16
      ? 1800
      : 120;

  const suggestions: PaletteSuggestion[] = [];

  // 1. Top Most-Frequent Colors
  const frequentColors = selectDiverseColors(buckets, targetCount, baseDistSq);
  suggestions.push({
    id: `suggest_${bitDepth}_frequent`,
    name: `Top ${targetCount} Frequent Colors`,
    badge: 'Most Frequent',
    description: 'Extracted directly from the dominant pixel clusters in your image.',
    colors: frequentColors,
    fitScore: computePaletteFitScore(buckets, totalCount, frequentColors),
    kind: 'frequent',
  });

  // 2. Contrast-Balanced Fit (Anchor darkest + brightest dominant tones)
  const significantBuckets = buckets.filter((b) => b.count >= Math.max(2, totalCount * 0.002));
  const rangePool = significantBuckets.length >= 2 ? significantBuckets : buckets;
  const darkest = rangePool.reduce((min, b) => (b.luma < min.luma ? b : min), rangePool[0]);
  const brightest = rangePool.reduce((max, b) => (b.luma > max.luma ? b : max), rangePool[0]);
  const seeds =
    darkest === brightest
      ? [darkest]
      : [darkest, brightest];

  const balancedColors = selectDiverseColors(
    buckets,
    targetCount,
    Math.round(baseDistSq * 0.85),
    seeds
  );
  suggestions.push({
    id: `suggest_${bitDepth}_balanced`,
    name: targetCount === 2 ? 'Image Duotone Contrast' : 'Contrast-Balanced Fit',
    badge: 'Full Range',
    description: 'Anchors shadow and highlight extremes with frequent midtones.',
    colors: balancedColors,
    fitScore: computePaletteFitScore(buckets, totalCount, balancedColors),
    kind: 'balanced',
  });

  // 3. Vibrant Accent Fit (or Tonal Ramp if image is monochrome)
  if (avgSaturation >= 0.08 && targetCount > 2) {
    const vibrantRanked = [...buckets].sort((a, b) => {
      const scoreA = a.count * (1 + a.saturation * 2.4);
      const scoreB = b.count * (1 + b.saturation * 2.4);
      return scoreB - scoreA;
    });
    const vibrantColors = selectDiverseColors(
      vibrantRanked,
      targetCount,
      Math.round(baseDistSq * 0.9),
      [darkest]
    );
    suggestions.push({
      id: `suggest_${bitDepth}_vibrant`,
      name: 'Vibrant Accent Fit',
      badge: 'Color Pop',
      description: 'Boosts chromatic accents so focal highlights are preserved.',
      colors: vibrantColors,
      fitScore: computePaletteFitScore(buckets, totalCount, vibrantColors),
      kind: 'vibrant',
    });
  } else if (targetCount > 2) {
    // Tonal monochrome ramp sampled from dominant tint
    const tintedBucket = buckets[Math.min(1, buckets.length - 1)] || buckets[0];
    const tintR = tintedBucket.r || 220;
    const tintG = tintedBucket.g || 220;
    const tintB = tintedBucket.b || 220;
    const maxCh = Math.max(1, tintR, tintG, tintB);
    const normR = tintR / maxCh;
    const normG = tintG / maxCh;
    const normB = tintB / maxCh;

    const rampColors: RgbColor[] = Array.from({ length: targetCount }, (_, i) => {
      const t = i / (targetCount - 1);
      const base = Math.round(t * 255);
      return {
        r: Math.round(base * (0.7 + 0.3 * normR)),
        g: Math.round(base * (0.7 + 0.3 * normG)),
        b: Math.round(base * (0.7 + 0.3 * normB)),
        name: `Tone #${i}`,
        qbasicIndex: i,
      };
    });
    suggestions.push({
      id: `suggest_${bitDepth}_tonal`,
      name: 'Smooth Tonal Ramp',
      badge: 'Tonal',
      description: 'Evenly spaced luminance steps tuned to the image tint.',
      colors: rampColors,
      fitScore: computePaletteFitScore(buckets, totalCount, rampColors),
      kind: 'vibrant',
    });
  }

  // 4. Best-Matching Built-In Hardware Preset for this bit depth
  const candidatePresets: PalettePreset[] = PALETTE_PRESETS.filter(
    (p) => p.bitDepth === bitDepth && p.id !== '8bit_custom_optimized'
  );

  let bestPreset: { preset: PalettePreset; score: number } | null = null;
  for (const preset of candidatePresets) {
    const score = computePaletteFitScore(buckets, totalCount, preset.colors);
    if (!bestPreset || score > bestPreset.score) {
      bestPreset = { preset, score };
    }
  }

  if (bestPreset) {
    suggestions.push({
      id: `suggest_preset_${bestPreset.preset.id}`,
      name: bestPreset.preset.name,
      badge: 'Best Preset',
      description: 'Closest built-in hardware palette (no custom OUT &H3C8 needed).',
      colors: bestPreset.preset.colors,
      fitScore: bestPreset.score,
      presetId: bestPreset.preset.id,
      kind: 'preset',
    });
  }

  return suggestions;
}
