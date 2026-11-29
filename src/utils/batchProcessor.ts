import JSZip from 'jszip';
import {
  DitherType,
  ImageAdjustments,
  PalettePreset,
  RgbColor,
  ScreenModeDef,
} from '../types/qbasic';
import { applyAdjustments, processDithering } from './dithering';
import { applyAdjustmentsToImageData } from './colorFilters';
import { encodeBsave, BsavePackage, createVgaPaletteFile } from './bsave';
import { extractAdaptive256Palette } from './palettes';
import { generateQBasicLoaderCode } from './codeGenerators';

export type BatchItemStatus = 'pending' | 'processing' | 'done' | 'error';

export interface BatchItem {
  id: string;
  file: File;
  originalName: string;
  dosName: string;
  originalPreviewUrl: string;
  convertedPreviewUrl?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  bsavePkg?: BsavePackage;
  paletteUsed?: RgbColor[];
  status: BatchItemStatus;
  error?: string;
}

export interface BatchExportOptions {
  includeLoaderBas: boolean;
  includePalFiles: boolean;
  includePngPreviews: boolean;
  includeSlideshowBas: boolean;
}

/**
 * Sanitizes a filename to an authentic MS-DOS 8.3 base name (max 8 uppercase chars).
 * Automatically resolves collisions against an optional Set of already-used names.
 */
export function sanitizeDosBaseName(rawFilename: string, usedNames?: Set<string>): string {
  const withoutExt = rawFilename.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 8);
  const base = cleaned || 'IMAGE';

  if (!usedNames) {
    return base;
  }

  if (!usedNames.has(base)) {
    usedNames.add(base);
    return base;
  }

  for (let i = 1; i <= 999; i++) {
    const suffix = String(i);
    const prefixMaxLen = Math.max(1, 8 - suffix.length);
    const candidate = `${base.slice(0, prefixMaxLen)}${suffix}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }

  const fallback = `IMG${Math.floor(10000 + Math.random() * 89999)}`.slice(0, 8);
  usedNames.add(fallback);
  return fallback;
}

/**
 * Loads an image File into an offscreen HTMLCanvasElement.
 */
export function loadImageFileToCanvas(file: File): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Could not create 2D canvas context'));
          return;
        }
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(objectUrl);
        resolve(canvas);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Failed to decode image "${file.name}"`));
    };
    img.src = objectUrl;
  });
}

/**
 * Converts a single BatchItem using the current active settings.
 */
