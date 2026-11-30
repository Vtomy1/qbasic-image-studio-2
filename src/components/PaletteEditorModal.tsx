import React, { useEffect, useRef, useState } from 'react';
import { PalettePreset, RgbColor, ScreenModeDef } from '../types/qbasic';
import { createGimpPaletteFile, createVgaPaletteFile } from '../utils/bsave';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  Download,
  Lock,
  Palette,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';

interface PaletteEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  palette: RgbColor[];
  basePalette: RgbColor[];
  palettePreset: PalettePreset;
  screenMode: ScreenModeDef;
  indexedPixels: Uint8Array | null;
  initialSelectedIndex?: number;
  baseFilename?: string;
  onApplyPalette: (newPalette: RgbColor[]) => void;
  onResetToPreset: () => void;
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

type SortKey = 'hue' | 'saturation' | 'brightness';
type SortDirection = 'asc' | 'desc';

interface DraftColor extends RgbColor {
  originalIndex: number;
}

function getColorMetrics(c: RgbColor) {
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;

  const saturation = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let hue = 0;
  if (d > 0) {
    if (max === r) {
      hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    } else if (max === g) {
      hue = ((b - r) / d + 2) * 60;
    } else {
      hue = ((r - g) / d + 4) * 60;
    }
  }

  const brightness = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  const isAchromatic = saturation < 0.03 || d < 0.02;

  return { hue, saturation, brightness, isAchromatic };
}

