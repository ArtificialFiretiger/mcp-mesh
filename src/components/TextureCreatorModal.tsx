/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useRef } from 'react';
import {
  Palette,
  Upload,
  Shuffle,
  Download,
  Bookmark,
  Trash2,
  Grid2x2,
  Square,
  Layers,
  Check,
  Sparkles,
  Image as ImageIcon,
} from 'lucide-react';
import { Scene3DObject } from '../types.ts';
import {
  ProceduralPattern,
  PATTERN_PRESETS,
  SavedTextureItem,
  generateProceduralTexture,
  processUploadedImage,
  loadTextureLibrary,
  saveTextureLibrary,
} from '../utils/proceduralTextures.ts';

export interface TextureApplyPayload {
  textureDataUrl: string | null;
  bumpMapDataUrl: string | null;
  textureName: string | null;
  textureRepeat: [number, number];
  bumpScale: number;
  roughness: number;
  metalness: number;
}

interface TextureCreatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedObject: Scene3DObject | null;
  totalObjects: number;
  onApplyToSelected: (payload: TextureApplyPayload) => void;
  onApplyToAll: (payload: TextureApplyPayload) => void;
}

export const TextureCreatorModal: React.FC<TextureCreatorModalProps> = ({
  isOpen,
  onClose,
  selectedObject,
  totalObjects,
  onApplyToSelected,
  onApplyToAll,
}) => {
  const [mode, setMode] = useState<'generate' | 'upload'>('generate');

  // Procedural generator state
  const [pattern, setPattern] = useState<ProceduralPattern>('brick');
  const [primaryColor, setPrimaryColor] = useState('#9f4a3c');
  const [secondaryColor, setSecondaryColor] = useState('#c9c2b8');
  const [accentColor, setAccentColor] = useState('#6e2e24');
  const [scale, setScale] = useState(4);
  const [grain, setGrain] = useState(0.35);
  const [seed, setSeed] = useState(42);
  const [resolution, setResolution] = useState<256 | 512>(256);

  // Active preview outputs
  const [textureName, setTextureName] = useState('Brick');
  const [colorDataUrl, setColorDataUrl] = useState<string>('');
  const [bumpDataUrl, setBumpDataUrl] = useState<string>('');
  const [includeBump, setIncludeBump] = useState(true);

  // Material & UV mapping controls
  const [repeatX, setRepeatX] = useState(2);
  const [repeatY, setRepeatY] = useState(2);
  const [bumpScale, setBumpScale] = useState(0.08);
  const [roughness, setRoughness] = useState(0.75);
  const [metalness, setMetalness] = useState(0.05);

  // Preview toggles
  const [previewTile2x2, setPreviewTile2x2] = useState(false);
  const [previewMap, setPreviewMap] = useState<'color' | 'bump'>('color');

  // Upload state
  const [cropSquare, setCropSquare] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadInfo, setUploadInfo] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Saved texture library
  const [library, setLibrary] = useState<SavedTextureItem[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Load saved library & initialize values from selected object on open
  useEffect(() => {
    if (!isOpen) return;
    setLibrary(loadTextureLibrary());
    if (selectedObject) {
      if (selectedObject.textureRepeat) {
        setRepeatX(selectedObject.textureRepeat[0]);
        setRepeatY(selectedObject.textureRepeat[1]);
      }
      if (typeof selectedObject.bumpScale === 'number') setBumpScale(selectedObject.bumpScale);
      if (typeof selectedObject.roughness === 'number') setRoughness(selectedObject.roughness);
      if (typeof selectedObject.metalness === 'number') setMetalness(selectedObject.metalness);
    }
    setFeedback(null);
    setUploadError(null);
  }, [isOpen, selectedObject?.id]);

  // Regenerate procedural texture when controls change in generate mode
  useEffect(() => {
    if (!isOpen || mode !== 'generate') return;
    const handle = window.setTimeout(() => {
      const result = generateProceduralTexture({
        pattern,
        primaryColor,
        secondaryColor,
        accentColor,
        scale,
        grain,
        seed,
        size: resolution,
      });
      setColorDataUrl(result.colorDataUrl);
      setBumpDataUrl(result.bumpDataUrl);
    }, 30);
    return () => window.clearTimeout(handle);
  }, [isOpen, mode, pattern, primaryColor, secondaryColor, accentColor, scale, grain, seed, resolution]);

  if (!isOpen) return null;

  const flashFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2200);
  };

  const handleSelectPreset = (presetId: ProceduralPattern) => {
    const preset = PATTERN_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    setMode('generate');
    setPattern(preset.id);
    setPrimaryColor(preset.primary);
    setSecondaryColor(preset.secondary);
    setAccentColor(preset.accent);
    setScale(preset.scale);
    setGrain(preset.grain);
    setRoughness(preset.roughness);
    setMetalness(preset.metalness);
    setBumpScale(preset.bumpScale);
    setTextureName(preset.label);
  };

  const handleProcessFile = async (file: File) => {
    setUploadError(null);
    setUploadInfo(null);
    if (!file.type.startsWith('image/')) {
      setUploadError('Please choose a valid PNG, JPG, or WebP image file.');
      return;
    }
    try {
      const res = await processUploadedImage(file, { maxSize: 512, cropSquare });
      setColorDataUrl(res.colorDataUrl);
      setBumpDataUrl(res.bumpDataUrl);
      setTextureName(file.name.replace(/\.[^.]+$/, '') || 'Uploaded Texture');
      setUploadInfo(`${file.name} (${res.width}×${res.height}px)`);
      setPreviewMap('color');
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to process image');
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleProcessFile(file);
  };

  const handleSaveToLibrary = () => {
    if (!colorDataUrl) return;
    const item: SavedTextureItem = {
      id: 'tex-' + Date.now().toString(36),
      name: textureName.trim() || 'Custom Texture',
      colorDataUrl,
      bumpDataUrl: includeBump ? bumpDataUrl : null,
      source: mode === 'upload' ? 'upload' : 'procedural',
      createdAt: new Date().toISOString(),
    };
    const next = [item, ...library];
    setLibrary(next);
    saveTextureLibrary(next);
    flashFeedback(`Saved "${item.name}" to library`);
  };

  const handleDeleteFromLibrary = (id: string) => {
    const next = library.filter(item => item.id !== id);
    setLibrary(next);
    saveTextureLibrary(next);
  };

  const handleLoadLibraryItem = (item: SavedTextureItem) => {
    setColorDataUrl(item.colorDataUrl);
    setBumpDataUrl(item.bumpDataUrl || '');
    setTextureName(item.name);
    setIncludeBump(Boolean(item.bumpDataUrl));
    setMode(item.source === 'upload' ? 'upload' : 'generate');
    flashFeedback(`Loaded "${item.name}"`);
  };

  const buildPayload = (): TextureApplyPayload => ({
    textureDataUrl: colorDataUrl || null,
    bumpMapDataUrl: includeBump && bumpDataUrl ? bumpDataUrl : null,
    textureName: textureName.trim() || 'Custom Texture',
    textureRepeat: [repeatX, repeatY],
    bumpScale,
    roughness,
    metalness,
  });

  const handleDownload = () => {
    const src = previewMap === 'bump' ? bumpDataUrl : colorDataUrl;
    if (!src) return;
    const a = document.createElement('a');
    a.href = src;
    const safeName = (textureName || 'texture').toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
    a.download = `${safeName}_${previewMap}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const activePreviewUrl = previewMap === 'bump' ? bumpDataUrl : colorDataUrl;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-hidden flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-indigo-400" />
            <div>
              <h3 className="font-semibold text-white text-sm sm:text-base">Texture Creator</h3>
              <p className="text-[11px] text-slate-400">
                {selectedObject
                  ? `Target: ${selectedObject.name} (${selectedObject.type})`
                  : 'Generate seamless procedural textures or upload your own image'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs">
              <button
                onClick={() => setMode('generate')}
                className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                  mode === 'generate' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate</span>
              </button>
              <button
                onClick={() => setMode('upload')}
                className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                  mode === 'upload' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Image</span>
              </button>
            </div>

            <button
              onClick={onClose}
              className="text-slate-400 hover:text-white text-xs px-2.5 py-1.5 rounded-lg hover:bg-slate-800"
            >
              ✕ Close
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Left: Preview & Material Settings */}
          <div className="md:col-span-5 space-y-4">
            {/* Texture Name */}
            <div>
              <label className="text-[11px] font-mono text-slate-400 block mb-1">Texture Label</label>
              <input
                type="text"
                value={textureName}
                onChange={(e) => setTextureName(e.target.value)}
                placeholder="e.g. Red Brick Wall"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Live Preview Box */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                  <button
                    onClick={() => setPreviewMap('color')}
                    className={`px-2 py-0.5 rounded font-medium ${previewMap === 'color' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
                  >
                    Color Map
                  </button>
                  <button
                    onClick={() => setPreviewMap('bump')}
                    className={`px-2 py-0.5 rounded font-medium ${previewMap === 'bump' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
                  >
                    Bump Map
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setPreviewTile2x2(false)}
                    className={`p-1 rounded border ${!previewTile2x2 ? 'border-indigo-500 text-indigo-300 bg-indigo-500/10' : 'border-slate-800 text-slate-500 hover:text-slate-300'}`}
                    title="Single tile preview (1×1)"
                  >
                    <Square className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setPreviewTile2x2(true)}
                    className={`p-1 rounded border ${previewTile2x2 ? 'border-indigo-500 text-indigo-300 bg-indigo-500/10' : 'border-slate-800 text-slate-500 hover:text-slate-300'}`}
                    title="Tiled preview (2×2 seamless check)"
                  >
                    <Grid2x2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="aspect-square w-full rounded-lg overflow-hidden border border-slate-800 bg-slate-900 flex items-center justify-center">
                {activePreviewUrl ? (
                  previewTile2x2 ? (
                    <div
                      className="w-full h-full bg-repeat"
                      style={{
                        backgroundImage: `url(${activePreviewUrl})`,
                        backgroundSize: '50% 50%',
                      }}
                    />
                  ) : (
                    <img
                      src={activePreviewUrl}
                      alt="Texture Preview"
                      className="w-full h-full object-cover"
                    />
                  )
                ) : (
                  <div className="flex flex-col items-center gap-2 text-slate-500 text-xs">
                    <ImageIcon className="w-8 h-8 opacity-40" />
                    <span>Upload an image or select a pattern</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleSaveToLibrary}
                  disabled={!colorDataUrl}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                  <span>Save to Library</span>
                </button>
                <button
                  onClick={handleDownload}
                  disabled={!activePreviewUrl}
                  className="py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5 text-indigo-400" />
                  <span>PNG</span>
                </button>
              </div>
            </div>

            {/* UV Tiling & Surface PBR */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2.5 text-[11px] font-mono">
              <div className="flex items-center justify-between text-slate-300 font-semibold">
                <span>UV Tiling &amp; PBR Surface</span>
                <label className="flex items-center gap-1.5 font-normal text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBump}
                    onChange={(e) => setIncludeBump(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-900"
                  />
                  <span>Use Bump</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex justify-between text-slate-400 mb-0.5">
                    <span>Repeat X</span>
                    <span className="text-white">{repeatX}×</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="8"
                    step="0.5"
                    value={repeatX}
                    onChange={(e) => setRepeatX(parseFloat(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-slate-400 mb-0.5">
                    <span>Repeat Y</span>
                    <span className="text-white">{repeatY}×</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="8"
                    step="0.5"
                    value={repeatY}
                    onChange={(e) => setRepeatY(parseFloat(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-slate-400 mb-0.5">
                  <span>Bump Depth</span>
                  <span className="text-white">{bumpScale.toFixed(3)}</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="0.2"
                  step="0.005"
                  value={bumpScale}
                  disabled={!includeBump}
                  onChange={(e) => setBumpScale(parseFloat(e.target.value))}
                  className="w-full accent-indigo-500 disabled:opacity-40"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex justify-between text-slate-400 mb-0.5">
                    <span>Roughness</span>
                    <span className="text-white">{roughness.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={roughness}
                    onChange={(e) => setRoughness(parseFloat(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-slate-400 mb-0.5">
                    <span>Metalness</span>
                    <span className="text-white">{metalness.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={metalness}
                    onChange={(e) => setMetalness(parseFloat(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right: Generator Controls or Image Uploader + Saved Library */}
          <div className="md:col-span-7 flex flex-col gap-4">
            {mode === 'generate' ? (
              <div className="space-y-4">
                {/* Pattern Presets */}
                <div>
                  <span className="text-[11px] font-mono text-slate-400 block mb-2">Procedural Pattern</span>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {PATTERN_PRESETS.map(p => (
                      <button
                        key={p.id}
                        onClick={() => handleSelectPreset(p.id)}
                        className={`px-2.5 py-2 rounded-xl border text-left transition-all text-xs flex items-center gap-2 ${
                          pattern === p.id
                            ? 'bg-indigo-600/20 border-indigo-500 text-white'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded shrink-0 border border-white/20"
                          style={{ background: `linear-gradient(135deg, ${p.primary} 50%, ${p.secondary} 50%)` }}
                        />
                        <span className="truncate font-medium">{p.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Colors */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                  <span className="text-[11px] font-mono text-slate-400 block">Palette Colors</span>
                  <div className="grid grid-cols-3 gap-3 text-[11px] font-mono">
                    {[
                      { label: 'Primary', value: primaryColor, set: setPrimaryColor },
                      { label: 'Secondary', value: secondaryColor, set: setSecondaryColor },
                      { label: 'Accent', value: accentColor, set: setAccentColor },
                    ].map(c => (
                      <div key={c.label} className="space-y-1">
                        <span className="text-slate-400 block">{c.label}</span>
                        <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg p-1">
                          <input
                            type="color"
                            value={c.value}
                            onChange={(e) => c.set(e.target.value)}
                            className="w-6 h-6 rounded cursor-pointer bg-transparent border-0"
                          />
                          <input
                            type="text"
                            value={c.value}
                            onChange={(e) => c.set(e.target.value)}
                            className="w-full bg-transparent text-white text-[11px] focus:outline-none uppercase"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Parameters */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3 text-xs font-mono">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <div className="flex justify-between text-slate-400 mb-1">
                        <span>Pattern Scale</span>
                        <span className="text-white">{scale}</span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="10"
                        step="1"
                        value={scale}
                        onChange={(e) => setScale(parseInt(e.target.value, 10))}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400 mb-1">
                        <span>Surface Grain</span>
                        <span className="text-white">{Math.round(grain * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={grain}
                        onChange={(e) => setGrain(parseFloat(e.target.value))}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400">Seed:</span>
                      <input
                        type="number"
                        value={seed}
                        onChange={(e) => setSeed(parseInt(e.target.value, 10) || 1)}
                        className="w-20 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-white"
                      />
                      <button
                        onClick={() => setSeed(Math.floor(Math.random() * 9999) + 1)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1"
                      >
                        <Shuffle className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Randomize</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-400">Size:</span>
                      {([256, 512] as const).map(sz => (
                        <button
                          key={sz}
                          onClick={() => setResolution(sz)}
                          className={`px-2 py-1 rounded-lg border text-[11px] ${
                            resolution === sz
                              ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {sz}px
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`cursor-pointer border-2 border-dashed rounded-2xl p-8 text-center transition-colors ${
                    isDragging
                      ? 'border-indigo-400 bg-indigo-500/10'
                      : 'border-slate-700 bg-slate-950 hover:border-indigo-500/60'
                  }`}
                >
                  <Upload className="w-8 h-8 text-indigo-400 mx-auto mb-2.5" />
                  <p className="text-sm font-medium text-white">Drop an image here or click to browse</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Supports PNG, JPG, WebP. Automatically resized (max 512px) with an auto-generated bump map.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleProcessFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5">
                  <input
                    type="checkbox"
                    checked={cropSquare}
                    onChange={(e) => setCropSquare(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-900"
                  />
                  <span>Center-crop uploaded image to a square tile (best for UV wrapping)</span>
                </label>

                {uploadInfo && (
                  <div className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
                    Loaded: {uploadInfo}
                  </div>
                )}

                {uploadError && (
                  <div className="text-xs font-mono text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
                    {uploadError}
                  </div>
                )}
              </div>
            )}

            {/* Saved Texture Library */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5 flex-1 min-h-[140px]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-slate-400">
                  Saved Texture Library ({library.length})
                </span>
                {feedback && (
                  <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    {feedback}
                  </span>
                )}
              </div>

              {library.length === 0 ? (
                <div className="text-xs text-slate-500 py-6 text-center">
                  Save generated or uploaded textures here for one-click reuse across objects.
                </div>
              ) : (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-40 overflow-y-auto pr-1">
                  {library.map(item => (
                    <div
                      key={item.id}
                      className="group relative rounded-lg overflow-hidden border border-slate-800 bg-slate-900 hover:border-indigo-500 transition-colors"
                    >
                      <button
                        onClick={() => handleLoadLibraryItem(item)}
                        className="w-full block text-left"
                        title={`Load "${item.name}"`}
                      >
                        <img
                          src={item.colorDataUrl}
                          alt={item.name}
                          className="w-full aspect-square object-cover"
                        />
                        <div className="px-1.5 py-1 text-[9px] font-mono text-slate-300 truncate">
                          {item.name}
                        </div>
                      </button>
                      <button
                        onClick={() => handleDeleteFromLibrary(item.id)}
                        className="absolute top-1 right-1 p-0.5 rounded bg-black/75 text-slate-300 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                        title="Remove from library"
                        aria-label={`Delete ${item.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="border-t border-slate-800 px-6 py-3.5 flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 shrink-0">
          <div className="text-[11px] text-slate-400">
            {selectedObject
              ? `Ready to apply to "${selectedObject.name}".`
              : 'Tip: Select an object in the scene first, or apply to all objects.'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedObject?.textureDataUrl && (
              <button
                onClick={() => {
                  onApplyToSelected({
                    textureDataUrl: null,
                    bumpMapDataUrl: null,
                    textureName: null,
                    textureRepeat: [1, 1],
                    bumpScale: 0,
                    roughness: selectedObject.roughness ?? 0.35,
                    metalness: selectedObject.metalness ?? 0.2,
                  });
                  flashFeedback('Removed texture');
                }}
                className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-medium"
              >
                Clear Texture
              </button>
            )}

            <button
              onClick={() => {
                onApplyToAll(buildPayload());
                flashFeedback(`Applied to all ${totalObjects} objects`);
              }}
              disabled={!colorDataUrl || totalObjects === 0}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-medium flex items-center gap-1.5"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Apply to All</span>
            </button>

            <button
              onClick={() => {
                onApplyToSelected(buildPayload());
                onClose();
              }}
              disabled={!colorDataUrl || !selectedObject}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium flex items-center gap-1.5 shadow-lg shadow-indigo-600/20"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply to Selected</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
