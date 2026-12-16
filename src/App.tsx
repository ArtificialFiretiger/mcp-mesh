/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Box,
  Circle,
  Cylinder,
  Cone,
  Donut,
  Layers,
  Triangle,
  Trash2,
  Copy,
  Plus,
  Play,
  Check,
  Terminal,
  Sparkles,
  Bot,
  Activity,
  CheckCircle2,
  RefreshCw,
  Zap,
  Globe,
  Settings,
  FolderTree,
  Eye,
  Sliders,
  Palette,
  Maximize2
} from 'lucide-react';
import { ThreeCanvas } from './components/ThreeCanvas.tsx';
import { Scene3DObject, PrimitiveType, getPrimitiveStats } from './types.ts';

const PRESET_COLORS = [
  '#6366f1', // Indigo
  '#ec4899', // Pink
  '#f59e0b', // Amber
  '#10b981', // Emerald
  '#06b6d4', // Cyan
  '#ef4444', // Red
  '#8b5cf6', // Violet
  '#f8fafc', // White
];

interface LogEntry {
  id: string;
  timestamp: string;
  type: 'connection' | 'disconnection' | 'tool_call' | 'request' | 'error';
  details: any;
}

export default function App() {
  const [objects, setObjects] = useState<Scene3DObject[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewPreset, setViewPreset] = useState<'iso' | 'top' | 'front'>('iso');
  const [activeTab, setActiveTab] = useState<'editor' | 'mcp' | 'logs'>('editor');

  // Logs & Server status
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [serverStatus, setServerStatus] = useState<any>({ status: 'online' });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // MCP Tester state
  const [testerTool, setTesterTool] = useState<string>('add_object');
  const [testerArgs, setTesterArgs] = useState<string>(
    JSON.stringify({ type: 'sphere', name: 'Ruby Sphere', color: '#ec4899', position: [0, 2, 0] }, null, 2)
  );
  const [testerResult, setTesterResult] = useState<string | null>(null);
  const [isCallingMcp, setIsCallingMcp] = useState(false);

  // Domain & Subpath
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.domain.com';
  const detectedSubpath = typeof window !== 'undefined' && window.location.pathname.startsWith('/mcp-server')
    ? '/mcp-server'
    : '/mcp-server';

  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const activeBaseUrl = (customBaseUrl.trim() || `${origin}${detectedSubpath}`).replace(/\/+$/, '');

  const sseUrl = `${activeBaseUrl}/sse`;
  const mcpUrl = `${activeBaseUrl}/mcp`;
  const helloRestUrl = `${activeBaseUrl}/hello`;

  const currentPathPrefix = typeof window !== 'undefined' && window.location.pathname.startsWith('/mcp-server')
    ? '/mcp-server'
    : '';

  // Fetch 3D Scene Objects & Server Status
  const fetchSceneAndStatus = async () => {
    try {
      const [resScene, resStatus, resLogs] = await Promise.all([
        fetch(`${currentPathPrefix}/api/scene`).catch(() => null),
        fetch(`${currentPathPrefix}/api/status`).catch(() => null),
        fetch(`${currentPathPrefix}/api/logs`).catch(() => null),
      ]);

      if (resScene && resScene.ok) {
        const sceneData = await resScene.json();
        if (Array.isArray(sceneData.objects)) {
          setObjects(sceneData.objects);
        }
      }
      if (resStatus && resStatus.ok) {
        setServerStatus(await resStatus.json());
      }
      if (resLogs && resLogs.ok) {
        setLogs(await resLogs.json());
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchSceneAndStatus();
    const timer = setInterval(fetchSceneAndStatus, 2500);
    return () => clearInterval(timer);
  }, []);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Add primitive
  const handleAddPrimitive = async (type: PrimitiveType) => {
    const randomOffset = (Math.random() - 0.5) * 3;
    const defaultColor = PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)];
    const payload = {
      type,
      name: `${type.charAt(0).toUpperCase() + type.slice(1)} ${objects.length + 1}`,
      color: defaultColor,
      position: [randomOffset, 1, (Math.random() - 0.5) * 2],
      scale: [1, 1, 1],
      rotation: [0, 0, 0],
      wireframe: false,
    };

    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.objects) {
        setObjects(data.objects);
        const last = data.objects[data.objects.length - 1];
        if (last) setSelectedId(last.id);
      }
    } catch (err) {
      console.error('Failed to add object', err);
    }
  };

  // Update selected object
  const handleUpdateSelected = async (updates: Partial<Scene3DObject>) => {
    if (!selectedId) return;
    const current = objects.find(o => o.id === selectedId);
    if (!current) return;

    const updated = { ...current, ...updates };

    // Optimistic UI update
    setObjects(prev => prev.map(o => (o.id === selectedId ? updated : o)));

    try {
      await fetch(`${currentPathPrefix}/api/scene/modify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedId,
          ...updates,
        }),
      });
    } catch (err) {
      console.error('Failed to update object', err);
    }
  };

  // Delete selected object
  const handleDeleteSelected = async () => {
    if (!selectedId) return;
    const idToDelete = selectedId;
    setSelectedId(null);
    setObjects(prev => prev.filter(o => o.id !== idToDelete));

    try {
      await fetch(`${currentPathPrefix}/api/scene/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: idToDelete }),
      });
    } catch (err) {
      console.error('Failed to delete object', err);
    }
  };

  // Duplicate selected object
  const handleDuplicateSelected = async () => {
    if (!selectedId) return;
    const selected = objects.find(o => o.id === selectedId);
    if (!selected) return;

    const payload = {
      type: selected.type,
      name: `${selected.name} (Copy)`,
      color: selected.color,
      position: [selected.position[0] + 1, selected.position[1], selected.position[2] + 0.5],
      scale: [...selected.scale],
      rotation: [...selected.rotation],
      wireframe: selected.wireframe,
    };

    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.objects) {
        setObjects(data.objects);
        const last = data.objects[data.objects.length - 1];
        if (last) setSelectedId(last.id);
      }
    } catch (err) {
      console.error('Failed to duplicate object', err);
    }
  };

  // Clear scene
  const handleClearScene = async () => {
    if (!window.confirm('Clear all 3D objects in the scene?')) return;
    setSelectedId(null);
    setObjects([]);
    try {
      await fetch(`${currentPathPrefix}/api/scene/clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
    } catch (err) {
      console.error('Failed to clear scene', err);
    }
  };

  // Test MCP tool via client
  const handleExecuteMcpTest = async () => {
    setIsCallingMcp(true);
    setTesterResult(null);

    let parsedArgs: any = {};
    try {
      parsedArgs = JSON.parse(testerArgs || '{}');
    } catch (e: any) {
      setTesterResult(`Invalid JSON in arguments: ${e.message}`);
      setIsCallingMcp(false);
      return;
    }

    try {
      const res = await fetch(`${currentPathPrefix}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'tools/call',
          params: {
            name: testerTool,
            arguments: parsedArgs,
          },
        }),
      });
      const data = await res.json();
      if (data.result?.content?.[0]?.text) {
        setTesterResult(data.result.content[0].text);
      } else {
        setTesterResult(JSON.stringify(data, null, 2));
      }
      fetchSceneAndStatus();
    } catch (err: any) {
      setTesterResult(`Error calling MCP tool: ${err.message}`);
    } finally {
      setIsCallingMcp(false);
    }
  };

  const selectedObject = objects.find(o => o.id === selectedId) || null;
  const selectedStats = selectedObject ? getPrimitiveStats(selectedObject.type) : null;

  const claudeDesktopConfig = JSON.stringify(
    {
      mcpServers: {
        "3d-editor-server": {
          command: "npx",
          args: ["-y", "mcp-sse-proxy", sseUrl],
        },
      },
    },
    null,
    2
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-indigo-500 selection:text-white flex flex-col justify-between">
      {/* Header */}
      <header className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur sticky top-0 z-50 px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
              <Box className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">3D Polygon Mesh Editor</h1>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  MCP Server Active
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                  <FolderTree className="w-3 h-3" />
                  /mcp-server
                </span>
              </div>
              <p className="text-xs text-slate-400">Interactive 3D Primitives • Three.js WebGL • Gemini & Claude MCP Tools</p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 p-1 rounded-xl text-xs font-medium">
            <button
              onClick={() => setActiveTab('editor')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                activeTab === 'editor' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D Editor</span>
            </button>
            <button
              onClick={() => setActiveTab('mcp')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                activeTab === 'mcp' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>MCP Connectors</span>
            </button>
            <button
              onClick={() => setActiveTab('logs')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                activeTab === 'logs' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Live Activity ({logs.length})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-4">
        {activeTab === 'editor' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-140px)] min-h-[640px]">
            {/* Left 3D Viewport Column */}
            <div className="lg:col-span-8 flex flex-col h-full space-y-3">
              {/* Primitive Creation Bar */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mr-2 flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5 text-indigo-400" />
                    Add Primitive:
                  </span>
                  {[
                    { type: 'box', label: 'Cube', icon: Box },
                    { type: 'sphere', label: 'Sphere', icon: Circle },
                    { type: 'cylinder', label: 'Cylinder', icon: Cylinder },
                    { type: 'cone', label: 'Cone', icon: Cone },
                    { type: 'torus', label: 'Torus', icon: Donut },
                    { type: 'pyramid', label: 'Pyramid', icon: Triangle },
                    { type: 'plane', label: 'Plane', icon: Layers },
                  ].map(item => {
                    const IconComponent = item.icon;
                    return (
                      <button
                        key={item.type}
                        onClick={() => handleAddPrimitive(item.type as PrimitiveType)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-medium transition-all active:scale-95"
                      >
                        <IconComponent className="w-3.5 h-3.5 text-indigo-400" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Camera View Switcher */}
                <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
                  <button
                    onClick={() => setViewPreset('iso')}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-all ${
                      viewPreset === 'iso' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Isometric
                  </button>
                  <button
                    onClick={() => setViewPreset('top')}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-all ${
                      viewPreset === 'top' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Top
                  </button>
                  <button
                    onClick={() => setViewPreset('front')}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-all ${
                      viewPreset === 'front' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Front
                  </button>
                </div>
              </div>

              {/* Three.js Interactive Canvas */}
              <div className="flex-1 w-full relative">
                <ThreeCanvas
                  objects={objects}
                  selectedId={selectedId}
                  onSelectObject={setSelectedId}
                  viewPreset={viewPreset}
                />
              </div>
            </div>

            {/* Right Inspector & Scene Tree Column */}
            <div className="lg:col-span-4 flex flex-col h-full space-y-4 overflow-y-auto pr-1">
              {/* Selected Object Transform & Properties Inspector */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-indigo-400" />
                    <h2 className="text-sm font-semibold text-white">Object Inspector</h2>
                  </div>
                  {selectedObject ? (
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 uppercase font-bold">
                      {selectedObject.type}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 italic">No object selected</span>
                  )}
                </div>

                {selectedObject ? (
                  <div className="space-y-4 text-xs font-mono">
                    {/* Name */}
                    <div>
                      <label className="text-slate-400 text-[11px] block mb-1">Name</label>
                      <input
                        type="text"
                        value={selectedObject.name}
                        onChange={(e) => handleUpdateSelected({ name: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-indigo-500 text-xs"
                      />
                    </div>

                    {/* Polygon Stats */}
                    {selectedStats && (
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-[11px] flex items-center justify-between text-slate-400">
                        <span>Geometry:</span>
                        <span className="text-emerald-400 font-semibold">{selectedStats.label}</span>
                      </div>
                    )}

                    {/* Position X, Y, Z */}
                    <div>
                      <div className="flex items-center justify-between text-slate-400 text-[11px] mb-1">
                        <span>Position (X, Y, Z)</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {['X', 'Y', 'Z'].map((axis, idx) => (
                          <div key={axis} className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5">
                            <span className="text-indigo-400 text-[10px] font-bold mr-1">{axis}:</span>
                            <input
                              type="number"
                              step="0.2"
                              value={selectedObject.position[idx]}
                              onChange={(e) => {
                                const newPos = [...selectedObject.position] as [number, number, number];
                                newPos[idx] = parseFloat(e.target.value) || 0;
                                handleUpdateSelected({ position: newPos });
                              }}
                              className="w-full bg-transparent text-white text-xs focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Rotation X, Y, Z */}
                    <div>
                      <span className="text-slate-400 text-[11px] block mb-1">Rotation (Degrees)</span>
                      <div className="grid grid-cols-3 gap-2">
                        {['X', 'Y', 'Z'].map((axis, idx) => (
                          <div key={axis} className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5">
                            <span className="text-amber-400 text-[10px] font-bold mr-1">{axis}:</span>
                            <input
                              type="number"
                              step="15"
                              value={selectedObject.rotation[idx]}
                              onChange={(e) => {
                                const newRot = [...selectedObject.rotation] as [number, number, number];
                                newRot[idx] = parseFloat(e.target.value) || 0;
                                handleUpdateSelected({ rotation: newRot });
                              }}
                              className="w-full bg-transparent text-white text-xs focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Scale X, Y, Z */}
                    <div>
                      <span className="text-slate-400 text-[11px] block mb-1">Scale Multiplier</span>
                      <div className="grid grid-cols-3 gap-2">
                        {['X', 'Y', 'Z'].map((axis, idx) => (
                          <div key={axis} className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5">
                            <span className="text-emerald-400 text-[10px] font-bold mr-1">{axis}:</span>
                            <input
                              type="number"
                              step="0.2"
                              min="0.1"
                              value={selectedObject.scale[idx]}
                              onChange={(e) => {
                                const newScale = [...selectedObject.scale] as [number, number, number];
                                newScale[idx] = Math.max(0.1, parseFloat(e.target.value) || 0.1);
                                handleUpdateSelected({ scale: newScale });
                              }}
                              className="w-full bg-transparent text-white text-xs focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Color & Material */}
                    <div>
                      <span className="text-slate-400 text-[11px] block mb-1.5 flex items-center gap-1">
                        <Palette className="w-3 h-3 text-indigo-400" />
                        Color & Polygons
                      </span>
                      <div className="flex items-center gap-2 mb-2">
                        <input
                          type="color"
                          value={selectedObject.color}
                          onChange={(e) => handleUpdateSelected({ color: e.target.value })}
                          className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer p-0.5"
                        />
                        <input
                          type="text"
                          value={selectedObject.color}
                          onChange={(e) => handleUpdateSelected({ color: e.target.value })}
                          className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {PRESET_COLORS.map(c => (
                          <button
                            key={c}
                            onClick={() => handleUpdateSelected({ color: c })}
                            style={{ backgroundColor: c }}
                            className={`w-6 h-6 rounded-md border transition-transform ${
                              selectedObject.color.toLowerCase() === c.toLowerCase()
                                ? 'scale-110 border-white ring-2 ring-indigo-500'
                                : 'border-transparent opacity-80 hover:opacity-100'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Wireframe Toggle */}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-slate-300 text-xs">Wireframe Polygons:</span>
                      <button
                        onClick={() => handleUpdateSelected({ wireframe: !selectedObject.wireframe })}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all ${
                          selectedObject.wireframe
                            ? 'bg-indigo-600/20 text-indigo-400 border-indigo-500/40'
                            : 'bg-slate-950 text-slate-400 border-slate-800'
                        }`}
                      >
                        {selectedObject.wireframe ? 'ON' : 'OFF'}
                      </button>
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
                      <button
                        onClick={handleDuplicateSelected}
                        className="flex-1 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Duplicate</span>
                      </button>
                      <button
                        onClick={handleDeleteSelected}
                        className="flex-1 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center text-slate-500 font-sans text-xs space-y-2">
                    <p>Click any object in the 3D viewport or pick from the Scene Tree below to edit transforms, polygons, and materials.</p>
                  </div>
                )}
              </div>

              {/* Scene Object Hierarchy / List */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex-1 flex flex-col min-h-[220px]">
                <div className="flex items-center justify-between mb-3 border-b border-slate-800 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-indigo-400" />
                    <h2 className="text-sm font-semibold text-white">Scene Tree ({objects.length})</h2>
                  </div>
                  {objects.length > 0 && (
                    <button
                      onClick={handleClearScene}
                      className="text-[11px] text-rose-400 hover:text-rose-300 font-medium"
                    >
                      Clear All
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-1.5 overflow-y-auto max-h-56 pr-1 font-mono text-xs">
                  {objects.length === 0 ? (
                    <div className="p-4 text-center text-slate-500 italic">
                      No 3D objects yet. Add one from the toolbar!
                    </div>
                  ) : (
                    objects.map(obj => (
                      <div
                        key={obj.id}
                        onClick={() => setSelectedId(obj.id)}
                        className={`p-2.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                          selectedId === obj.id
                            ? 'bg-indigo-600/15 border-indigo-500 text-white'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 border border-black/30"
                            style={{ backgroundColor: obj.color }}
                          />
                          <span className="truncate font-medium">{obj.name}</span>
                          <span className="text-[10px] text-slate-500 uppercase">({obj.type})</span>
                        </div>
                        {selectedId === obj.id && <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0" />}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MCP Connectors & Documentation Tab */}
        {activeTab === 'mcp' && (
          <div className="space-y-6">
            {/* Base URL Configurator */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-indigo-400" />
                  <h2 className="text-sm font-semibold text-white">Target Subdirectory Endpoint</h2>
                </div>
                <span className="text-xs text-slate-400 font-mono">
                  Base: <code className="text-emerald-400 font-semibold">{activeBaseUrl}</code>
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={customBaseUrl}
                  onChange={(e) => setCustomBaseUrl(e.target.value)}
                  placeholder="e.g. https://artificialfiretiger.com/mcp-server"
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs font-mono text-white focus:outline-none"
                />
                <button
                  onClick={() => setCustomBaseUrl('https://artificialfiretiger.com/mcp-server')}
                  className="text-xs bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 px-3 py-2 rounded-xl transition-all whitespace-nowrap"
                >
                  Set artificialfiretiger.com/mcp-server
                </button>
              </div>
            </section>

            {/* MCP Interactive Tool Tester */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <h2 className="text-base font-semibold text-white">Interactive MCP Tool Tester</h2>
                </div>
                <span className="text-xs font-mono bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-800 text-slate-400">
                  tools/call
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs text-slate-400 block mb-1 font-mono">Select Tool</label>
                  <select
                    value={testerTool}
                    onChange={(e) => {
                      const t = e.target.value;
                      setTesterTool(t);
                      if (t === 'add_object') {
                        setTesterArgs(JSON.stringify({ type: 'cone', name: 'Cyan Cone', color: '#06b6d4', position: [1, 1, 0] }, null, 2));
                      } else if (t === 'modify_object') {
                        const firstId = objects[0]?.id || 'obj-cube-1';
                        setTesterArgs(JSON.stringify({ id: firstId, color: '#f59e0b', wireframe: true }, null, 2));
                      } else if (t === 'delete_object') {
                        const firstId = objects[0]?.id || 'obj-cube-1';
                        setTesterArgs(JSON.stringify({ id: firstId }, null, 2));
                      } else if (t === 'list_objects' || t === 'clear_scene') {
                        setTesterArgs('{}');
                      } else if (t === 'hello') {
                        setTesterArgs(JSON.stringify({ name: 'Gemini' }, null, 2));
                      }
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none"
                  >
                    <option value="add_object">add_object</option>
                    <option value="modify_object">modify_object</option>
                    <option value="delete_object">delete_object</option>
                    <option value="list_objects">list_objects</option>
                    <option value="clear_scene">clear_scene</option>
                    <option value="hello">hello</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="text-xs text-slate-400 block mb-1 font-mono">JSON Arguments</label>
                  <textarea
                    rows={4}
                    value={testerArgs}
                    onChange={(e) => setTesterArgs(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs font-mono text-indigo-200 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={handleExecuteMcpTest}
                  disabled={isCallingMcp}
                  className="px-5 py-2.5 rounded-xl font-medium text-xs transition-all bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-2 shadow-lg shadow-indigo-600/25 disabled:opacity-50"
                >
                  {isCallingMcp ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  <span>Execute MCP Call</span>
                </button>
              </div>

              {testerResult && (
                <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 font-mono text-xs">
                  <span className="text-slate-500 block mb-1">MCP Response:</span>
                  <pre className="text-emerald-300 whitespace-pre-wrap">{testerResult}</pre>
                </div>
              )}
            </section>

            {/* Connectors (Gemini & Claude) */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Claude Desktop */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between shadow-xl">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Bot className="w-5 h-5 text-indigo-400" />
                      <h3 className="font-semibold text-white">Claude Desktop Connector</h3>
                    </div>
                    <button
                      onClick={() => handleCopy(claudeDesktopConfig, 'claude')}
                      className="text-xs bg-slate-950 hover:bg-slate-800 text-slate-300 px-2.5 py-1.5 rounded-lg border border-slate-700 flex items-center gap-1 transition-all"
                    >
                      {copiedKey === 'claude' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'claude' ? 'Copied!' : 'Copy Config'}</span>
                    </button>
                  </div>
                  <pre className="bg-slate-950 p-3.5 rounded-xl text-xs font-mono text-indigo-200 overflow-x-auto border border-slate-800/80">
                    {claudeDesktopConfig}
                  </pre>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-800/60 flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-400 truncate">SSE: {sseUrl}</span>
                  <button onClick={() => handleCopy(sseUrl, 'sse')} className="text-indigo-400 hover:text-indigo-300 ml-2">Copy</button>
                </div>
              </div>

              {/* Gemini Connector */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between shadow-xl">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-amber-400" />
                      <h3 className="font-semibold text-white">Gemini MCP Connector</h3>
                    </div>
                    <button
                      onClick={() => handleCopy(sseUrl, 'gemini-url')}
                      className="text-xs bg-slate-950 hover:bg-slate-800 text-slate-300 px-2.5 py-1.5 rounded-lg border border-slate-700 flex items-center gap-1 transition-all"
                    >
                      {copiedKey === 'gemini-url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'gemini-url' ? 'Copied!' : 'Copy SSE'}</span>
                    </button>
                  </div>
                  <div className="space-y-2 mt-3">
                    <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-xs font-mono flex items-center justify-between">
                      <span className="text-slate-400 truncate">SSE: <span className="text-amber-300">{sseUrl}</span></span>
                      <button onClick={() => handleCopy(sseUrl, 'sse2')} className="text-indigo-400 hover:text-indigo-300 ml-2">Copy</button>
                    </div>
                    <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-xs font-mono flex items-center justify-between">
                      <span className="text-slate-400 truncate">POST: <span className="text-amber-300">{mcpUrl}</span></span>
                      <button onClick={() => handleCopy(mcpUrl, 'mcp')} className="text-indigo-400 hover:text-indigo-300 ml-2">Copy</button>
                    </div>
                    <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-xs font-mono flex items-center justify-between">
                      <span className="text-slate-400 truncate">REST: <span className="text-emerald-300">{helloRestUrl}</span></span>
                      <button onClick={() => handleCopy(helloRestUrl, 'rest')} className="text-indigo-400 hover:text-indigo-300 ml-2">Copy</button>
                    </div>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-800/60 text-xs text-slate-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Tools: add_object, modify_object, delete_object, list_objects, clear_scene, hello</span>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* Live Activity Logs Tab */}
        {activeTab === 'logs' && (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-indigo-400" />
                <h3 className="text-sm font-semibold text-white">Live Activity & Incoming MCP Tool Calls</h3>
              </div>
              <button
                onClick={fetchSceneAndStatus}
                className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>

            <div className="bg-slate-950 border border-slate-800/80 rounded-xl overflow-hidden font-mono text-xs max-h-[500px] overflow-y-auto">
              {logs.length === 0 ? (
                <div className="p-8 text-center text-slate-500">
                  No activity recorded yet. Connect Gemini/Claude or use the 3D editor above!
                </div>
              ) : (
                <div className="divide-y divide-slate-900">
                  {logs.map((log) => (
                    <div key={log.id} className="p-3 flex items-center justify-between gap-2 hover:bg-slate-900/40">
                      <div className="flex items-center gap-2.5">
                        <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
                          log.type === 'tool_call' ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20' :
                          log.type === 'connection' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                          'bg-slate-800 text-slate-300'
                        }`}>
                          {log.type}
                        </span>
                        <span className="text-slate-300">
                          {log.type === 'tool_call' ? `Tool Call: ${log.details.name}` : JSON.stringify(log.details)}
                        </span>
                      </div>
                      <span className="text-slate-500 text-[10px]">
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-900 py-3.5 px-6 text-center text-xs text-slate-500">
        3D Polygon Mesh Editor • Model Context Protocol Server • Subdirectory: /mcp-server
      </footer>
    </div>
  );
}