export async function processSingleBatchItem(
  item: BatchItem,
  screenMode: ScreenModeDef,
  palettePreset: PalettePreset,
  ditherType: DitherType,
  adjustments: ImageAdjustments,
  customPaletteOverride?: RgbColor[] | null
): Promise<{
  bsavePkg: BsavePackage;
  paletteUsed: RgbColor[];
  convertedPreviewUrl: string;
  sourceWidth: number;
  sourceHeight: number;
}> {
  const sourceCanvas = await loadImageFileToCanvas(item.file);

  let activePalette: RgbColor[] = customPaletteOverride ?? palettePreset.colors;
  if (!customPaletteOverride && palettePreset.id === '8bit_custom_optimized') {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = 160;
    tempCanvas.height = 100;
    const ctx = tempCanvas.getContext('2d')!;
    ctx.drawImage(sourceCanvas, 0, 0, 160, 100);
    const imgData = ctx.getImageData(0, 0, 160, 100);
    applyAdjustmentsToImageData(imgData, (r, g, b) => applyAdjustments(r, g, b, adjustments));
    activePalette = extractAdaptive256Palette(imgData);
  }

  const dithered = processDithering(
    sourceCanvas,
    screenMode.width,
    screenMode.height,
    activePalette,
    ditherType,
    adjustments
  );

  const bsavePkg = encodeBsave(dithered.indexedPixels, screenMode, item.dosName);

  // Render preview PNG data URL
  const outCanvas = document.createElement('canvas');
  outCanvas.width = dithered.width;
  outCanvas.height = dithered.height;
  const outCtx = outCanvas.getContext('2d')!;
  outCtx.putImageData(dithered.outputImageData, 0, 0);
  const convertedPreviewUrl = outCanvas.toDataURL('image/png');

  return {
    bsavePkg,
    paletteUsed: activePalette,
    convertedPreviewUrl,
    sourceWidth: sourceCanvas.width,
    sourceHeight: sourceCanvas.height,
  };
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Generates a QBasic slideshow script that cycles through all converted BSAVE files.
 */
function generateBatchSlideshowBas(
  items: BatchItem[],
  screenMode: ScreenModeDef,
  includePalFiles: boolean
): string {
  const doneItems = items.filter((i) => i.status === 'done' && i.bsavePkg);
  const count = doneItems.length;

  let screenInit = 'SCREEN 13';
  if (screenMode.id === 'screen1') screenInit = 'SCREEN 1: COLOR 0, 1';
  else if (screenMode.id === 'screen2') screenInit = 'SCREEN 2';
  else if (screenMode.id === 'screen11') screenInit = 'SCREEN 11';
  else if (screenMode.id === 'screen7') screenInit = 'SCREEN 7';
  else if (screenMode.id === 'screen12') screenInit = 'SCREEN 12';
  else if (screenMode.id === 'qb_array') screenInit = 'SCREEN 13';

  let code = `' =====================================================================
' QBASIC BATCH SLIDESHOW VIEWER
' Mode: ${screenMode.name}
' Images in batch: ${count}
' Press any key to advance to the next image (ESC to quit)
' =====================================================================

DEFINT A-Z
CLS
${screenInit}

`;

  if (screenMode.id === 'qb_array') {
    code += `DIM img%(32002)\n`;
  } else if (screenMode.id === 'screen7' || screenMode.id === 'screen12') {
    code += `' Note: Planar modes (SCREEN 7/12) use individual .BAS loaders for bitplane hardware.\n`;
  }

  code += `numFiles = ${count}
FOR idx = 1 TO numFiles
    READ bsvFile$
`;

  if (screenMode.id === 'screen13' && includePalFiles) {
    code += `    palFile$ = LEFT$(bsvFile$, LEN(bsvFile$) - 4) + ".PAL"
    OPEN palFile$ FOR BINARY AS #1
    IF LOF(1) = 768 THEN
        OUT &H3C8, 0
        palBuf$ = SPACE$(768)
        GET #1, , palBuf$
        FOR c = 1 TO 768
            OUT &H3C9, ASC(MID$(palBuf$, c, 1))
        NEXT c
    END IF
    CLOSE #1
`;
  }

  if (screenMode.id === 'qb_array') {
    code += `    DEF SEG = VARSEG(img%(0))
    BLOAD bsvFile$, VARPTR(img%(0))
    DEF SEG
    PUT (0, 0), img%, PSET
`;
  } else if (screenMode.id === 'screen7') {
    code += `    OPEN bsvFile$ FOR BINARY AS #1
    SEEK #1, 8
    DEF SEG = &HA000
    buf$ = SPACE$(8000)
    FOR plane = 0 TO 3
        OUT &H3C4, 2: OUT &H3C5, 2 ^ plane
        GET #1, , buf$
        FOR p = 0 TO 7999: POKE p, ASC(MID$(buf$, p + 1, 1)): NEXT p
    NEXT plane
    CLOSE #1
    OUT &H3C4, 2: OUT &H3C5, 15
    DEF SEG
`;
  } else if (screenMode.id === 'screen12') {
    code += `    OPEN bsvFile$ FOR BINARY AS #1
    SEEK #1, 8
    DEF SEG = &HA000
    buf$ = SPACE$(1600)
    FOR plane = 0 TO 3
        OUT &H3C4, 2: OUT &H3C5, 2 ^ plane
        FOR chunk = 0 TO 23
            GET #1, , buf$
            off = chunk * 1600
            FOR p = 0 TO 1599: POKE off + p, ASC(MID$(buf$, p + 1, 1)): NEXT p
        NEXT chunk
    NEXT plane
    CLOSE #1
    OUT &H3C4, 2: OUT &H3C5, 15
    DEF SEG
`;
  } else {
    code += `    DEF SEG = ${screenMode.segmentHex}
    BLOAD bsvFile$, 0
    DEF SEG
`;
  }

  code += `    DO
        k$ = INKEY$
    LOOP WHILE k$ = ""
    IF k$ = CHR$(27) THEN EXIT FOR
NEXT idx

SCREEN 0: WIDTH 80: CLS
PRINT "Slideshow complete."
END

' --- BATCH IMAGE FILENAMES ---
`;

  for (let i = 0; i < doneItems.length; i += 4) {
    const chunk = doneItems.slice(i, i + 4).map((it) => `"${it.bsavePkg!.filename}"`);
    code += `DATA ${chunk.join(', ')}\n`;
  }

  return code;
}

/**
 * Packages all converted BatchItems and optional loaders/previews into a single ZIP Blob.
 */
export async function buildBatchZipBundle(
  items: BatchItem[],
  screenMode: ScreenModeDef,
  palettePreset: PalettePreset,
  ditherType: DitherType,
  adjustments: ImageAdjustments,
  options: BatchExportOptions,
  isPaletteModified = false
): Promise<Blob> {
  const zip = new JSZip();
  const doneItems = items.filter((item) => item.status === 'done' && item.bsavePkg);
  const isCustomPalette = palettePreset.id === '8bit_custom_optimized' || isPaletteModified;

  const manifestLines: string[] = [];

  for (const item of doneItems) {
    const pkg = item.bsavePkg!;
    const baseName = pkg.filename.replace(/\.BSV$/i, '');

    // 1. Add .BSV binary
    zip.file(pkg.filename, pkg.fileBytes);

    // 2. Add individual .BAS loader if requested
    if (options.includeLoaderBas && item.paletteUsed) {
      const loaderCode = generateQBasicLoaderCode(
        screenMode,
        pkg.filename,
        item.paletteUsed,
        isCustomPalette
      );
      zip.file(`${baseName}.BAS`, loaderCode);
    }

    // 3. Add .PAL palette file if 8-bit and requested
    if (options.includePalFiles && screenMode.bitDepth === '8-bit' && item.paletteUsed) {
      const palBytes = createVgaPaletteFile(item.paletteUsed);
      zip.file(`${baseName}.PAL`, palBytes);
    }

    // 4. Add dithered PNG preview in previews/ subfolder if requested
    if (options.includePngPreviews && item.convertedPreviewUrl) {
      const pngBytes = dataUrlToUint8Array(item.convertedPreviewUrl);
      zip.file(`previews/${baseName}.PNG`, pngBytes);
    }

    manifestLines.push(
      `- ${pkg.filename.padEnd(12, ' ')} (${pkg.fileBytes.length.toLocaleString()} bytes)  <- ${item.originalName}`
    );
  }

  // 5. Optional SLIDESHOW.BAS
  if (options.includeSlideshowBas && doneItems.length > 0) {
    const slideshowCode = generateBatchSlideshowBas(
      doneItems,
      screenMode,
      options.includePalFiles && screenMode.bitDepth === '8-bit'
    );
    zip.file('SLIDESHOW.BAS', slideshowCode);
  }

  // 6. README.TXT
  const readme = `======================================================================
QBASIC BSAVE BATCH CONVERSION BUNDLE
Generated by QBasic BSAVE Converter
======================================================================

ACTIVE CONVERSION SETTINGS:
- Screen Mode:       ${screenMode.name}
- Bit Depth:         ${screenMode.bitDepth}
- Target Resolution: ${screenMode.width}x${screenMode.height}
- Palette Preset:    ${palettePreset.name}
- Dithering:         ${ditherType} (Strength: ${adjustments.ditherStrength}%)
- Scaling Mode:      ${adjustments.aspectMode}
- Color Filter:      ${adjustments.colorFilter}
- Adjustments:       Brightness=${adjustments.brightness}, Contrast=${adjustments.contrast}, Gamma=${adjustments.gamma}, Saturation=${adjustments.saturation}%, Invert=${adjustments.invert}

CONVERTED FILES (${doneItems.length}):
${manifestLines.join('\n')}

HOW TO RUN IN DOSBOX:
1. Extract the .BSV${options.includeLoaderBas ? ' and .BAS' : ''} files into your DOSBox folder (e.g. C:\\QBASIC).
2. Launch DOSBox and mount the folder:
     mount c c:\\qbasic
     c:
${
  options.includeSlideshowBas
    ? '3. Run the slideshow for all images:\n     qbasic /run SLIDESHOW.BAS\n'
    : options.includeLoaderBas
    ? `3. Run any image loader, for example:\n     qbasic /run ${doneItems[0]?.dosName || 'IMAGE'}.BAS\n`
    : ''
}======================================================================
`;
  zip.file('README.TXT', readme);

  return zip.generateAsync({ type: 'blob' });
}
