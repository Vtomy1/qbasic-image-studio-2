import React, { useRef, useState } from 'react';
import {
  DitherType,
  ImageAdjustments,
  PalettePreset,
  RgbColor,
  ScreenModeDef,
} from '../types/qbasic';
import {
  BatchExportOptions,
  BatchItem,
  buildBatchZipBundle,
  loadImageFileToCanvas,
  processSingleBatchItem,
} from '../utils/batchProcessor';
import { COLOR_FILTER_PRESETS } from '../utils/colorFilters';
import {
  Archive,
  CheckCircle2,
  Eye,
  FilePlus,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  Trash2,
  Upload,
  X,
  AlertTriangle,
} from 'lucide-react';

interface BatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: BatchItem[];
  onAddFiles: (files: FileList | File[]) => void;
  onUpdateItem: (id: string, patch: Partial<BatchItem>) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
  onInspectInEditor: (canvas: HTMLCanvasElement, dosName: string) => void;
  screenMode: ScreenModeDef;
  palettePreset: PalettePreset;
  customPaletteOverride?: RgbColor[] | null;
  ditherType: DitherType;
  adjustments: ImageAdjustments;
}

export const BatchModal: React.FC<BatchModalProps> = ({
  isOpen,
  onClose,
  items,
  onAddFiles,
  onUpdateItem,
  onRemoveItem,
  onClearAll,
  onInspectInEditor,
  screenMode,
  palettePreset,
  customPaletteOverride,
  ditherType,
  adjustments,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef<boolean>(false);

  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });

  const [exportOptions, setExportOptions] = useState<BatchExportOptions>({
    includeLoaderBas: true,
    includePalFiles: true,
    includePngPreviews: true,
    includeSlideshowBas: true,
  });

  if (!isOpen) return null;

  // Detect duplicate DOS names in the current queue
  const nameCounts = new Map<string, number>();
  for (const item of items) {
    const clean = item.dosName.trim().toUpperCase() || 'IMAGE';
    nameCounts.set(clean, (nameCounts.get(clean) || 0) + 1);
  }
  const hasDuplicates = Array.from(nameCounts.values()).some((c) => c > 1);

  const doneCount = items.filter((i) => i.status === 'done').length;
  const pendingCount = items.filter((i) => i.status === 'pending' || i.status === 'error').length;
  const totalBytes = items.reduce(
    (sum, item) => sum + (item.status === 'done' && item.bsavePkg ? item.bsavePkg.fileBytes.length : 0),
    0
  );

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
      e.target.value = '';
    }
  };

  const runConversion = async (autoDownloadZip: boolean) => {
    if (items.length === 0 || isProcessing || isZipping) return;

    cancelRef.current = false;
    setIsProcessing(true);

    // Build working snapshot of items so we can pass completed items directly to zip builder
    const workingItems: BatchItem[] = items.map((it) => ({ ...it }));
    const toProcessIndices = workingItems
      .map((it, idx) => (it.status !== 'done' ? idx : -1))
      .filter((idx) => idx !== -1);

    setProgress({ current: 0, total: toProcessIndices.length });

    let completedInRun = 0;
    for (const idx of toProcessIndices) {
      if (cancelRef.current) break;

      const item = workingItems[idx];
      onUpdateItem(item.id, { status: 'processing', error: undefined });

      // Yield to browser paint loop so progress bar and status badges update smoothly
      await new Promise((r) => setTimeout(r, 10));

      try {
        const result = await processSingleBatchItem(
          item,
          screenMode,
          palettePreset,
          ditherType,
          adjustments,
          customPaletteOverride
        );

        const patch: Partial<BatchItem> = {
          status: 'done',
          bsavePkg: result.bsavePkg,
          paletteUsed: result.paletteUsed,
          convertedPreviewUrl: result.convertedPreviewUrl,
          sourceWidth: result.sourceWidth,
          sourceHeight: result.sourceHeight,
          error: undefined,
        };
        workingItems[idx] = { ...workingItems[idx], ...patch };
        onUpdateItem(item.id, patch);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Conversion failed';
        const patch: Partial<BatchItem> = { status: 'error', error: msg };
        workingItems[idx] = { ...workingItems[idx], ...patch };
        onUpdateItem(item.id, patch);
      }

      completedInRun++;
      setProgress({ current: completedInRun, total: toProcessIndices.length });
    }

    setIsProcessing(false);

    if (autoDownloadZip && !cancelRef.current) {
      const anyDone = workingItems.some((i) => i.status === 'done' && i.bsavePkg);
      if (anyDone) {
        await downloadZip(workingItems);
      }
    }
  };

  const downloadZip = async (sourceItems: BatchItem[] = items) => {
    setIsZipping(true);
    try {
      const blob = await buildBatchZipBundle(
        sourceItems,
        screenMode,
        palettePreset,
        ditherType,
        adjustments,
        exportOptions,
        Boolean(customPaletteOverride)
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `QBASIC_BATCH_${screenMode.id.toUpperCase()}.ZIP`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to build batch ZIP:', err);
    } finally {
      setIsZipping(false);
    }
  };

  const handleInspect = async (item: BatchItem) => {
    try {
      const canvas = await loadImageFileToCanvas(item.file);
      onInspectInEditor(canvas, item.dosName);
      onClose();
    } catch (err) {
      console.error('Failed to open item in editor:', err);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border-2 border-slate-700 rounded-2xl w-full max-w-5xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* DOS Window Title Bar */}
        <div className="bg-[#0000AA] px-4 py-2.5 flex items-center justify-between text-white font-mono text-xs border-b border-blue-400">
          <div className="flex items-center space-x-2">
            <Layers className="w-4 h-4 text-yellow-300" />
            <span className="font-bold tracking-wider text-yellow-200">
              QBASIC BATCH CONVERTER — MULTI-IMAGE TO BSAVE ZIP
            </span>
          </div>
          <button
            onClick={() => {
              if (isProcessing) cancelRef.current = true;
              onClose();
            }}
            className="text-slate-300 hover:text-white p-1 rounded hover:bg-red-600 transition-colors"
            title="Close Batch Converter"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Settings Summary Strip */}
        <div className="bg-slate-950 px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">Active Settings:</span>
            <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 font-semibold">
              {screenMode.name}
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
              {palettePreset.name.split('(')[0].trim()}
              {customPaletteOverride ? ' (Edited)' : ''}
            </span>
            <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {ditherType.replace('_', ' ')} ({adjustments.ditherStrength}%)
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              Scale: {adjustments.aspectMode}
            </span>
            {adjustments.colorFilter !== 'none' && (
              <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                Filter:{' '}
                {COLOR_FILTER_PRESETS.find((f) => f.id === adjustments.colorFilter)?.name ||
                  adjustments.colorFilter}
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-500">
            Close anytime to adjust settings in main editor
          </span>
        </div>

        {/* Main Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Multi-File Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isProcessing && fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-all ${
              isDragging
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-slate-700 hover:border-blue-500 bg-slate-950/60 hover:bg-slate-950'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFileInputChange}
              className="hidden"
            />
            <div className="flex flex-col items-center justify-center space-y-2">
              <div className="w-10 h-10 rounded-full bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <Upload className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-white">
                Drop multiple images here, or click to browse
              </div>
              <div className="text-xs font-mono text-slate-400">
                Supports PNG, JPG, GIF, WebP, BMP • Converts all queued images with current active settings
              </div>
            </div>
          </div>

          {/* Duplicate filename warning */}
          {hasDuplicates && (
            <div className="px-3 py-2 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-300 text-xs font-mono flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>
                Duplicate DOS filenames detected! Rename colliding entries below so files don&apos;t overwrite each other in the ZIP.
              </span>
            </div>
          )}

          {/* Queue Header & Actions */}
          {items.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <div className="flex items-center space-x-3 text-slate-300">
                <span>
                  Queue: <strong className="text-white">{items.length}</strong> image{items.length === 1 ? '' : 's'}
                </span>
                <span className="text-slate-600">•</span>
                <span className="text-emerald-400">
                  {doneCount} converted
                </span>
                {totalBytes > 0 && (
                  <>
                    <span className="text-slate-600">•</span>
                    <span className="text-amber-300">
                      {(totalBytes / 1024).toFixed(1)} KB total .BSV
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center space-x-2">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessing}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 rounded flex items-center gap-1.5 transition-colors border border-slate-700"
                >
                  <FilePlus className="w-3.5 h-3.5 text-blue-400" />
                  <span>Add More</span>
                </button>
                <button
                  onClick={onClearAll}
                  disabled={isProcessing}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-red-950/60 hover:text-red-300 disabled:opacity-50 text-slate-300 rounded flex items-center gap-1.5 transition-colors border border-slate-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Queue</span>
                </button>
              </div>
            </div>
          )}

          {/* Progress Bar (visible during conversion) */}
          {isProcessing && (
            <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-blue-300 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Converting image {Math.min(progress.current + 1, progress.total)} of {progress.total}...
                  </span>
                </span>
                <span className="text-slate-400">
                  {progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}%
                </span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-150"
                  style={{
                    width: `${
                      progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Queue Items List */}
          {items.length === 0 ? (
            <div className="py-10 text-center text-slate-500 font-mono text-xs flex flex-col items-center gap-2">
              <ImageIcon className="w-8 h-8 opacity-30" />
              <span>No images in batch queue yet. Upload multiple images above to get started.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-xl bg-slate-950/60 overflow-hidden">
              {items.map((item) => {
                const cleanName = item.dosName.trim().toUpperCase() || 'IMAGE';
                const isDup = (nameCounts.get(cleanName) || 0) > 1;

                return (
                  <div
                    key={item.id}
                    className="p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-slate-900/50 transition-colors"
                  >
                    {/* Thumbnails + Info */}
                    <div className="flex items-center space-x-3 min-w-0 flex-1">
                      <div className="flex items-center space-x-1.5 shrink-0">
                        <img
                          src={item.originalPreviewUrl}
                          alt={item.originalName}
                          className="w-12 h-10 object-cover rounded border border-slate-700 bg-black"
                          title="Original"
                        />
                        {item.convertedPreviewUrl && (
                          <>
                            <span className="text-slate-600 text-xs font-mono">→</span>
                            <img
                              src={item.convertedPreviewUrl}
                              alt={`${item.dosName} converted`}
                              className="w-12 h-10 object-contain rounded border border-emerald-500/40 bg-black"
                              style={{ imageRendering: 'pixelated' }}
                              title="Converted QBasic Output"
                            />
                          </>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-white truncate" title={item.originalName}>
                          {item.originalName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                          {item.sourceWidth && item.sourceHeight && (
                            <span>
                              {item.sourceWidth}×{item.sourceHeight} → {screenMode.width}×{screenMode.height}
                            </span>
                          )}
                          {item.status === 'done' && item.bsavePkg && (
                            <span className="text-emerald-400">
                              {item.bsavePkg.fileBytes.length.toLocaleString()} bytes
                            </span>
                          )}
                          {item.status === 'error' && (
                            <span className="text-red-400">{item.error || 'Error'}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* DOS 8.3 Filename Input + Status + Row Actions */}
                    <div className="flex items-center space-x-2.5 shrink-0">
                      <div className="flex items-center space-x-1 font-mono text-xs">
                        <input
                          type="text"
                          maxLength={8}
                          value={item.dosName}
                          disabled={isProcessing}
                          onChange={(e) => {
                            const val = e.target.value
                              .toUpperCase()
                              .replace(/[^A-Z0-9_-]/g, '')
                              .slice(0, 8);
                            onUpdateItem(item.id, {
                              dosName: val,
                              // Keep binary filename synced if already converted
                              bsavePkg: item.bsavePkg
                                ? {
                                    ...item.bsavePkg,
                                    filename: `${val || 'IMAGE'}.BSV`,
                                  }
                                : undefined,
                            });
                          }}
                          className={`w-24 bg-slate-900 border rounded px-2 py-1 text-xs font-mono focus:outline-none ${
                            isDup
                              ? 'border-amber-500 text-amber-300'
                              : 'border-slate-700 text-amber-300 focus:border-blue-500'
                          }`}
                          title="MS-DOS 8.3 Base Filename (max 8 chars)"
                        />
                        <span className="text-slate-500">.BSV</span>
                      </div>

                      {/* Status Pill */}
                      <div className="w-24 text-right font-mono text-[11px]">
                        {item.status === 'pending' && (
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                            Queued
                          </span>
                        )}
                        {item.status === 'processing' && (
                          <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 inline-flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Run</span>
                          </span>
                        )}
                        {item.status === 'done' && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Ready</span>
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30">
                            Failed
                          </span>
                        )}
                      </div>

                      <button
                        onClick={() => handleInspect(item)}
                        disabled={isProcessing}
                        className="p-1.5 text-slate-400 hover:text-blue-400 hover:bg-slate-800 rounded transition-colors disabled:opacity-40"
                        title="Load this image into Single Editor"
                      >
                        <Eye className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => onRemoveItem(item.id)}
                        disabled={isProcessing}
                        className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded transition-colors disabled:opacity-40"
                        title="Remove from queue"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer: Export Options & Action Buttons */}
        <div className="bg-slate-950 px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
          {/* Export Options Checkboxes */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-mono text-slate-300">
            <label className="flex items-center space-x-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={exportOptions.includeLoaderBas}
                onChange={(e) =>
                  setExportOptions((p) => ({ ...p, includeLoaderBas: e.target.checked }))
                }
                className="rounded accent-blue-500"
              />
              <span>.BAS Loaders</span>
            </label>

            {screenMode.bitDepth === '8-bit' && (
              <label className="flex items-center space-x-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportOptions.includePalFiles}
                  onChange={(e) =>
                    setExportOptions((p) => ({ ...p, includePalFiles: e.target.checked }))
                  }
                  className="rounded accent-blue-500"
                />
                <span>.PAL Palettes</span>
              </label>
            )}

            <label className="flex items-center space-x-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={exportOptions.includeSlideshowBas}
                onChange={(e) =>
                  setExportOptions((p) => ({ ...p, includeSlideshowBas: e.target.checked }))
                }
                className="rounded accent-blue-500"
              />
              <span>SLIDESHOW.BAS</span>
            </label>

            <label className="flex items-center space-x-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={exportOptions.includePngPreviews}
                onChange={(e) =>
                  setExportOptions((p) => ({ ...p, includePngPreviews: e.target.checked }))
                }
                className="rounded accent-blue-500"
              />
              <span>PNG Previews</span>
            </label>
          </div>

          {/* Primary Buttons */}
          <div className="flex items-center space-x-2">
            {isProcessing ? (
              <button
                onClick={() => {
                  cancelRef.current = true;
                }}
                className="px-3.5 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-mono font-bold transition-colors"
              >
                Cancel
              </button>
            ) : (
              <>
                {pendingCount > 0 && (
                  <button
                    onClick={() => runConversion(false)}
                    disabled={items.length === 0 || isZipping}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-lg text-xs font-mono font-semibold flex items-center gap-1.5 border border-slate-700 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Convert All ({pendingCount})</span>
                  </button>
                )}

                <button
                  onClick={() =>
                    pendingCount > 0 ? runConversion(true) : downloadZip(items)
                  }
                  disabled={items.length === 0 || isZipping}
                  className="px-4 py-2 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 disabled:opacity-40 text-white rounded-lg text-xs font-mono font-bold flex items-center gap-2 shadow-md transition-all"
                >
                  {isZipping ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Archive className="w-4 h-4" />
                  )}
                  <span>
                    {isZipping
                      ? 'Building ZIP...'
                      : pendingCount > 0
                      ? `Convert & Download .ZIP (${items.length})`
                      : `Download Batch .ZIP (${doneCount})`}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
