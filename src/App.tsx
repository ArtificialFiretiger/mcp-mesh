/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  Server,
  Terminal,
  Play,
  Copy,
  Check,
  Activity,
  Cpu,
  Code,
  Sparkles,
  RefreshCw,
  MessageSquare,
  Wrench,
  CheckCircle2,
  Box,
  Scissors,
  Layers,
  Maximize2
} from 'lucide-react';

interface LogEntry {
  id: string;
  timestamp: string;
  type: 'connection' | 'disconnection' | 'tool_call' | 'request' | 'error';
  details: any;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'playground' | 'connectors' | 'inspector' | 'docs'>('playground');
  const [serverStatus, setServerStatus] = useState<any>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Tool tester state
  const [selectedTool, setSelectedTool] = useState<string>('generate_3d_mesh');
  const [toolParams, setToolParams] = useState<Record<string, string>>({
    shape: 'torus',
    size: '2',
    segments: '32',
    color: '#6366f1',
    operation: 'displace',
    amount: '1.2',
    axis: 'y',
    targetShape: 'sphere',
    offset: '0.5',
    name: 'Modeler',
    expression: '20 * 5'
  });
  const [toolResult, setToolResult] = useState<string | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);

  // Three.js 3D canvas ref
  const mountRef = useRef<HTMLDivElement>(null);

  const appUrl = window.location.origin;

  const fetchStatusAndLogs = async () => {
    try {
      const statusRes = await fetch('/api/status');
      const statusData = await statusRes.json();
      setServerStatus(statusData);

      const logsRes = await fetch('/api/logs');
      const logsData = await logsRes.json();
      setLogs(logsData);
    } catch (err) {
      console.error('Failed to fetch status/logs', err);
    }
  };

  useEffect(() => {
    fetchStatusAndLogs();
    const interval = setInterval(fetchStatusAndLogs, 3000);
    return () => clearInterval(interval);
  }, []);

  // Three.js 3D Mesh Modeller Renderer effect with vertex deformation & split preview
  useEffect(() => {
    if (!mountRef.current) return;

    const width = mountRef.current.clientWidth;
    const height = mountRef.current.clientHeight || 300;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020617);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(4, 3, 5);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio);
    mountRef.current.appendChild(renderer.domElement);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    scene.add(ambientLight);

    const pointLight = new THREE.PointLight(0xffffff, 2);
    pointLight.position.set(5, 5, 5);
    scene.add(pointLight);

    const gridHelper = new THREE.GridHelper(10, 10, 0x4f46e5, 0x1e293b);
    gridHelper.position.y = -1.5;
    scene.add(gridHelper);

    const shape = toolParams.shape || 'torus';
    const size = parseFloat(toolParams.size) || 2;
    const segments = parseInt(toolParams.segments) || 32;
    const color = toolParams.color || '#6366f1';

    let geometry: THREE.BufferGeometry;
    if (shape === 'box') {
      geometry = new THREE.BoxGeometry(size, size, size, segments, segments, segments);
    } else if (shape === 'sphere') {
      geometry = new THREE.SphereGeometry(size / 2, segments, segments);
    } else if (shape === 'torus') {
      geometry = new THREE.TorusGeometry(size * 0.7, size * 0.25, segments, segments);
    } else if (shape === 'cylinder') {
      geometry = new THREE.CylinderGeometry(size * 0.5, size * 0.5, size, segments, segments);
    } else if (shape === 'cone') {
      geometry = new THREE.ConeGeometry(size * 0.6, size, segments, segments);
    } else {
      geometry = new THREE.BoxGeometry(2, 2, 2);
    }

    // Apply vertex modifications if modify_mesh_vertices or split_mesh is selected
    if (selectedTool === 'modify_mesh_vertices') {
      const amount = parseFloat(toolParams.amount) || 1;
      const positionAttribute = geometry.attributes.position;
      const vertex = new THREE.Vector3();
      for (let i = 0; i < positionAttribute.count; i++) {
        vertex.fromBufferAttribute(positionAttribute, i);
        if (toolParams.axis === 'x' || toolParams.axis === 'all') vertex.x *= amount;
        if (toolParams.axis === 'y' || toolParams.axis === 'all') vertex.y *= amount;
        if (toolParams.axis === 'z' || toolParams.axis === 'all') vertex.z *= amount;
        if (toolParams.operation === 'noise') {
          vertex.z += Math.sin(vertex.x * 5) * 0.2 * amount;
        }
        positionAttribute.setXYZ(i, vertex.x, vertex.y, vertex.z);
      }
      positionAttribute.needsUpdate = true;
    }

    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.3,
      metalness: 0.2,
    });

    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    // Wireframe overlay
    const wireframeMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, wireframe: true, transparent: true, opacity: 0.25 });
    const wireMesh = new THREE.Mesh(geometry, wireframeMat);
    scene.add(wireMesh);

    // If split_mesh, render cutting plane visualizer
    if (selectedTool === 'split_mesh') {
      const planeGeo = new THREE.PlaneGeometry(4, 4);
      const planeMat = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.3 });
      const planeMesh = new THREE.Mesh(planeGeo, planeMat);
      const offset = parseFloat(toolParams.offset) || 0;
      if (toolParams.axis === 'x') {
        planeMesh.position.set(offset, 0, 0);
        planeMesh.rotation.y = Math.PI / 2;
      } else if (toolParams.axis === 'y') {
        planeMesh.position.set(0, offset, 0);
        planeMesh.rotation.x = Math.PI / 2;
      } else {
        planeMesh.position.set(0, 0, offset);
      }
      scene.add(planeMesh);
    }

    let animationFrameId: number;
    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      mesh.rotation.x += 0.004;
      mesh.rotation.y += 0.006;
      wireMesh.rotation.x = mesh.rotation.x;
      wireMesh.rotation.y = mesh.rotation.y;
      renderer.render(scene, camera);
    };
    animate();

    const currentMount = mountRef.current;
    return () => {
      cancelAnimationFrame(animationFrameId);
      if (currentMount && renderer.domElement) {
        currentMount.removeChild(renderer.domElement);
      }
      geometry.dispose();
      material.dispose();
      wireframeMat.dispose();
      renderer.dispose();
    };
  }, [selectedTool, toolParams]);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const executeTool = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsExecuting(true);
    setToolResult(null);

    let args: any = {};
    if (selectedTool === 'generate_3d_mesh') {
      args = {
        shape: toolParams.shape || 'torus',
        size: Number(toolParams.size) || 2,
        segments: Number(toolParams.segments) || 32,
        color: toolParams.color || '#6366f1'
      };
    } else if (selectedTool === 'modify_mesh_vertices') {
      args = {
        operation: toolParams.operation || 'displace',
        amount: Number(toolParams.amount) || 1.2,
        axis: toolParams.axis || 'y'
      };
    } else if (selectedTool === 'mesh_boolean') {
      args = {
        operation: toolParams.operation || 'union',
        targetShape: toolParams.targetShape || 'sphere'
      };
    } else if (selectedTool === 'split_mesh') {
      args = {
        axis: toolParams.axis || 'x',
        offset: Number(toolParams.offset) || 0.5
      };
    } else if (selectedTool === 'say_hello') {
      args = { name: toolParams.name || 'Modeler' };
    } else if (selectedTool === 'calculate') {
      args = { expression: toolParams.expression || '100' };
    }

    try {
      const res = await fetch('/api/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: selectedTool, arguments: args }),
      });
      const data = await res.json();
      if (res.ok) {
        setToolResult(data.result);
      } else {
        setToolResult(`Error: ${data.error}`);
      }
    } catch (err: any) {
      setToolResult(`Network Error: ${err.message}`);
    } finally {
      setIsExecuting(false);
      fetchStatusAndLogs();
    }
  };

  const claudeConfig = JSON.stringify({
    mcpServers: {
      "mcp-hello-server": {
        command: "npx",
        args: ["-y", "mcp-sse-proxy", `${appUrl}/api/mcp/sse`]
      }
    }
  }, null, 2);

  const geminiConfig = JSON.stringify({
    mcpClients: [
      { name: "MCP 3D Modeller", transport: "sse", endpoint: `${appUrl}/api/mcp/sse` }
    ]
  }, null, 2);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/50 backdrop-blur sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-600/20 border border-indigo-500/30 rounded-xl text-indigo-400">
              <Box className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-white">Advanced 3D Mesh Modeller & MCP Server</h1>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mr-1.5 animate-pulse"></span>
                  Active
                </span>
              </div>
              <p className="text-xs text-slate-400">Procedural generation, vertex manipulation, CSG boolean operations, and mesh splitting.</p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs bg-slate-900 border border-slate-800 px-4 py-2 rounded-xl">
            <div className="flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-indigo-400" />
              <span className="text-slate-400">Connections:</span>
              <span className="font-semibold text-white">{serverStatus?.activeConnections ?? 0}</span>
            </div>
            <div className="w-px h-4 bg-slate-800"></div>
            <div className="flex items-center gap-1.5">
              <Wrench className="w-4 h-4 text-amber-400" />
              <span className="text-slate-400">Tools:</span>
              <span className="font-semibold text-white">7</span>
            </div>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="border-b border-slate-800 bg-slate-950/80">
        <div className="max-w-7xl mx-auto px-4 flex gap-2 overflow-x-auto">
          {[
            { id: 'playground', label: '3D Modeller Studio', icon: Box },
            { id: 'connectors', label: 'Claude & Gemini Connectors', icon: Sparkles },
            { id: 'inspector', label: 'Live Inspector & Logs', icon: Terminal },
            { id: 'docs', label: 'Protocol & Docs', icon: Code },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 px-4 py-3 border-b-2 font-medium text-sm transition-all whitespace-nowrap ${
                  isActive
                    ? 'border-indigo-500 text-indigo-400 bg-indigo-500/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/50'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
        {activeTab === 'playground' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left: Tool Selection & Form */}
            <div className="lg:col-span-1 space-y-6">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
                <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                  <Wrench className="w-5 h-5 text-indigo-400" />
                  Mesh Modeller Tools
                </h2>
                
                <div className="space-y-2">
                  {[
                    { id: 'generate_3d_mesh', name: 'generate_3d_mesh', desc: 'Create procedural 3D base mesh', icon: Box },
                    { id: 'modify_mesh_vertices', name: 'modify_mesh_vertices', desc: 'Adjust vertices (displace/scale/noise)', icon: Maximize2 },
                    { id: 'mesh_boolean', name: 'mesh_boolean', desc: 'CSG Boolean (add/subtract/intersect)', icon: Layers },
                    { id: 'split_mesh', name: 'split_mesh', desc: 'Split mesh along cutting plane', icon: Scissors },
                    { id: 'say_hello', name: 'say_hello', desc: 'Friendly greeting tool', icon: MessageSquare },
                  ].map((tool) => {
                    const TIcon = tool.icon;
                    return (
                      <div
                        key={tool.id}
                        onClick={() => setSelectedTool(tool.id)}
                        className={`p-3 rounded-xl border cursor-pointer transition-all flex items-center gap-3 ${
                          selectedTool === tool.id
                            ? 'bg-indigo-600/10 border-indigo-500/50 text-white'
                            : 'bg-slate-950/50 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <TIcon className="w-4 h-4 text-indigo-400 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="font-mono text-xs font-semibold truncate">{tool.name}</div>
                          <div className="text-[10px] text-slate-400 truncate">{tool.desc}</div>
                        </div>
                        {selectedTool === tool.id && <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0" />}
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={executeTool} className="mt-6 space-y-4">
                  <h3 className="text-sm font-medium text-slate-300">Tool Parameters</h3>
                  
                  {selectedTool === 'generate_3d_mesh' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">shape</label>
                        <select
                          value={toolParams.shape}
                          onChange={(e) => setToolParams({ ...toolParams, shape: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                        >
                          <option value="torus">Torus</option>
                          <option value="sphere">Sphere</option>
                          <option value="box">Box (Cube)</option>
                          <option value="cylinder">Cylinder</option>
                          <option value="cone">Cone</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs text-slate-400 mb-1 font-mono">size</label>
                          <input
                            type="number"
                            step="0.5"
                            value={toolParams.size}
                            onChange={(e) => setToolParams({ ...toolParams, size: e.target.value })}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-400 mb-1 font-mono">segments</label>
                          <input
                            type="number"
                            value={toolParams.segments}
                            onChange={(e) => setToolParams({ ...toolParams, segments: e.target.value })}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">color</label>
                        <div className="flex gap-2 items-center">
                          <input
                            type="color"
                            value={toolParams.color}
                            onChange={(e) => setToolParams({ ...toolParams, color: e.target.value })}
                            className="w-10 h-10 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer p-1"
                          />
                          <input
                            type="text"
                            value={toolParams.color}
                            onChange={(e) => setToolParams({ ...toolParams, color: e.target.value })}
                            className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedTool === 'modify_mesh_vertices' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">operation</label>
                        <select
                          value={toolParams.operation}
                          onChange={(e) => setToolParams({ ...toolParams, operation: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                        >
                          <option value="displace">Displace / Push-Pull</option>
                          <option value="scale">Scale Vertices</option>
                          <option value="noise">Noise Displacement</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">amount ({toolParams.amount})</label>
                        <input
                          type="range"
                          min="0.2"
                          max="3"
                          step="0.1"
                          value={toolParams.amount}
                          onChange={(e) => setToolParams({ ...toolParams, amount: e.target.value })}
                          className="w-full accent-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">axis</label>
                        <select
                          value={toolParams.axis}
                          onChange={(e) => setToolParams({ ...toolParams, axis: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                        >
                          <option value="all">All Axes</option>
                          <option value="x">X Axis</option>
                          <option value="y">Y Axis</option>
                          <option value="z">Z Axis</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {selectedTool === 'mesh_boolean' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">operation</label>
                        <select
                          value={toolParams.operation}
                          onChange={(e) => setToolParams({ ...toolParams, operation: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                        >
                          <option value="union">Add / Union (+)</option>
                          <option value="subtract">Subtract / Difference (-)</option>
                          <option value="intersect">Intersect</option>
                          <option value="delete">Delete Component</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">target shape</label>
                        <select
                          value={toolParams.targetShape}
                          onChange={(e) => setToolParams({ ...toolParams, targetShape: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                        >
                          <option value="sphere">Sphere</option>
                          <option value="box">Box</option>
                          <option value="cylinder">Cylinder</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {selectedTool === 'split_mesh' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">cutting axis</label>
                        <select
                          value={toolParams.axis}
                          onChange={(e) => setToolParams({ ...toolParams, axis: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                        >
                          <option value="x">X Axis Plane</option>
                          <option value="y">Y Axis Plane</option>
                          <option value="z">Z Axis Plane</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1 font-mono">offset ({toolParams.offset})</label>
                        <input
                          type="range"
                          min="-2"
                          max="2"
                          step="0.1"
                          value={toolParams.offset}
                          onChange={(e) => setToolParams({ ...toolParams, offset: e.target.value })}
                          className="w-full accent-indigo-500"
                        />
                      </div>
                    </div>
                  )}

                  {selectedTool === 'say_hello' && (
                    <div>
                      <label className="block text-xs text-slate-400 mb-1 font-mono">name</label>
                      <input
                        type="text"
                        value={toolParams.name}
                        onChange={(e) => setToolParams({ ...toolParams, name: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isExecuting}
                    className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-2.5 px-4 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 disabled:opacity-50"
                  >
                    {isExecuting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
                    Execute Tool Call
                  </button>
                </form>
              </div>
            </div>

            {/* Right: 3D Viewport & Output console */}
            <div className="lg:col-span-2 space-y-6 flex flex-col">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Box className="w-4 h-4 text-indigo-400" />
                    3D Mesh Modeller Viewport (Three.js WebGL)
                  </h2>
                  <span className="text-[11px] text-slate-400 font-mono">Real-time Procedural Preview</span>
                </div>
                <div ref={mountRef} className="w-full h-[320px] bg-slate-950 rounded-xl border border-slate-800 overflow-hidden relative" />
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col flex-1 min-h-[200px]">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                    <Terminal className="w-5 h-5 text-indigo-400" />
                    Tool Execution Output
                  </h2>
                  <span className="text-xs text-slate-400 font-mono">JSON-RPC / MCP Response</span>
                </div>

                <div className="flex-1 bg-slate-950 border border-slate-800 rounded-xl p-4 font-mono text-sm overflow-auto">
                  {isExecuting ? (
                    <div className="flex items-center justify-center h-full text-slate-400 gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-indigo-400" />
                      <span>Running 3D mesh operation...</span>
                    </div>
                  ) : toolResult ? (
                    <div className="space-y-3">
                      <div className="text-xs text-indigo-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Operation completed successfully
                      </div>
                      <div className="bg-slate-900/80 p-4 rounded-lg border border-slate-800/80 text-emerald-300 whitespace-pre-wrap">
                        {toolResult}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full text-slate-500 text-center">
                      <MessageSquare className="w-8 h-8 mb-2 opacity-40" />
                      <p>Execute any 3D mesh tool (split, boolean, vertex adjustment) to view results.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'connectors' && (
          <div className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
              <h2 className="text-xl font-bold text-white mb-2 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-400" />
                Connecting to Claude Desktop & Gemini Connectors
              </h2>
              <p className="text-sm text-slate-300 mb-6">
                This MCP server supports standard Model Context Protocol transports (SSE & HTTP). Choose your preferred connector configuration below.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold text-white flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-indigo-400" />
                      Claude Desktop Config
                    </h3>
                    <button
                      onClick={() => handleCopy(claudeConfig, 'claude')}
                      className="text-xs bg-slate-900 hover:bg-slate-800 text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700 flex items-center gap-1.5 transition-all"
                    >
                      {copiedKey === 'claude' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'claude' ? 'Copied!' : 'Copy JSON'}
                    </button>
                  </div>
                  <pre className="flex-1 bg-slate-900 p-3.5 rounded-lg text-xs font-mono text-indigo-200 overflow-x-auto border border-slate-800">
                    {claudeConfig}
                  </pre>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold text-white flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      Gemini / SSE Client Config
                    </h3>
                    <button
                      onClick={() => handleCopy(geminiConfig, 'gemini')}
                      className="text-xs bg-slate-900 hover:bg-slate-800 text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700 flex items-center gap-1.5 transition-all"
                    >
                      {copiedKey === 'gemini' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'gemini' ? 'Copied!' : 'Copy JSON'}
                    </button>
                  </div>
                  <pre className="flex-1 bg-slate-900 p-3.5 rounded-lg text-xs font-mono text-amber-200 overflow-x-auto border border-slate-800">
                    {geminiConfig}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'inspector' && (
          <div className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                  <Terminal className="w-5 h-5 text-indigo-400" />
                  Live MCP Request & Tool Call Logs
                </h2>
                <button
                  onClick={fetchStatusAndLogs}
                  className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden font-mono text-xs">
                {logs.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    No MCP requests recorded yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-900 max-h-[500px] overflow-y-auto">
                    {logs.map((log) => (
                      <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-900/50 transition-all">
                        <div className="flex items-center gap-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider ${
                            log.type === 'tool_call' ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20' :
                            log.type === 'connection' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                            log.type === 'error' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                            'bg-slate-800 text-slate-300'
                          }`}>
                            {log.type}
                          </span>
                          <span className="text-slate-300 font-mono">
                            {log.type === 'tool_call' ? `Tool: ${log.details.name}` : JSON.stringify(log.details)}
                          </span>
                        </div>
                        <span className="text-slate-500 text-[11px]">
                          {new Date(log.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'docs' && (
          <div className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Code className="w-5 h-5 text-indigo-400" />
                Advanced 3D Mesh Modeller & MCP Docs
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                This MCP server provides professional 3D mesh modeling primitives accessible to AI models and clients via JSON-RPC & SSE.
              </p>
              
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <h3 className="font-semibold text-white">Advanced Mesh Tools:</h3>
                <ul className="list-disc list-inside space-y-2 text-sm text-slate-300">
                  <li><strong className="text-indigo-400">generate_3d_mesh</strong>: Creates procedural base shapes.</li>
                  <li><strong className="text-indigo-400">modify_mesh_vertices</strong>: Adjusts vertex coordinates (displace, scale, noise).</li>
                  <li><strong className="text-indigo-400">mesh_boolean</strong>: CSG operations (union/add, subtract, intersect, delete).</li>
                  <li><strong className="text-indigo-400">split_mesh</strong>: Cuts meshes along X, Y, or Z planes.</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