export const PaletteEditorModal: React.FC<PaletteEditorModalProps> = ({
  isOpen,
  onClose,
  palette,
  basePalette,
  palettePreset,
  screenMode,
  indexedPixels,
  initialSelectedIndex = 0,
  baseFilename = 'RETRO',
  onApplyPalette,
  onResetToPreset,
}) => {
  const [draftPalette, setDraftPalette] = useState<DraftColor[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [hexInput, setHexInput] = useState<string>('#000000');
  const [showUsedOnly, setShowUsedOnly] = useState<boolean>(false);
  const [swapTargetIndex, setSwapTargetIndex] = useState<number>(1);
  const [activeSort, setActiveSort] = useState<{ key: SortKey; dir: SortDirection } | null>(null);
  const [lockIndexZero, setLockIndexZero] = useState<boolean>(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState<boolean>(false);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  // Sync draft palette when modal opens
  useEffect(() => {
    if (isOpen) {
      const cloned: DraftColor[] = palette.map((c, idx) => ({
        ...c,
        qbasicIndex: c.qbasicIndex ?? idx,
        originalIndex: idx,
      }));
      setDraftPalette(cloned);
      const safeIdx = Math.min(Math.max(0, initialSelectedIndex), Math.max(0, cloned.length - 1));
      setSelectedIndex(safeIdx);
      setSwapTargetIndex(safeIdx === 0 && cloned.length > 1 ? 1 : 0);
      if (cloned[safeIdx]) {
        setHexInput(rgbToHex(cloned[safeIdx].r, cloned[safeIdx].g, cloned[safeIdx].b));
      }
      setShowUsedOnly(false);
      setActiveSort(null);
      setIsExportMenuOpen(false);
      setExportSuccess(null);
    }
  }, [isOpen, palette, initialSelectedIndex]);

  // Close export dropdown on outside click
  useEffect(() => {
    if (!isExportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setIsExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isExportMenuOpen]);

  // Compute pixel usage counts per index
  const colorCounts = React.useMemo(() => {
    const map = new Map<number, number>();
    if (!indexedPixels) return map;
    for (let i = 0; i < indexedPixels.length; i++) {
      const idx = indexedPixels[i];
      map.set(idx, (map.get(idx) || 0) + 1);
    }
    return map;
  }, [indexedPixels]);

  if (!isOpen || draftPalette.length === 0) return null;

  const activeColor = draftPalette[selectedIndex] || draftPalette[0];
  const baseColor = basePalette[selectedIndex] || activeColor;
  const isIndexModified =
    activeColor.r !== baseColor.r ||
    activeColor.g !== baseColor.g ||
    activeColor.b !== baseColor.b;

  const modifiedCount = draftPalette.filter((c, i) => {
    const b = basePalette[i];
    return b && (c.r !== b.r || c.g !== b.g || c.b !== b.b);
  }).length;

  const selectIndex = (idx: number) => {
    setSelectedIndex(idx);
    const c = draftPalette[idx];
    if (c) {
      setHexInput(rgbToHex(c.r, c.g, c.b));
    }
  };

  const updateColorAtIndex = (idx: number, patch: Partial<RgbColor>) => {
    setDraftPalette((prev) =>
      prev.map((c, i) => {
        if (i !== idx) return c;
        const updated = { ...c, ...patch, qbasicIndex: idx };
        if (idx === selectedIndex) {
          setHexInput(rgbToHex(updated.r, updated.g, updated.b));
        }
        return updated;
      })
    );
  };

  const handleHexChange = (val: string) => {
    setHexInput(val.toUpperCase());
    const parsed = hexToRgb(val);
    if (parsed) {
      updateColorAtIndex(selectedIndex, parsed);
    }
  };

  const handleVga6BitChange = (channel: 'r' | 'g' | 'b', val6: number) => {
    const clamped6 = Math.max(0, Math.min(63, val6));
    const val8 = Math.round((clamped6 / 63) * 255);
    updateColorAtIndex(selectedIndex, { [channel]: val8 });
  };

  const handleSwapColors = () => {
    if (swapTargetIndex === selectedIndex || swapTargetIndex < 0 || swapTargetIndex >= draftPalette.length) {
      return;
    }
    setDraftPalette((prev) => {
      const next = [...prev];
      const a = { ...next[selectedIndex], qbasicIndex: swapTargetIndex };
      const b = { ...next[swapTargetIndex], qbasicIndex: selectedIndex };
      next[selectedIndex] = b;
      next[swapTargetIndex] = a;
      setHexInput(rgbToHex(b.r, b.g, b.b));
      return next;
    });
    setActiveSort(null);
  };

  const handleRevertSelected = () => {
    updateColorAtIndex(selectedIndex, {
      r: baseColor.r,
      g: baseColor.g,
      b: baseColor.b,
      name: baseColor.name,
    });
  };

  const handleResetAllDraft = () => {
    const reset: DraftColor[] = basePalette.map((c, idx) => ({
      ...c,
      qbasicIndex: idx,
      originalIndex: idx,
    }));
    setDraftPalette(reset);
    setActiveSort(null);
    if (reset[selectedIndex]) {
      setHexInput(rgbToHex(reset[selectedIndex].r, reset[selectedIndex].g, reset[selectedIndex].b));
    }
  };

  const handleSortPalette = (key: SortKey, forcedDir?: SortDirection) => {
    const nextDir: SortDirection =
      forcedDir ?? (activeSort?.key === key && activeSort.dir === 'asc' ? 'desc' : 'asc');
    setActiveSort({ key, dir: nextDir });

    const selectedItem = draftPalette[selectedIndex];
    const startIdx = lockIndexZero && draftPalette.length > 1 ? 1 : 0;
    const lockedPrefix = draftPalette.slice(0, startIdx);
    const sortable = [...draftPalette.slice(startIdx)];

    sortable.sort((a, b) => {
      const ma = getColorMetrics(a);
      const mb = getColorMetrics(b);
      let cmp = 0;

      if (key === 'hue') {
        // Group grays/blacks/whites together before chromatic hues for clean rainbow order
        if (ma.isAchromatic !== mb.isAchromatic) {
          cmp = ma.isAchromatic ? -1 : 1;
        } else if (ma.isAchromatic && mb.isAchromatic) {
          cmp = ma.brightness - mb.brightness;
        } else {
          cmp = ma.hue - mb.hue;
          if (Math.abs(cmp) < 0.001) {
            cmp = ma.brightness - mb.brightness;
          }
        }
      } else if (key === 'saturation') {
        cmp = ma.saturation - mb.saturation;
        if (Math.abs(cmp) < 0.0001) {
          cmp = ma.hue - mb.hue || ma.brightness - mb.brightness;
        }
      } else {
        cmp = ma.brightness - mb.brightness;
        if (Math.abs(cmp) < 0.001) {
          cmp = ma.hue - mb.hue;
        }
      }

      return nextDir === 'asc' ? cmp : -cmp;
    });

    const merged: DraftColor[] = [...lockedPrefix, ...sortable].map((c, idx) => ({
      ...c,
      qbasicIndex: idx,
    }));

    setDraftPalette(merged);

    if (selectedItem) {
      const newSelectedIdx = merged.indexOf(selectedItem);
      const safeNewIdx = newSelectedIdx >= 0 ? newSelectedIdx : selectedIndex;
      setSelectedIndex(safeNewIdx);
      if (merged[safeNewIdx]) {
        setHexInput(rgbToHex(merged[safeNewIdx].r, merged[safeNewIdx].g, merged[safeNewIdx].b));
      }
    }
  };

  const dacR = Math.floor((activeColor.r / 255) * 63);
  const dacG = Math.floor((activeColor.g / 255) * 63);
  const dacB = Math.floor((activeColor.b / 255) * 63);
  const qbasicLongVal = dacB * 65536 + dacG * 256 + dacR;

  const visibleIndices = draftPalette
    .map((_, idx) => idx)
    .filter((idx) => !showUsedOnly || (colorCounts.get(draftPalette[idx].originalIndex) || 0) > 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border-2 border-slate-700 rounded-2xl w-full max-w-4xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* DOS Window Title Bar */}
        <div className="bg-[#0000AA] px-4 py-2.5 flex items-center justify-between text-white font-mono text-xs border-b border-blue-400">
          <div className="flex items-center space-x-2">
            <Palette className="w-4 h-4 text-yellow-300" />
            <span className="font-bold tracking-wider text-yellow-200">
              PALETTE EDITOR — INDEX-BASED COLOR DEFINITIONS
            </span>
          </div>
          <button
            onClick={onClose}
            className="text-slate-300 hover:text-white p-1 rounded hover:bg-red-600 transition-colors"
            title="Close Palette Editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Info Strip */}
        <div className="bg-slate-950 px-4 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">Base Preset:</span>
            <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 font-semibold">
              {palettePreset.name}
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              {draftPalette.length} Indices ({screenMode.bitDepth})
            </span>
            {modifiedCount > 0 && (
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {modifiedCount} modified
              </span>
            )}
          </div>

          {draftPalette.length > 16 && (
            <label className="flex items-center space-x-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showUsedOnly}
                onChange={(e) => setShowUsedOnly(e.target.checked)}
                className="rounded accent-blue-500"
              />
              <span>Show used indices only</span>
            </label>
          )}
        </div>

        {/* Main Editor Grid */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Left: Palette Index Swatches */}
          <div className="md:col-span-7 flex flex-col space-y-2">
            <div className="text-xs font-mono text-slate-400 flex items-center justify-between">
              <span>Select Palette Index (0 to {draftPalette.length - 1}):</span>
              <span className="text-slate-500">Click swatch to edit</span>
            </div>

            {/* Sort Toolbar */}
            {draftPalette.length > 2 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-lg text-[11px] font-mono">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-400 flex items-center gap-1 mr-0.5">
                    <ArrowUpDown className="w-3 h-3 text-blue-400" />
                    <span>Sort:</span>
                  </span>
                  {(['hue', 'saturation', 'brightness'] as SortKey[]).map((key) => {
                    const isActive = activeSort?.key === key;
                    const label =
                      key === 'hue' ? 'Hue' : key === 'saturation' ? 'Saturation' : 'Brightness';
                    return (
                      <button
                        key={key}
                        onClick={() => handleSortPalette(key)}
                        className={`px-2 py-1 rounded border flex items-center gap-1 transition-colors ${
                          isActive
                            ? 'bg-blue-600/25 border-blue-400 text-blue-200 font-semibold'
                            : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
                        }`}
                        title={`Sort palette by ${label.toLowerCase()} (click again to reverse)`}
                      >
                        <span>{label}</span>
                        {isActive &&
                          (activeSort.dir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-amber-300" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-amber-300" />
                          ))}
                      </button>
                    );
                  })}
                </div>

                <label
                  className="flex items-center space-x-1.5 text-slate-400 hover:text-slate-200 cursor-pointer select-none"
                  title="Keep Index #0 (background/border color) fixed while sorting remaining indices"
                >
                  <input
                    type="checkbox"
                    checked={lockIndexZero}
                    onChange={(e) => setLockIndexZero(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <Lock className="w-3 h-3 text-amber-400/80" />
                  <span>Lock #0</span>
                </label>
              </div>
            )}

            <div
              className={`p-2 bg-slate-950 border border-slate-800 rounded-xl overflow-y-auto max-h-[360px] ${
                draftPalette.length <= 4
                  ? 'grid grid-cols-2 gap-2'
                  : draftPalette.length <= 16
                  ? 'grid grid-cols-4 gap-2'
                  : 'grid grid-cols-8 sm:grid-cols-12 gap-1.5'
              }`}
            >
              {visibleIndices.map((idx) => {
                const c = draftPalette[idx];
                const b = basePalette[idx];
                const isSelected = idx === selectedIndex;
                const isEdited = b && (c.r !== b.r || c.g !== b.g || c.b !== b.b);
                const count = colorCounts.get(c.originalIndex) || 0;
                const hex = rgbToHex(c.r, c.g, c.b);

                if (draftPalette.length <= 16) {
                  // Rich labeled cards for 1-bit, 2-bit, 4-bit modes
                  return (
                    <button
                      key={idx}
                      onClick={() => selectIndex(idx)}
                      className={`p-2 rounded-lg border text-left transition-all flex flex-col space-y-1.5 ${
                        isSelected
                          ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50'
                          : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full font-mono text-[10px]">
                        <span className="font-bold text-slate-200">#{idx}</span>
                        {isEdited && (
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Modified" />
                        )}
                      </div>
                      <div
                        className="w-full h-7 rounded border border-white/15"
                        style={{ backgroundColor: hex }}
                      />
                      <div className="text-[10px] font-mono text-slate-400 truncate w-full">
                        {hex}
                      </div>
                      <div className="text-[9px] font-mono text-slate-500">
                        {count.toLocaleString()} px
                      </div>
                    </button>
                  );
                }

                // Compact high-density grid for 256-color mode
                return (
                  <button
                    key={idx}
                    onClick={() => selectIndex(idx)}
                    title={`Index #${idx} (${hex}) • ${count.toLocaleString()} px`}
                    className={`relative aspect-square rounded border transition-transform ${
                      isSelected
                        ? 'border-amber-300 ring-2 ring-amber-400 scale-110 z-10'
                        : isEdited
                        ? 'border-amber-500/80 hover:scale-110'
                        : 'border-slate-700/80 hover:scale-110'
                    }`}
                    style={{ backgroundColor: hex }}
                  >
                    <span className="sr-only">Index {idx}</span>
                    {isEdited && (
                      <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 border border-slate-950" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Selected Color Entry Inspector */}
          <div className="md:col-span-5 bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <div>
                <div className="text-xs font-mono font-bold text-amber-300">
                  Index #{selectedIndex} (&amp;H{selectedIndex.toString(16).toUpperCase().padStart(2, '0')})
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  Used by {(colorCounts.get(activeColor.originalIndex) || 0).toLocaleString()} pixels
                </div>
              </div>

              {isIndexModified && (
                <button
                  onClick={handleRevertSelected}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] font-mono flex items-center gap-1 border border-slate-700"
                  title="Revert this index to preset color"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Revert</span>
                </button>
              )}
            </div>

            {/* Color Picker + Hex + Original Comparison */}
            <div className="flex items-center gap-3">
              <div className="relative">
                <input
                  type="color"
                  value={rgbToHex(activeColor.r, activeColor.g, activeColor.b)}
                  onChange={(e) => {
                    const parsed = hexToRgb(e.target.value);
                    if (parsed) updateColorAtIndex(selectedIndex, parsed);
                  }}
                  className="w-14 h-14 rounded-lg cursor-pointer bg-transparent border border-slate-700 p-0.5"
                  title="Pick color visually"
                />
              </div>

              <div className="flex-1 space-y-1.5 font-mono text-xs">
                <label className="text-[10px] uppercase text-slate-400 block">Hex Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={7}
                    value={hexInput}
                    onChange={(e) => handleHexChange(e.target.value)}
                    className="w-28 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                  {isIndexModified && (
                    <div
                      className="w-6 h-6 rounded border border-slate-700 shrink-0"
                      style={{ backgroundColor: rgbToHex(baseColor.r, baseColor.g, baseColor.b) }}
                      title={`Original: ${rgbToHex(baseColor.r, baseColor.g, baseColor.b)}`}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* 8-Bit RGB Sliders (0-255) */}
            <div className="space-y-2.5 text-xs font-mono">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                RGB Channels (0–255)
              </div>

              {(['r', 'g', 'b'] as const).map((ch) => {
                const label = ch === 'r' ? 'Red' : ch === 'g' ? 'Green' : 'Blue';
                const accent =
                  ch === 'r'
                    ? 'accent-red-500 text-red-400'
                    : ch === 'g'
                    ? 'accent-emerald-500 text-emerald-400'
                    : 'accent-blue-500 text-blue-400';

                return (
                  <div key={ch} className="flex items-center gap-2">
                    <span className={`w-11 ${accent.split(' ')[1]}`}>{label}</span>
                    <input
                      type="range"
                      min="0"
                      max="255"
                      value={activeColor[ch]}
                      onChange={(e) =>
                        updateColorAtIndex(selectedIndex, { [ch]: Number(e.target.value) })
                      }
                      className={`flex-1 cursor-pointer ${accent.split(' ')[0]}`}
                    />
                    <input
                      type="number"
                      min="0"
                      max="255"
                      value={activeColor[ch]}
                      onChange={(e) =>
                        updateColorAtIndex(selectedIndex, {
                          [ch]: Math.max(0, Math.min(255, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right text-slate-200"
                    />
                  </div>
                );
              })}
            </div>

            {/* 6-Bit VGA DAC Registers (0-63) */}
            <div className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                <span>VGA DAC 6-Bit Registers (0–63)</span>
                <span className="text-emerald-400">
                  {dacR}, {dacG}, {dacB}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['r', 'g', 'b'] as const).map((ch) => {
                  const val6 = ch === 'r' ? dacR : ch === 'g' ? dacG : dacB;
                  return (
                    <div key={ch} className="flex items-center space-x-1">
                      <span className="text-slate-500 uppercase">{ch}:</span>
                      <input
                        type="number"
                        min="0"
                        max="63"
                        value={val6}
                        onChange={(e) => handleVga6BitChange(ch, Number(e.target.value) || 0)}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300 text-xs"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-800/80">
                QBasic: <code className="text-yellow-300">PALETTE {selectedIndex}, {qbasicLongVal}</code>
              </div>
            </div>

            {/* Swap Index Utility */}
            {draftPalette.length > 1 && (
              <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2 text-xs font-mono">
                <div className="flex items-center space-x-1.5 text-slate-400">
                  <span>Swap with #</span>
                  <input
                    type="number"
                    min="0"
                    max={draftPalette.length - 1}
                    value={swapTargetIndex}
                    onChange={(e) =>
                      setSwapTargetIndex(
                        Math.max(0, Math.min(draftPalette.length - 1, Number(e.target.value) || 0))
                      )
                    }
                    className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-slate-200"
                  />
                </div>
                <button
                  onClick={handleSwapColors}
                  disabled={swapTargetIndex === selectedIndex}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded flex items-center gap-1 border border-slate-700 transition-colors"
                >
                  <ArrowLeftRight className="w-3 h-3 text-blue-400" />
                  <span>Swap</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-slate-950 px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                handleResetAllDraft();
                onResetToPreset();
              }}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-mono flex items-center gap-1.5 border border-slate-700 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset to Preset Default</span>
            </button>

            {/* Export Palette (.PAL / .GPL) Dropdown */}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setIsExportMenuOpen((prev) => !prev)}
                className="px-3 py-1.5 bg-blue-600/20 hover:bg-blue-600/35 text-blue-200 rounded-lg text-xs font-mono font-semibold flex items-center gap-1.5 border border-blue-500/40 transition-colors"
                title="Export the current active palette as .PAL or .GPL"
              >
                <Download className="w-3.5 h-3.5 text-blue-300" />
                <span>{exportSuccess ? `Exported ${exportSuccess}` : 'Export Palette'}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-80" />
              </button>

              {isExportMenuOpen && (
                <div className="absolute left-0 bottom-full mb-2 w-64 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden z-50">
                  <div className="px-3 py-1.5 bg-slate-950 border-b border-slate-800 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Export Active Palette ({draftPalette.length} colors)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const stem =
                        baseFilename.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase() || 'PALETTE';
                      const palBytes = createVgaPaletteFile(draftPalette);
                      const blob = new Blob([palBytes as unknown as BlobPart], {
                        type: 'application/octet-stream',
                      });
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = `${stem}.PAL`;
                      document.body.appendChild(link);
                      link.click();
                      document.body.removeChild(link);
                      URL.revokeObjectURL(url);
                      setIsExportMenuOpen(false);
                      setExportSuccess(`${stem}.PAL`);
                      setTimeout(() => setExportSuccess(null), 2500);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 transition-colors border-b border-slate-800/80"
                  >
                    <div className="flex items-center justify-between text-xs font-mono font-bold text-amber-300">
                      <span>Download .PAL</span>
                      <span className="text-[10px] text-slate-400 font-normal">768 B</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                      VGA 6-bit DAC binary · DOS / QBasic / GrafX2
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const stem =
                        baseFilename.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase() || 'PALETTE';
                      const gplText = createGimpPaletteFile(
                        draftPalette,
                        `${palettePreset.name} (${screenMode.name})`
                      );
                      const blob = new Blob([gplText], { type: 'text/plain;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = `${stem}.GPL`;
                      document.body.appendChild(link);
                      link.click();
                      document.body.removeChild(link);
                      URL.revokeObjectURL(url);
                      setIsExportMenuOpen(false);
                      setExportSuccess(`${stem}.GPL`);
                      setTimeout(() => setExportSuccess(null), 2500);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-mono font-bold text-emerald-300">
                      <span>Download .GPL</span>
                      <span className="text-[10px] text-slate-400 font-normal">Text</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                      GIMP Palette · GIMP / Aseprite / Krita
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-mono transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={() => {
                const cleanPalette: RgbColor[] = draftPalette.map(
                  ({ originalIndex: _orig, ...rest }, idx) => ({
                    ...rest,
                    qbasicIndex: idx,
                  })
                );
                onApplyPalette(cleanPalette);
                onClose();
              }}
              className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 transition-colors shadow-md"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply Palette to BSAVE</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
