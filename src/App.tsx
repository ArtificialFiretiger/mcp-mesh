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
  Pill,
  GitBranch,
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
  Sliders,
  Palette,
  Camera,
  Undo2,
  Bookmark,
  Link2,
  FolderTree,
  Download,
  Upload,
  FileCode2,
  Info,
  Maximize2,
  Share2,
  ListPlus
} from 'lucide-react';
import { ThreeCanvas } from './components/ThreeCanvas.tsx';
import { TextureCreatorModal, TextureApplyPayload } from './components/TextureCreatorModal.tsx';
import {
  Scene3DObject,
  SceneGroup,
  SceneSnapshot,
  PrimitiveType,
  AttachmentPoint,
  computeBoundingBox,
  getPrimitiveStats,
  SCENE_CONVENTIONS,
} from './types.ts';

const PRESET_COLORS = [
  '#78350f', // Brown (Reindeer body/legs)
  '#92400e', // Amber brown
  '#f59e0b', // Gold / Antler yellow
  '#6366f1', // Indigo
  '#10b981', // Emerald
  '#ef4444', // Red (Rudolph nose)
  '#06b6d4', // Cyan
  '#ec4899', // Pink
  '#f8fafc', // Snow white
  '#1e293b', // Charcoal black
];

interface LogEntry {
  id: string;
  timestamp: string;
  type: 'connection' | 'disconnection' | 'tool_call' | 'request' | 'error';
  details: any;
}

