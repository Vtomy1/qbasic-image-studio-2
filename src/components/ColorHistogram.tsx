import React, { useMemo, useState } from 'react';
import { RgbColor, ScreenModeDef } from '../types/qbasic';
import { BarChart3, Palette, AlertTriangle, ArrowUpDown } from 'lucide-react';

interface ColorHistogramProps {
  palette: RgbColor[];
  indexedPixels: Uint8Array | null;
  screenMode: ScreenModeDef;
  onOpenPaletteEditor?: (initialIndex?: number) => void;
}

type HistogramOrder = 'index' | 'freq_desc' | 'freq_asc';
type HistogramFilter = 'all' | 'underused' | 'used';
type HistogramScale = 'linear' | 'log';

interface HistogramEntry {
  index: number;
  color: RgbColor;
  hex: string;
  count: number;
  percent: number;
  isUnused: boolean;
  isLowUsage: boolean; // > 0 and < 0.5% of pixels
}

function toHex(c: RgbColor): string {
  return (
    '#' +
    [c.r, c.g, c.b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export const ColorHistogram: React.FC<ColorHistogramProps> = ({
  palette,
  indexedPixels,
  screenMode,
  onOpenPaletteEditor,
}) => {
  const [order, setOrder] = useState<HistogramOrder>('index');
  const [filter, setFilter] = useState<HistogramFilter>('all');
  const [scale, setScale] = useState<HistogramScale>('log');
  const [hoveredEntry, setHoveredEntry] = useState<HistogramEntry | null>(null);

  const { entries, totalPixels, usedCount, unusedCount, lowUsageCount, maxCount } = useMemo(() => {
    const counts = new Uint32Array(palette.length);
    const total = indexedPixels ? indexedPixels.length : 0;

    if (indexedPixels) {
      for (let i = 0; i < indexedPixels.length; i++) {
        const idx = indexedPixels[i];
        if (idx < counts.length) {
          counts[idx]++;
        }
      }
    }

    let used = 0;
    let unused = 0;
    let low = 0;
    let max = 0;

    const list: HistogramEntry[] = palette.map((color, index) => {
      const count = counts[index] || 0;
      const percent = total > 0 ? (count / total) * 100 : 0;
      const isUnused = count === 0;
      const isLowUsage = count > 0 && percent < 0.5;

      if (isUnused) unused++;
      else used++;
      if (isLowUsage) low++;
      if (count > max) max = count;

      return {
        index,
        color,
        hex: toHex(color),
        count,
        percent,
        isUnused,
        isLowUsage,
      };
    });

    return {
      entries: list,
      totalPixels: total,
      usedCount: used,
      unusedCount: unused,
      lowUsageCount: low,
      maxCount: max,
    };
  }, [palette, indexedPixels]);

  const displayedEntries = useMemo(() => {
    let filtered = entries;
    if (filter === 'underused') {
      filtered = entries.filter((e) => e.isUnused || e.isLowUsage);
    } else if (filter === 'used') {
      filtered = entries.filter((e) => !e.isUnused);
    }

    const sorted = [...filtered];
    if (order === 'freq_desc') {
      sorted.sort((a, b) => b.count - a.count || a.index - b.index);
    } else if (order === 'freq_asc') {
      sorted.sort((a, b) => a.count - b.count || a.index - b.index);
    }
    return sorted;
  }, [entries, filter, order]);

  const underusedHighlights = useMemo(() => {
    return [...entries]
      .filter((e) => e.isUnused || e.isLowUsage)
      .sort((a, b) => a.count - b.count || a.index - b.index)
      .slice(0, 12);
  }, [entries]);

  if (!indexedPixels || palette.length === 0) {
    return null;
  }

  const getBarHeightPct = (count: number): number => {
    if (count === 0 || maxCount === 0) return 0;
    if (scale === 'log') {
      const val = Math.log10(count + 1) / Math.log10(maxCount + 1);
      return Math.max(4, Math.min(100, val * 100));
    }
    return Math.max(2, Math.min(100, (count / maxCount) * 100));
  };

  const isCompact = displayedEntries.length > 32;
  const activeInspect = hoveredEntry ?? (displayedEntries[0] || entries[0]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
      {/* Header Bar */}
      <div className="px-4 py-2.5 bg-slate-800/80 border-b border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <BarChart3 className="w-4 h-4 text-blue-400" />
          <span className="font-bold text-slate-100 tracking-wide">COLOR FREQUENCY HISTOGRAM</span>
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px]">
            {usedCount}/{palette.length} used
          </span>
          {unusedCount > 0 && (
            <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30 text-[11px]">
              {unusedCount} unused (0 px)
            </span>
          )}
          {lowUsageCount > 0 && (
            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px]">
              {lowUsageCount} rare (&lt;0.5%)
            </span>
          )}
        </div>

        {/* Sort, Filter, Scale Controls */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          {/* Order */}
          <div className="flex items-center bg-slate-900 border border-slate-700 rounded p-0.5">
            <ArrowUpDown className="w-3 h-3 text-slate-400 mx-1" />
            {(
              [
                { id: 'index', label: 'Index' },
                { id: 'freq_desc', label: 'Most' },
                { id: 'freq_asc', label: 'Least' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setOrder(opt.id)}
                className={`px-1.5 py-0.5 rounded transition-colors ${
                  order === opt.id
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title={
                  opt.id === 'index'
                    ? 'Sort by hardware palette index (0 to N-1)'
                    : opt.id === 'freq_desc'
                    ? 'Sort by highest pixel count first'
                    : 'Sort by lowest pixel count first (surface underused colors)'
                }
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Filter */}
          <div className="flex items-center bg-slate-900 border border-slate-700 rounded p-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'underused', label: 'Underused' },
                { id: 'used', label: 'Used' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setFilter(opt.id)}
                className={`px-1.5 py-0.5 rounded transition-colors ${
                  filter === opt.id
                    ? 'bg-amber-600/80 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title={
                  opt.id === 'all'
                    ? 'Show all palette indices'
                    : opt.id === 'underused'
                    ? 'Show only unused (0 px) and rare (<0.5%) indices'
                    : 'Show only indices with at least 1 pixel'
                }
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Linear / Log Scale */}
          <button
            onClick={() => setScale((s) => (s === 'log' ? 'linear' : 'log'))}
            className={`px-2 py-1 rounded border transition-colors ${
              scale === 'log'
                ? 'bg-indigo-600/25 border-indigo-500/50 text-indigo-200 font-semibold'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Toggle between Logarithmic scale (highlights rare colors) and Linear scale"
          >
            {scale === 'log' ? 'Log Scale' : 'Linear Scale'}
          </button>
        </div>
      </div>

      {/* Histogram Canvas / Bar Plot */}
      <div className="p-4 bg-slate-950 space-y-3">
        {/* Live Bar Inspection Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-800 text-xs font-mono">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-4 h-4 rounded border border-white/25 shrink-0"
              style={{ backgroundColor: activeInspect.hex }}
            />
            <span className="font-bold text-amber-300">
              #{activeInspect.index} (&amp;H
              {activeInspect.index.toString(16).toUpperCase().padStart(2, '0')})
            </span>
            <span className="text-slate-200 truncate">
              {activeInspect.color.name || activeInspect.hex}
            </span>
            <span className="text-slate-500 hidden sm:inline">{activeInspect.hex}</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-slate-200 font-semibold">
              {activeInspect.count.toLocaleString()} px
            </span>
            <span className="text-slate-400">
              ({activeInspect.percent.toFixed(2)}% of {totalPixels.toLocaleString()})
            </span>
            {activeInspect.isUnused ? (
              <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30 text-[10px]">
                UNUSED
              </span>
            ) : activeInspect.isLowUsage ? (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px]">
                UNDERUSED
              </span>
            ) : (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
                ACTIVE
              </span>
            )}
          </div>
        </div>

        {/* Bars Area */}
        {displayedEntries.length === 0 ? (
          <div className="h-32 flex items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs font-mono text-slate-400">
            No palette colors match the current filter ({screenMode.name}).
          </div>
        ) : (
          <div className="relative rounded-lg border border-slate-800 bg-[#080a0f] p-3">
            {/* Subtle horizontal reference grid */}
            <div className="relative h-36 flex items-end gap-[2px] w-full">
              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                <div className="border-t border-slate-800/70 w-full" />
                <div className="border-t border-slate-800/50 w-full" />
                <div className="border-t border-slate-800/50 w-full" />
                <div className="border-t border-slate-700/80 w-full" />
              </div>

              {displayedEntries.map((entry) => {
                const heightPct = getBarHeightPct(entry.count);
                const isHovered = hoveredEntry?.index === entry.index;

                return (
                  <button
                    key={entry.index}
                    type="button"
                    onMouseEnter={() => setHoveredEntry(entry)}
                    onFocus={() => setHoveredEntry(entry)}
                    onMouseLeave={() => setHoveredEntry(null)}
                    onClick={() => onOpenPaletteEditor?.(entry.index)}
                    className={`group relative flex-1 min-w-[2px] h-full flex flex-col justify-end items-center focus:outline-none ${
                      isHovered ? 'z-20' : 'z-10'
                    }`}
                    title={`#${entry.index} ${entry.color.name || entry.hex} • ${entry.count.toLocaleString()} px (${entry.percent.toFixed(2)}%) — Click to edit`}
                  >
                    {/* Bar fill */}
                    {entry.count > 0 ? (
                      <div
                        className={`w-full rounded-t-[2px] transition-all duration-100 ${
                          isHovered
                            ? 'ring-2 ring-amber-300 brightness-125'
                            : entry.isLowUsage
                            ? 'opacity-85 border-t border-amber-400/70'
                            : 'border-t border-white/25'
                        }`}
                        style={{
                          height: `${heightPct}%`,
                          backgroundColor: entry.hex,
                        }}
                      />
                    ) : (
                      /* Zero-pixel indicator notch at baseline */
                      <div
                        className={`w-full h-[3px] rounded-full transition-colors ${
                          isHovered ? 'bg-red-400 ring-2 ring-red-400/60' : 'bg-red-500/45'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* X-axis Swatch Strip & Labels */}
            {!isCompact ? (
              <div className="mt-2 flex gap-[2px] w-full">
                {displayedEntries.map((entry) => (
                  <button
                    key={entry.index}
                    type="button"
                    onMouseEnter={() => setHoveredEntry(entry)}
                    onMouseLeave={() => setHoveredEntry(null)}
                    onClick={() => onOpenPaletteEditor?.(entry.index)}
                    className="flex-1 min-w-0 flex flex-col items-center gap-1 group"
                  >
                    <span
                      className={`w-full h-2.5 rounded-sm border ${
                        entry.isUnused ? 'border-red-500/60 opacity-50' : 'border-slate-700'
                      }`}
                      style={{ backgroundColor: entry.hex }}
                    />
                    <span
                      className={`text-[9px] font-mono leading-none ${
                        entry.isUnused
                          ? 'text-red-400/80'
                          : entry.isLowUsage
                          ? 'text-amber-300'
                          : 'text-slate-400'
                      }`}
                    >
                      #{entry.index}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-500">
                <span>
                  {order === 'index'
                    ? `Index #${displayedEntries[0]?.index ?? 0}`
                    : order === 'freq_desc'
                    ? 'Highest Pixel Share'
                    : 'Lowest Pixel Share (0 px first)'}
                </span>
                <span>
                  Hover bar to inspect • Click bar to edit index in Palette Editor
                </span>
                <span>
                  {order === 'index'
                    ? `Index #${displayedEntries[displayedEntries.length - 1]?.index ?? 0}`
                    : order === 'freq_desc'
                    ? 'Lowest / Unused'
                    : 'Highest Pixel Share'}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Underused Palette Callout Row */}
        {(unusedCount > 0 || lowUsageCount > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-amber-300 flex items-center gap-1 mr-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Underused Indices:</span>
              </span>
              {underusedHighlights.map((entry) => (
                <button
                  key={entry.index}
                  type="button"
                  onMouseEnter={() => setHoveredEntry(entry)}
                  onMouseLeave={() => setHoveredEntry(null)}
                  onClick={() => onOpenPaletteEditor?.(entry.index)}
                  className={`px-1.5 py-0.5 rounded border flex items-center gap-1.5 transition-colors ${
                    entry.isUnused
                      ? 'bg-red-950/50 border-red-500/30 text-red-200 hover:border-red-400'
                      : 'bg-amber-950/40 border-amber-500/30 text-amber-200 hover:border-amber-400'
                  }`}
                  title={`Click to customize Index #${entry.index} in Palette Editor`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs border border-white/20"
                    style={{ backgroundColor: entry.hex }}
                  />
                  <span>#{entry.index}</span>
                  <span className="text-[10px] opacity-80">
                    ({entry.count === 0 ? '0 px' : `${entry.percent.toFixed(2)}%`})
                  </span>
                </button>
              ))}
              {unusedCount + lowUsageCount > underusedHighlights.length && (
                <span className="text-slate-500">
                  +{unusedCount + lowUsageCount - underusedHighlights.length} more
                </span>
              )}
            </div>

            {onOpenPaletteEditor && (
              <button
                type="button"
                onClick={() => onOpenPaletteEditor(underusedHighlights[0]?.index ?? 0)}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-blue-300 hover:text-amber-300 border border-slate-700 flex items-center gap-1.5 transition-colors shrink-0"
              >
                <Palette className="w-3 h-3" />
                <span>Reassign Underused</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