export default function App() {
  const [objects, setObjects] = useState<Scene3DObject[]>([]);
  const [groups, setGroups] = useState<SceneGroup[]>([]);
  const [snapshots, setSnapshots] = useState<{ id: string; name: string; timestamp: string; count: number }[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewPreset, setViewPreset] = useState<'iso' | 'top' | 'front' | 'side'>('iso');
  const [activeTab, setActiveTab] = useState<'editor' | 'mcp' | 'logs'>('editor');
  const [canUndo, setCanUndo] = useState(false);

  // Modals & Panels
  const [showRenderModal, setShowRenderModal] = useState(false);
  const [renderImage, setRenderImage] = useState<string | null>(null);
  const [renderAngle, setRenderAngle] = useState<'isometric' | 'front' | 'side' | 'top' | 'three-quarters' | 'back'>('isometric');
  const [isRendering, setIsRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  const [showAttachModal, setShowAttachModal] = useState(false);
  const [attachSourceId, setAttachSourceId] = useState('');
  const [attachTargetId, setAttachTargetId] = useState('');
  const [attachSourcePoint, setAttachSourcePoint] = useState<AttachmentPoint>('bottom');
  const [attachTargetPoint, setAttachTargetPoint] = useState<AttachmentPoint>('top');
  const [attachOffset, setAttachOffset] = useState<[number, number, number]>([0, 0, 0]);

  const [showBatchModal, setShowBatchModal] = useState(false);
  const [showTextureModal, setShowTextureModal] = useState(false);
  const [showImportExportModal, setShowImportExportModal] = useState(false);
  const [importContent, setImportContent] = useState('');
  const [importFormat, setImportFormat] = useState<'auto' | 'obj' | 'gltf'>('auto');
  const [importMerge, setImportMerge] = useState(true);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [showConventions, setShowConventions] = useState(false);
  const [snapshotNameInput, setSnapshotNameInput] = useState('');
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);

  // Logs & Server status
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [serverStatus, setServerStatus] = useState<any>({ status: 'online' });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // MCP Tester state
  const [testerTool, setTesterTool] = useState<string>('render_scene');
  const [testerArgs, setTesterArgs] = useState<string>(
    JSON.stringify({ camera_angle: 'isometric', width: 640, height: 480 }, null, 2)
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

  const safeParseJson = async (res: Response) => {
    const text = await res.text();
    const contentType = res.headers.get('content-type') || '';
    const trimmed = text.trim();
    if (trimmed.startsWith('<') || (!contentType.includes('json') && !trimmed.startsWith('{') && !trimmed.startsWith('['))) {
      throw new Error(`Server returned HTTP ${res.status} (${res.statusText || 'non-JSON response'})`);
    }
    return JSON.parse(text);
  };

  // Fetch 3D Scene Objects & Server Status
  const fetchSceneAndStatus = async () => {
    try {
      const [resScene, resStatus, resLogs] = await Promise.all([
        fetch(`${currentPathPrefix}/api/scene`).catch(() => null),
        fetch(`${currentPathPrefix}/api/status`).catch(() => null),
        fetch(`${currentPathPrefix}/api/logs`).catch(() => null),
      ]);

      if (resScene && resScene.ok) {
        const sceneData = await safeParseJson(resScene);
        if (Array.isArray(sceneData.objects)) setObjects(sceneData.objects);
        if (Array.isArray(sceneData.groups)) setGroups(sceneData.groups);
        if (Array.isArray(sceneData.snapshots)) setSnapshots(sceneData.snapshots);
        setCanUndo(Boolean(sceneData.canUndo));
      }
      if (resStatus && resStatus.ok) setServerStatus(await safeParseJson(resStatus));
      if (resLogs && resLogs.ok) setLogs(await safeParseJson(resLogs));
    } catch {
      // ignore polling hiccups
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
      fetchSceneAndStatus();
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
    setObjects(prev => prev.map(o => (o.id === selectedId ? updated : o)));

    try {
      await fetch(`${currentPathPrefix}/api/scene/modify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selectedId, ...updates }),
      });
    } catch (err) {
      console.error('Failed to update object', err);
    }
  };

  // Apply texture to all objects (sequential to avoid file-write races on PHP hosting)
  const handleApplyTextureToAll = async (payload: TextureApplyPayload) => {
    const targets = [...objects];
    setObjects(prev => prev.map(o => ({ ...o, ...payload })));
    try {
      for (const o of targets) {
        await fetch(`${currentPathPrefix}/api/scene/modify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: o.id, ...payload }),
        });
      }
      fetchSceneAndStatus();
    } catch (err) {
      console.error('Failed to apply texture to all objects', err);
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
      fetchSceneAndStatus();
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
      groupId: selected.groupId,
      points: selected.points,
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
      fetchSceneAndStatus();
    } catch (err) {
      console.error('Failed to duplicate object', err);
    }
  };

  // Attachment Handler
  const handleExecuteAttach = async () => {
    if (!attachSourceId || !attachTargetId) return;
    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_id: attachSourceId,
          target_id: attachTargetId,
          source_point: attachSourcePoint,
          target_point: attachTargetPoint,
          offset: attachOffset,
        }),
      });
      const data = await res.json();
      if (data.objects) setObjects(data.objects);
      setShowAttachModal(false);
      fetchSceneAndStatus();
    } catch (err) {
      console.error('Failed to attach object', err);
    }
  };

  // Undo Handler
  const handleUndo = async () => {
    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/undo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.objects) {
        setObjects(data.objects);
        if (data.groups) setGroups(data.groups);
      }
      fetchSceneAndStatus();
    } catch (err) {
      console.error('Undo failed', err);
    }
  };

  // Save Snapshot
  const handleSaveSnapshot = async () => {
    const name = snapshotNameInput.trim() || `Scene Snapshot ${snapshots.length + 1}`;
    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/snapshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', name }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setSnapshotNotice(data.error || 'Failed to save snapshot');
      } else {
        if (Array.isArray(data.snapshots)) setSnapshots(data.snapshots);
        setSnapshotNameInput('');
        setSnapshotNotice(`Saved "${name}"`);
        setTimeout(() => setSnapshotNotice(null), 2500);
      }
      fetchSceneAndStatus();
    } catch (err) {
      console.error('Failed to save snapshot', err);
      setSnapshotNotice('Failed to save snapshot');
    }
  };

  // Restore Snapshot
  const handleRestoreSnapshot = async (id: string, name: string) => {
    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/snapshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore', id, name }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setSnapshotNotice(data.error || 'Failed to restore snapshot');
        return;
      }
      if (Array.isArray(data.objects)) {
        setObjects(data.objects);
        if (selectedId && !data.objects.some((o: Scene3DObject) => o.id === selectedId)) {
          setSelectedId(null);
        }
      }
      if (Array.isArray(data.groups)) setGroups(data.groups);
      if (Array.isArray(data.snapshots)) setSnapshots(data.snapshots);
      setSnapshotNotice(`Restored "${name}" (${Array.isArray(data.objects) ? data.objects.length : 0} objects)`);
      setTimeout(() => setSnapshotNotice(null), 2500);
      fetchSceneAndStatus();
    } catch (err) {
      console.error('Failed to restore snapshot', err);
      setSnapshotNotice('Failed to restore snapshot');
    }
  };

  // Delete Snapshot
  const handleDeleteSnapshot = async (id: string, name: string) => {
    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/snapshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', id, name }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.snapshots)) {
        setSnapshots(data.snapshots);
      }
      fetchSceneAndStatus();
    } catch (err) {
      console.error('Failed to delete snapshot', err);
    }
  };

  // Render Scene Screenshot
  const handleCaptureRender = async (angle = renderAngle) => {
    setIsRendering(true);
    setRenderAngle(angle);
    setRenderError(null);
    try {
      const url = `${currentPathPrefix}/api/scene/render?angle=${encodeURIComponent(angle)}`;
      let res = await fetch(url);
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        await new Promise(r => setTimeout(r, 400));
        res = await fetch(url);
      }
      const data = await safeParseJson(res);
      if (!res.ok || data.error) {
        setRenderError(data.error || `Render failed with status ${res.status}`);
        return;
      }
      if (data.dataUrl) {
        setRenderImage(data.dataUrl);
      } else {
        setRenderError('Render completed without image data');
      }
    } catch (err: any) {
      setRenderError(err?.message || 'Unable to render scene');
    } finally {
      setIsRendering(false);
    }
  };

  // Batch templates (e.g. Reindeer / Deer)
  const handleBuildReindeerTemplate = async () => {
    const reindeerBatch = {
      group_name: `Reindeer ${groups.length + 1}`,
      objects: [
        // Body (Capsule rotated horizontally)
        { type: 'capsule', name: 'Body', position: [0, 2.2, 0], rotation: [90, 0, 0], scale: [1.8, 2.2, 1.8], color: '#78350f' },
        // Legs (4 Capsules/Cylinders)
        { type: 'capsule', name: 'Leg FL', position: [-0.8, 1, 1], rotation: [0, 0, 0], scale: [0.35, 1.3, 0.35], color: '#592b0c' },
        { type: 'capsule', name: 'Leg FR', position: [0.8, 1, 1], rotation: [0, 0, 0], scale: [0.35, 1.3, 0.35], color: '#592b0c' },
        { type: 'capsule', name: 'Leg BL', position: [-0.8, 1, -1], rotation: [0, 0, 0], scale: [0.35, 1.3, 0.35], color: '#592b0c' },
        { type: 'capsule', name: 'Leg BR', position: [0.8, 1, -1], rotation: [0, 0, 0], scale: [0.35, 1.3, 0.35], color: '#592b0c' },
        // Neck (Angled capsule)
        { type: 'capsule', name: 'Neck', position: [0, 3.2, 1.3], rotation: [-35, 0, 0], scale: [0.55, 1.2, 0.55], color: '#78350f' },
        // Head (Capsule)
        { type: 'capsule', name: 'Head', position: [0, 4.0, 1.8], rotation: [15, 0, 0], scale: [0.75, 1.1, 0.75], color: '#92400e' },
        // Rudolph Red Nose (Sphere)
        { type: 'sphere', name: 'Red Nose', position: [0, 3.8, 2.5], rotation: [0, 0, 0], scale: [0.35, 0.35, 0.35], color: '#ef4444' },
        // Ears (2 Cones)
        { type: 'cone', name: 'Ear Left', position: [-0.65, 4.5, 1.6], rotation: [0, 0, 35], scale: [0.3, 0.7, 0.2], color: '#592b0c' },
        { type: 'cone', name: 'Ear Right', position: [0.65, 4.5, 1.6], rotation: [0, 0, -35], scale: [0.3, 0.7, 0.2], color: '#592b0c' },
        // Antlers (Curved Tubes / Cylinders)
        {
          type: 'curved_tube',
          name: 'Antler Left',
          position: [-0.5, 4.7, 1.7],
          rotation: [0, 15, 20],
          scale: [1, 1, 1],
          color: '#f59e0b',
          points: [[0, 0, 0], [-0.3, 0.6, -0.1], [-0.6, 1.3, 0.1], [-0.9, 1.8, 0.4]],
        },
        {
          type: 'curved_tube',
          name: 'Antler Right',
          position: [0.5, 4.7, 1.7],
          rotation: [0, -15, -20],
          scale: [1, 1, 1],
          color: '#f59e0b',
          points: [[0, 0, 0], [0.3, 0.6, -0.1], [0.6, 1.3, 0.1], [0.9, 1.8, 0.4]],
        },
        // Tail
        { type: 'cone', name: 'Tail', position: [0, 2.5, -1.8], rotation: [-120, 0, 0], scale: [0.35, 0.6, 0.35], color: '#592b0c' },
      ],
    };

    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reindeerBatch),
      });
      const data = await res.json();
      if (data.objects) setObjects(data.objects);
      if (data.groups) setGroups(data.groups);
      setShowBatchModal(false);
      fetchSceneAndStatus();
    } catch (err) {
      console.error('Failed to create reindeer batch', err);
    }
  };

  // Export scene as OBJ (+ companion MTL & textures) or glTF (with embedded textures)
  const handleExportScene = async (format: 'obj' | 'gltf') => {
    const triggerDownload = (href: string, filename: string, revokeAfter = false) => {
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (revokeAfter) {
        setTimeout(() => URL.revokeObjectURL(href), 1000);
      }
    };

    try {
      const res = await fetch(`${currentPathPrefix}/api/scene/export?format=${format}`);
      const json = await res.json();
      if (!json.success) return;

      if (format === 'gltf') {
        const textContent = JSON.stringify(json.data, null, 2);
        const blob = new Blob([textContent], { type: 'model/gltf+json' });
        triggerDownload(URL.createObjectURL(blob), `scene_${new Date().toISOString().slice(0, 10)}.gltf`, true);
      } else {
        const objBlob = new Blob([String(json.data)], { type: 'text/plain;charset=utf-8' });
        triggerDownload(URL.createObjectURL(objBlob), 'scene.obj', true);

        if (typeof json.mtl === 'string' && json.mtl.trim()) {
          const mtlBlob = new Blob([json.mtl], { type: 'text/plain;charset=utf-8' });
          setTimeout(() => triggerDownload(URL.createObjectURL(mtlBlob), 'scene.mtl', true), 150);
        }

        if (Array.isArray(json.textures)) {
          json.textures.forEach((tex: any, idx: number) => {
            if (tex?.filename && typeof tex?.dataUrl === 'string' && tex.dataUrl.startsWith('data:image/')) {
              setTimeout(() => triggerDownload(tex.dataUrl, tex.filename, false), 300 + idx * 180);
            }
          });
        }
      }
    } catch (err) {
      console.error('Export failed', err);
    }
  };

  // Import scene from OBJ or glTF text/file
  const handleImportScene = async () => {
    if (!importContent.trim()) return;
    setIsImporting(true);
    setImportStatus(null);
    try {
      const detectedFmt = importFormat === 'auto'
        ? (importContent.trim().startsWith('{') ? 'gltf' : 'obj')
        : importFormat;

      const res = await fetch(`${currentPathPrefix}/api/scene/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: importContent,
          format: detectedFmt,
          merge: importMerge,
        }),
      });
      const data = await res.json();
      if (data.success && data.objects) {
        setObjects(data.objects);
        if (data.groups) setGroups(data.groups);
        setImportStatus(data.message || 'Scene imported successfully!');
        setImportContent('');
        fetchSceneAndStatus();
      } else {
        setImportStatus(`Import error: ${data.error || 'Failed to parse input'}`);
      }
    } catch (err: any) {
      setImportStatus(`Import failed: ${err.message}`);
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.gltf') || lower.endsWith('.json')) {
      setImportFormat('gltf');
    } else if (lower.endsWith('.obj')) {
      setImportFormat('obj');
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportContent(reader.result);
      }
    };
    reader.readAsText(file);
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
      if (data.result?.content) {
        const textItem = data.result.content.find((c: any) => c.type === 'text');
        const imgItem = data.result.content.find((c: any) => c.type === 'image');
        if (imgItem?.data) {
          setRenderImage(`data:${imgItem.mimeType || 'image/png'};base64,${imgItem.data}`);
          setShowRenderModal(true);
        }
        setTesterResult(textItem?.text || JSON.stringify(data.result, null, 2));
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
  const selectedBBox = selectedObject ? computeBoundingBox(selectedObject) : null;
  const selectedStats = selectedObject ? getPrimitiveStats(selectedObject.type) : null;

  const claudeDesktopConfig = JSON.stringify(
    {
      mcpServers: {
        "3d-scene-server": {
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
      <header className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur sticky top-0 z-50 px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
              <Box className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">3D Scene Studio & MCP Server</h1>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Active
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                  <FolderTree className="w-3 h-3" />
                  /mcp-server
                </span>
              </div>
              <p className="text-xs text-slate-400">24 MCP Tools • Visual 3D Screenshot Render • Texture Import • OBJ & glTF • Groups & Snapping</p>
            </div>
          </div>

          {/* Quick Action Buttons & Tabs */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTextureModal(true)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-all"
            >
              <Palette className="w-3.5 h-3.5 text-amber-400" />
              <span>Textures</span>
            </button>

            <button
              onClick={() => {
                setImportStatus(null);
                setShowImportExportModal(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-all"
            >
              <FileCode2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>OBJ / glTF</span>
            </button>

            <button
              onClick={() => {
                setShowRenderModal(true);
                handleCaptureRender('isometric');
              }}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5 shadow-lg shadow-indigo-600/20 transition-all"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>3D Render Tool</span>
            </button>

            <button
              onClick={handleUndo}
              disabled={!canUndo}
              title="Undo last action"
              className="p-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-40 transition-all"
            >
              <Undo2 className="w-4 h-4" />
            </button>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-xl text-xs font-medium">
              <button
                onClick={() => setActiveTab('editor')}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                  activeTab === 'editor' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>Editor</span>
              </button>
              <button
                onClick={() => setActiveTab('mcp')}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                  activeTab === 'mcp' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>MCP Tools (20)</span>
              </button>
              <button
                onClick={() => setActiveTab('logs')}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                  activeTab === 'logs' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Activity</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-5 space-y-4">
        {activeTab === 'editor' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-140px)] min-h-[640px]">
            {/* Left 3D Viewport Column */}
            <div className="lg:col-span-8 flex flex-col h-full space-y-3">
              {/* Primitive Toolbar with Capsules & Curved Tubes */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mr-1.5 flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5 text-indigo-400" />
                    Primitives:
                  </span>
                  {[
                    { type: 'capsule', label: 'Capsule (Limb)', icon: Pill },
                    { type: 'curved_tube', label: 'Curved Tube (Antler)', icon: GitBranch },
                    { type: 'box', label: 'Cube', icon: Box },
                    { type: 'sphere', label: 'Sphere', icon: Circle },
                    { type: 'cylinder', label: 'Cylinder', icon: Cylinder },
                    { type: 'cone', label: 'Cone', icon: Cone },
                    { type: 'pyramid', label: 'Pyramid', icon: Triangle },
                    { type: 'torus', label: 'Torus', icon: Donut },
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

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowBatchModal(true)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 text-xs font-medium hover:bg-indigo-600/30 transition-all"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>Batch Builder</span>
                  </button>

                  <button
                    onClick={() => setShowConventions(!showConventions)}
                    className={`p-1.5 rounded-lg border text-xs transition-all ${
                      showConventions ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                    title="Toggle 3D Coordinate Conventions"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Conventions Banner */}
              {showConventions && (
                <div className="bg-slate-900 border border-indigo-500/40 rounded-xl p-3 text-xs text-slate-300 space-y-1.5 shadow-xl animate-in fade-in">
                  <div className="flex items-center justify-between font-semibold text-white">
                    <span>Documented 3D Conventions:</span>
                    <span className="text-[11px] text-indigo-400 font-mono">XYZ Right-Handed</span>
                  </div>
                  <ul className="grid grid-cols-2 gap-2 text-[11px] text-slate-400 font-mono">
                    <li><strong className="text-white">Coordinate System:</strong> Y-Up, X-Right, Z-Forward</li>
                    <li><strong className="text-white">Rotations:</strong> Degrees [0, 360] applied in XYZ order</li>
                    <li><strong className="text-white">Pivots:</strong> Center of mass [0, 0, 0] local</li>
                    <li><strong className="text-white">Capsule:</strong> Radius 0.4, Height 1.6 (perfect for animal limbs)</li>
                  </ul>
                </div>
              )}

              {/* Three.js Interactive Canvas */}
              <div className="flex-1 w-full relative">
                <ThreeCanvas
                  objects={objects}
                  selectedId={selectedId}
                  onSelectObject={setSelectedId}
                  viewPreset={viewPreset}
                  onScreenshotReady={(dataUrl) => {
                    fetch(`${currentPathPrefix}/api/scene/webgl-screenshot`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ dataUrl }),
                    }).catch(() => {});
                  }}
                />

                {/* Viewport Floating Controls */}
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 bg-slate-900/90 border border-slate-800/80 px-3 py-1.5 rounded-full shadow-2xl backdrop-blur text-xs font-medium">
                  <span className="text-slate-400 text-[11px] mr-1">Camera:</span>
                  {(['iso', 'front', 'side', 'top'] as const).map(preset => (
                    <button
                      key={preset}
                      onClick={() => setViewPreset(preset)}
                      className={`px-2.5 py-1 rounded-full text-[11px] transition-all capitalize ${
                        viewPreset === preset ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <div className="w-px h-3.5 bg-slate-800 mx-1" />
                  <button
                    onClick={() => {
                      if (selectedId) {
                        setAttachSourceId(selectedId);
                        const other = objects.find(o => o.id !== selectedId);
                        if (other) setAttachTargetId(other.id);
                      }
                      setShowAttachModal(true);
                    }}
                    className="flex items-center gap-1 text-emerald-400 hover:text-emerald-300 ml-1 text-[11px]"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Attach Tool</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Inspector & Scene Tree Column */}
            <div className="lg:col-span-4 flex flex-col h-full space-y-4 overflow-y-auto pr-1">
              {/* Selected Object Full Transform & Bounding Box Inspector */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-indigo-400" />
                    <h2 className="text-sm font-semibold text-white">Full Transform Inspector</h2>
                  </div>
                  {selectedObject ? (
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 uppercase font-bold">
                      {selectedObject.type}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 italic">Select an object</span>
                  )}
                </div>

                {selectedObject && selectedBBox ? (
                  <div className="space-y-4 text-xs font-mono">
                    {/* Name & ID */}
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <label className="text-slate-400 text-[11px] block mb-1">Name</label>
                        <input
                          type="text"
                          value={selectedObject.name}
                          onChange={(e) => handleUpdateSelected({ name: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-white focus:outline-none focus:border-indigo-500 text-xs"
                        />
                      </div>
                      <div className="w-24">
                        <label className="text-slate-400 text-[11px] block mb-1">ID</label>
                        <input
                          type="text"
                          readOnly
                          value={selectedObject.id}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5 text-slate-500 text-[10px]"
                        />
                      </div>
                    </div>

                    {/* Calculated Bounding Box Display */}
                    <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between text-indigo-300 font-semibold">
                        <span>3D Bounding Box</span>
                        <span className="text-[10px] text-slate-400">Size: {selectedBBox.size.join(' × ')}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-slate-400 text-[10px]">
                        <div>Min: <span className="text-white">[{selectedBBox.min.join(', ')}]</span></div>
                        <div>Max: <span className="text-white">[{selectedBBox.max.join(', ')}]</span></div>
                        <div>Center: <span className="text-white">[{selectedBBox.center.join(', ')}]</span></div>
                        <div>Top: <span className="text-emerald-400">[{selectedBBox.attachmentPoints.top.join(', ')}]</span></div>
                      </div>
                    </div>

                    {/* Position X, Y, Z */}
                    <div>
                      <span className="text-slate-400 text-[11px] block mb-1">Position (X, Y, Z)</span>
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

                    {/* Rotation X, Y, Z (DEGREES) */}
                    <div>
                      <span className="text-slate-400 text-[11px] block mb-1">Rotation Degrees (0 - 360°)</span>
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

                    {/* Color */}
                    <div>
                      <span className="text-slate-400 text-[11px] block mb-1.5">Color & Styling</span>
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

                    {/* Texture & PBR Surface */}
                    <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-300 text-[11px] font-semibold flex items-center gap-1.5">
                          <Palette className="w-3.5 h-3.5 text-amber-400" />
                          <span>Texture &amp; PBR</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          {selectedObject.textureDataUrl && (
                            <button
                              onClick={() => handleUpdateSelected({
                                textureDataUrl: null,
                                bumpMapDataUrl: null,
                                textureName: null,
                                textureRepeat: [1, 1],
                                bumpScale: 0,
                              })}
                              className="px-2 py-0.5 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-[10px]"
                            >
                              Clear
                            </button>
                          )}
                          <button
                            onClick={() => setShowTextureModal(true)}
                            className="px-2.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-medium"
                          >
                            {selectedObject.textureDataUrl ? 'Change' : 'Create / Upload'}
                          </button>
                        </div>
                      </div>

                      {selectedObject.textureDataUrl && (
                        <div className="flex items-center gap-2.5 bg-slate-900/70 p-2 rounded-lg border border-slate-800">
                          <img
                            src={selectedObject.textureDataUrl}
                            alt={selectedObject.textureName || 'Applied texture'}
                            className="w-10 h-10 rounded object-cover border border-slate-700 shrink-0"
                          />
                          <div className="min-w-0 flex-1 text-[10px]">
                            <div className="text-white truncate font-medium">
                              {selectedObject.textureName || 'Custom Texture'}
                            </div>
                            <div className="text-slate-400">
                              Tile: {(selectedObject.textureRepeat?.[0] ?? 1)}×{(selectedObject.textureRepeat?.[1] ?? 1)}
                              {selectedObject.bumpMapDataUrl ? ' • Bump' : ''}
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <div>
                          <div className="flex justify-between text-slate-400 mb-0.5">
                            <span>Roughness</span>
                            <span className="text-white">{(selectedObject.roughness ?? 0.35).toFixed(2)}</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={selectedObject.roughness ?? 0.35}
                            onChange={(e) => handleUpdateSelected({ roughness: parseFloat(e.target.value) })}
                            className="w-full accent-amber-500"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-slate-400 mb-0.5">
                            <span>Metalness</span>
                            <span className="text-white">{(selectedObject.metalness ?? 0.2).toFixed(2)}</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={selectedObject.metalness ?? 0.2}
                            onChange={(e) => handleUpdateSelected({ metalness: parseFloat(e.target.value) })}
                            className="w-full accent-emerald-500"
                          />
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-[10px] text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedObject.wireframe)}
                          onChange={(e) => handleUpdateSelected({ wireframe: e.target.checked })}
                          className="rounded border-slate-700 bg-slate-900"
                        />
                        <span>Wireframe mode</span>
                      </label>
                    </div>

                    {/* Actions */}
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
                    <p>Click any shape in the 3D scene to inspect full rotation, scale, position, and bounding box coordinates.</p>
                  </div>
                )}
              </div>

              {/* Scene Hierarchy & Groups */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex-1 flex flex-col min-h-[220px]">
                <div className="flex items-center justify-between mb-3 border-b border-slate-800 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-indigo-400" />
                    <h2 className="text-sm font-semibold text-white">Scene Objects ({objects.length})</h2>
                  </div>
                  {groups.length > 0 && (
                    <span className="text-[11px] text-amber-400 font-mono">
                      {groups.length} {groups.length === 1 ? 'Group' : 'Groups'}
                    </span>
                  )}
                </div>

                <div className="flex-1 space-y-1.5 overflow-y-auto max-h-56 pr-1 font-mono text-xs">
                  {objects.map(obj => {
                    const grp = groups.find(g => g.id === obj.groupId);
                    return (
                      <div
                        key={obj.id}
                        onClick={() => setSelectedId(obj.id)}
                        className={`p-2 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                          selectedId === obj.id
                            ? 'bg-indigo-600/15 border-indigo-500 text-white'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/30"
                            style={{ backgroundColor: obj.color }}
                          />
                          <span className="truncate font-medium">{obj.name}</span>
                          <span className="text-[10px] text-slate-500 uppercase">({obj.type})</span>
                        </div>
                        {grp && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                            {grp.name}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Snapshot bookmark bar */}
                <div className="mt-3 pt-3 border-t border-slate-800 flex items-center gap-2">
                  <input
                    type="text"
                    value={snapshotNameInput}
                    onChange={(e) => setSnapshotNameInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveSnapshot();
                    }}
                    placeholder="Snapshot name..."
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white"
                  />
                  <button
                    onClick={handleSaveSnapshot}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-medium flex items-center gap-1 hover:bg-indigo-500"
                  >
                    <Bookmark className="w-3 h-3" />
                    <span>Save</span>
                  </button>
                </div>

                {snapshotNotice && (
                  <div className="mt-1.5 text-[10px] font-mono text-emerald-400">
                    {snapshotNotice}
                  </div>
                )}

                {snapshots.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {snapshots.map(s => (
                      <div
                        key={s.id}
                        className="inline-flex items-center rounded bg-slate-950 border border-slate-800 overflow-hidden"
                      >
                        <button
                          onClick={() => handleRestoreSnapshot(s.id, s.name)}
                          className="px-2 py-0.5 text-[10px] text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                          title={`Restore "${s.name}" (${s.count ?? '?'} objects)`}
                        >
                          ↺ {s.name}{typeof s.count === 'number' ? ` (${s.count})` : ''}
                        </button>
                        <button
                          onClick={() => handleDeleteSnapshot(s.id, s.name)}
                          className="px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-red-400 hover:bg-slate-900 border-l border-slate-800 transition-colors"
                          title={`Delete snapshot "${s.name}"`}
                          aria-label={`Delete snapshot ${s.name}`}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* MCP Tab */}
        {activeTab === 'mcp' && (
          <div className="space-y-6">
            {/* Connectors Banner */}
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
                  <h2 className="text-base font-semibold text-white">Interactive MCP Tool Tester (24 Tools)</h2>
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
                      if (t === 'render_scene') {
                        setTesterArgs(JSON.stringify({ camera_angle: 'isometric', width: 640, height: 480 }, null, 2));
                      } else if (t === 'export_scene') {
                        setTesterArgs(JSON.stringify({ format: 'gltf' }, null, 2));
                      } else if (t === 'import_scene') {
                        setTesterArgs(JSON.stringify({
                          format: 'obj',
                          merge: true,
                          content: "o ImportedBox\nv -0.5 0.5 -0.5\nv 0.5 0.5 -0.5\nv 0.5 1.5 -0.5\nv -0.5 1.5 -0.5\nv -0.5 0.5 0.5\nv 0.5 0.5 0.5\nv 0.5 1.5 0.5\nv -0.5 1.5 0.5\nf 5 6 7\nf 5 7 8"
                        }, null, 2));
                      } else if (t === 'import_texture') {
                        setTesterArgs(JSON.stringify({
                          name: 'Sample Blue Tile',
                          data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
                          apply_to: objects[0]?.id || 'obj-cube-1',
                          texture_repeat: [2, 2]
                        }, null, 2));
                      } else if (t === 'apply_texture') {
                        setTesterArgs(JSON.stringify({
                          texture_id: 'tex-...',
                          object_id: objects[0]?.id || 'obj-cube-1',
                          texture_repeat: [2, 2],
                          roughness: 0.5,
                          metalness: 0.1
                        }, null, 2));
                      } else if (t === 'delete_texture') {
                        setTesterArgs(JSON.stringify({
                          texture_id: 'tex-...'
                        }, null, 2));
                      } else if (t === 'list_textures') {
                        setTesterArgs('{}');
                      } else if (t === 'batch_add_objects') {
                        setTesterArgs(JSON.stringify({
                          group_name: 'Robot',
                          objects: [
                            { type: 'capsule', name: 'Body', position: [0, 2, 0], scale: [1.2, 1.8, 1.2], color: '#6366f1' },
                            { type: 'sphere', name: 'Head', position: [0, 3.4, 0], scale: [0.8, 0.8, 0.8], color: '#06b6d4' }
                          ]
                        }, null, 2));
                      } else if (t === 'attach_object') {
                        setTesterArgs(JSON.stringify({
                          source_id: objects[0]?.id || 'obj-cube-1',
                          target_id: objects[1]?.id || 'obj-sphere-1',
                          source_point: 'bottom',
                          target_point: 'top',
                          offset: [0, 0, 0]
                        }, null, 2));
                      } else if (t === 'create_group') {
                        setTesterArgs(JSON.stringify({
                          name: 'Creature',
                          object_ids: objects.slice(0, 2).map(o => o.id)
                        }, null, 2));
                      } else if (t === 'transform_group') {
                        setTesterArgs(JSON.stringify({
                          group_id_or_name: groups[0]?.name || 'Reindeer',
                          offset_position: [0, 1, 0],
                          scale_multiplier: 1.2
                        }, null, 2));
                      } else if (t === 'duplicate_group') {
                        setTesterArgs(JSON.stringify({
                          group_id_or_name: groups[0]?.name || 'Reindeer',
                          new_group_name: 'Reindeer Clone',
                          offset: [4, 0, 0]
                        }, null, 2));
                      } else if (t === 'save_snapshot') {
                        setTesterArgs(JSON.stringify({ name: 'checkpoint_1' }, null, 2));
                      } else if (t === 'restore_snapshot') {
                        setTesterArgs(JSON.stringify({ name: 'checkpoint_1' }, null, 2));
                      } else if (t === 'list_objects' || t === 'undo' || t === 'list_groups' || t === 'list_snapshots' || t === 'clear_scene') {
                        setTesterArgs('{}');
                      } else if (t === 'hello') {
                        setTesterArgs(JSON.stringify({ name: 'Claude' }, null, 2));
                      }
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none"
                  >
                    <option value="render_scene">render_scene (Screenshot Image)</option>
                    <option value="export_scene">export_scene (OBJ / glTF 2.0)</option>
                    <option value="import_scene">import_scene (OBJ / glTF 2.0)</option>
                    <option value="import_texture">import_texture (Upload / URL Image)</option>
                    <option value="list_textures">list_textures (Server Library)</option>
                    <option value="apply_texture">apply_texture (Assign to Object)</option>
                    <option value="delete_texture">delete_texture</option>
                    <option value="batch_add_objects">batch_add_objects (Multi-shape create)</option>
                    <option value="attach_object">attach_object (Connection Points)</option>
                    <option value="list_objects">list_objects (Full transforms & bbox)</option>
                    <option value="create_group">create_group</option>
                    <option value="transform_group">transform_group</option>
                    <option value="duplicate_group">duplicate_group</option>
                    <option value="delete_group">delete_group</option>
                    <option value="list_groups">list_groups</option>
                    <option value="save_snapshot">save_snapshot</option>
                    <option value="restore_snapshot">restore_snapshot</option>
                    <option value="undo">undo</option>
                    <option value="list_snapshots">list_snapshots</option>
                    <option value="add_object">add_object</option>
                    <option value="modify_object">modify_object</option>
                    <option value="delete_object">delete_object</option>
                    <option value="clear_scene">clear_scene</option>
                    <option value="hello">hello</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="text-xs text-slate-400 block mb-1 font-mono">Arguments JSON</label>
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
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-800/60 text-xs text-slate-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Supports render_scene, batching, attachments, grouping, undo</span>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* Live Logs */}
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
                  No activity recorded yet. Connect Gemini/Claude or use the 3D editor!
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

      {/* Screenshot / Render Modal */}
      {showRenderModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Camera className="w-5 h-5 text-indigo-400" />
                <h3 className="font-semibold text-white">3D Scene Screenshot & Render Tool</h3>
              </div>
              <button
                onClick={() => setShowRenderModal(false)}
                className="text-slate-400 hover:text-white text-xs px-2 py-1"
              >
                ✕ Close
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-400 font-mono">Camera Angle:</span>
              {(['isometric', 'front', 'side', 'top', 'three-quarters', 'back'] as const).map(angle => (
                <button
                  key={angle}
                  onClick={() => handleCaptureRender(angle)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition-all ${
                    renderAngle === angle ? 'bg-indigo-600 text-white' : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {angle}
                </button>
              ))}
            </div>

            {/* Image Preview */}
            <div className="w-full h-80 bg-slate-950 rounded-xl border border-slate-800 overflow-hidden flex items-center justify-center relative">
              {isRendering ? (
                <div className="flex items-center gap-2 text-indigo-400 text-xs">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Generating 3D render...</span>
                </div>
              ) : renderError ? (
                <div className="flex flex-col items-center gap-3 px-6 text-center">
                  <span className="text-xs text-red-400 font-mono">{renderError}</span>
                  <button
                    onClick={() => handleCaptureRender(renderAngle)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry Render</span>
                  </button>
                </div>
              ) : renderImage ? (
                <img src={renderImage} alt="3D Scene Render" className="w-full h-full object-contain" />
              ) : (
                <span className="text-xs text-slate-500">No render captured yet</span>
              )}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Tool: <code className="text-indigo-300 font-mono">render_scene</code> returns image directly to Gemini/Claude</span>
              {renderImage && (
                <a
                  href={renderImage}
                  download={`3d_render_${renderAngle}.png`}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white flex items-center gap-1.5 transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PNG</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Attach Modal */}
      {showAttachModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Link2 className="w-5 h-5 text-emerald-400" />
                <h3 className="font-semibold text-white">Attachment & Connection Point Tool</h3>
              </div>
              <button
                onClick={() => setShowAttachModal(false)}
                className="text-slate-400 hover:text-white text-xs px-2 py-1"
              >
                ✕ Close
              </button>
            </div>

            <p className="text-xs text-slate-400">
              Aligns connection points (e.g. bottom of Antler to top of Head) with zero coordinate guesswork.
            </p>

            <div className="grid grid-cols-2 gap-4 text-xs font-mono">
              <div>
                <label className="text-slate-400 block mb-1">Source Object (Moves)</label>
                <select
                  value={attachSourceId}
                  onChange={(e) => setAttachSourceId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-white"
                >
                  <option value="">Select source...</option>
                  {objects.map(o => (
                    <option key={o.id} value={o.id}>{o.name} ({o.type})</option>
                  ))}
                </select>
                <label className="text-slate-400 block mt-2 mb-1">Source Point</label>
                <select
                  value={attachSourcePoint}
                  onChange={(e) => setAttachSourcePoint(e.target.value as AttachmentPoint)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-white"
                >
                  <option value="bottom">Bottom</option>
                  <option value="top">Top</option>
                  <option value="center">Center</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                  <option value="front">Front</option>
                  <option value="back">Back</option>
                </select>
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Target Object (Reference)</label>
                <select
                  value={attachTargetId}
                  onChange={(e) => setAttachTargetId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-white"
                >
                  <option value="">Select target...</option>
                  {objects.map(o => (
                    <option key={o.id} value={o.id}>{o.name} ({o.type})</option>
                  ))}
                </select>
                <label className="text-slate-400 block mt-2 mb-1">Target Point</label>
                <select
                  value={attachTargetPoint}
                  onChange={(e) => setAttachTargetPoint(e.target.value as AttachmentPoint)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-white"
                >
                  <option value="top">Top</option>
                  <option value="bottom">Bottom</option>
                  <option value="center">Center</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                  <option value="front">Front</option>
                  <option value="back">Back</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowAttachModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteAttach}
                disabled={!attachSourceId || !attachTargetId}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-40"
              >
                Attach Connection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Builder Modal */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ListPlus className="w-5 h-5 text-indigo-400" />
                <h3 className="font-semibold text-white">Batch Model Builder</h3>
              </div>
              <button
                onClick={() => setShowBatchModal(false)}
                className="text-slate-400 hover:text-white text-xs px-2 py-1"
              >
                ✕ Close
              </button>
            </div>

            <p className="text-xs text-slate-400">
              Creates complex procedural models in a single call, replacing 10-17 separate calls.
            </p>

            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                <div>
                  <h4 className="font-medium text-white text-sm">Full Reindeer / Deer (13 Shapes)</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Capsule body, 4 legs, neck, head, Rudolph nose, ears, 2 curved antler tubes, tail.</p>
                </div>
                <button
                  onClick={handleBuildReindeerTemplate}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold whitespace-nowrap shadow-lg shadow-indigo-600/20"
                >
                  Generate Reindeer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Import / Export OBJ & glTF Modal */}
      {showImportExportModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <FileCode2 className="w-5 h-5 text-emerald-400" />
                <h3 className="font-semibold text-white">Import / Export 3D Scene (OBJ &amp; glTF 2.0)</h3>
              </div>
              <button
                onClick={() => setShowImportExportModal(false)}
                className="text-slate-400 hover:text-white text-xs px-2 py-1"
              >
                ✕ Close
              </button>
            </div>

            {/* Export Section */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-medium text-white">Export Current Scene ({objects.length} objects)</h4>
                  <p className="text-xs text-slate-400">Download standard Wavefront OBJ or glTF 2.0 JSON for Blender, Three.js, or sharing.</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => handleExportScene('obj')}
                  disabled={objects.length === 0}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium flex items-center justify-center gap-2 transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>Export Wavefront (.obj)</span>
                </button>
                <button
                  onClick={() => handleExportScene('gltf')}
                  disabled={objects.length === 0}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium flex items-center justify-center gap-2 transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>Export glTF 2.0 (.gltf)</span>
                </button>
              </div>
            </div>

            {/* Import Section */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-medium text-white">Import 3D Model (.obj or .gltf)</h4>
                  <p className="text-xs text-slate-400">Upload a file or paste raw OBJ/glTF contents below.</p>
                </div>
                <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-all">
                  <Upload className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Choose File</span>
                  <input
                    type="file"
                    accept=".obj,.gltf,.json"
                    onChange={handleImportFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Format:</span>
                  <select
                    value={importFormat}
                    onChange={(e) => setImportFormat(e.target.value as any)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-white"
                  >
                    <option value="auto">Auto-detect</option>
                    <option value="obj">Wavefront OBJ</option>
                    <option value="gltf">glTF 2.0 JSON</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={importMerge}
                    onChange={(e) => setImportMerge(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-900 text-indigo-500"
                  />
                  <span>Merge with existing objects (uncheck to replace)</span>
                </label>
              </div>

              <textarea
                rows={5}
                value={importContent}
                onChange={(e) => setImportContent(e.target.value)}
                placeholder="Paste Wavefront .obj vertices/faces or glTF 2.0 JSON here..."
                className="w-full bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs font-mono text-indigo-200 focus:outline-none focus:border-indigo-500"
              />

              {importStatus && (
                <div className={`text-xs px-3 py-2 rounded-lg font-mono ${
                  importStatus.toLowerCase().includes('error') || importStatus.toLowerCase().includes('fail')
                    ? 'bg-red-500/10 text-red-400 border border-red-500/20'
                    : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                }`}>
                  {importStatus}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowImportExportModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  onClick={handleImportScene}
                  disabled={isImporting || !importContent.trim()}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  {isImporting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>Import into Scene</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Texture Creator Modal */}
      <TextureCreatorModal
        isOpen={showTextureModal}
        onClose={() => setShowTextureModal(false)}
        selectedObject={selectedObject}
        totalObjects={objects.length}
        onApplyToSelected={(payload) => handleUpdateSelected(payload)}
        onApplyToAll={handleApplyTextureToAll}
      />

      {/* Footer */}
      <footer className="border-t border-slate-900 py-3 px-6 text-center text-xs text-slate-500">
        3D Scene Studio • 24 MCP Tools • Texture Creator &amp; Import • OBJ &amp; glTF Support • Subdirectory: /mcp-server
      </footer>
    </div>
  );
}
