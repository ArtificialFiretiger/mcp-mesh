/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Server,
  Play,
  Copy,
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
  FolderTree
} from 'lucide-react';

interface LogEntry {
  id: string;
  timestamp: string;
  type: 'connection' | 'disconnection' | 'tool_call' | 'request' | 'error';
  details: any;
}

export default function App() {
  const [nameParam, setNameParam] = useState('');
  const [calling, setCalling] = useState(false);
  const [responseOutput, setResponseOutput] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [serverStatus, setServerStatus] = useState<any>({ status: 'online' });

  // Domain & Subdirectory configuration
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.domain.com';
  const detectedSubpath = typeof window !== 'undefined' && window.location.pathname.startsWith('/mcp-server')
    ? '/mcp-server'
    : '/mcp-server';

  // Base URL state: defaults to user's domain/mcp-server or current host/mcp-server
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const activeBaseUrl = (customBaseUrl.trim() || `${origin}${detectedSubpath}`).replace(/\/+$/, '');

  const sseUrl = `${activeBaseUrl}/sse`;
  const mcpUrl = `${activeBaseUrl}/mcp`;
  const messagesUrl = `${activeBaseUrl}/messages`;
  const helloRestUrl = `${activeBaseUrl}/hello`;

  // Fetch status and logs using relative path based on actual window location
  const currentPathPrefix = typeof window !== 'undefined' && window.location.pathname.startsWith('/mcp-server')
    ? '/mcp-server'
    : '';

  const fetchStatusAndLogs = async () => {
    try {
      const [resStatus, resLogs] = await Promise.all([
        fetch(`${currentPathPrefix}/api/status`).catch(() => null),
        fetch(`${currentPathPrefix}/api/logs`).catch(() => null),
      ]);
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
    fetchStatusAndLogs();
    const timer = setInterval(fetchStatusAndLogs, 2500);
    return () => clearInterval(timer);
  }, []);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleCallHello = async () => {
    setCalling(true);
    try {
      const res = await fetch(`${currentPathPrefix}/api/test-hello`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nameParam.trim() ? { name: nameParam.trim() } : {}),
      });
      const data = await res.json();
      setResponseOutput(data.result || 'hello');
    } catch (err: any) {
      setResponseOutput(`Error: ${err.message}`);
    } finally {
      setCalling(false);
      fetchStatusAndLogs();
    }
  };

  const claudeDesktopConfig = JSON.stringify(
    {
      mcpServers: {
        "hello-server": {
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
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur sticky top-0 z-50 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">Basic MCP Server</h1>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Online
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                  <FolderTree className="w-3 h-3" />
                  /mcp-server
                </span>
              </div>
              <p className="text-xs text-slate-400">Subdirectory-aware • 1 Tool: <code className="text-indigo-300 font-mono">hello</code> • Gemini & Claude Ready</p>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-3 text-xs bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-xl text-slate-400">
            <Activity className="w-3.5 h-3.5 text-indigo-400" />
            <span>SSE Connections: <strong className="text-white">{serverStatus?.activeSseConnections ?? 0}</strong></span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8 space-y-6">
        {/* Deployment Subdirectory Banner / URL Configurator */}
        <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-white">Deployment Subdirectory Target</h2>
            </div>
            <span className="text-xs text-slate-400 font-mono">
              Base: <code className="text-emerald-400 font-semibold">{activeBaseUrl}</code>
            </span>
          </div>

          <p className="text-xs text-slate-400 mb-3">
            Both the backend and frontend are configured for the <code className="text-indigo-300 font-mono">/mcp-server</code> subdirectory. Enter your production domain below to generate exact connector URLs:
          </p>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder="e.g. https://www.domain.com/mcp-server"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <button
              onClick={() => setCustomBaseUrl('https://www.domain.com/mcp-server')}
              className="text-xs bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 px-3 py-2 rounded-xl transition-all whitespace-nowrap"
            >
              Set domain.com/mcp-server
            </button>
            <button
              onClick={() => setCustomBaseUrl(`${origin}/mcp-server`)}
              className="text-xs bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 px-3 py-2 rounded-xl transition-all whitespace-nowrap"
            >
              Use Current Host
            </button>
          </div>
        </section>

        {/* Interactive Tool Caller Card */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-400" />
                <h2 className="text-lg font-semibold text-white">Tool: <code className="text-indigo-400 font-mono">hello</code></h2>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">Executes the single API call <code className="text-slate-300">hello</code> and responds with <code className="text-emerald-400 font-mono">"hello"</code>.</p>
            </div>
            <span className="text-xs font-mono bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-800 text-slate-400 self-start sm:self-auto">
              tools/call hello
            </span>
          </div>

          <div className="bg-slate-950 border border-slate-800/80 rounded-xl p-4 space-y-4">
            <div>
              <label htmlFor="name-input" className="block text-xs font-mono text-slate-400 mb-1.5">
                Parameter (optional): <span className="text-indigo-300">name</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  id="name-input"
                  type="text"
                  value={nameParam}
                  onChange={(e) => setNameParam(e.target.value)}
                  placeholder="Optional name (leave blank for pure 'hello')..."
                  className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                />
                <button
                  onClick={handleCallHello}
                  disabled={calling}
                  className="px-6 py-2.5 rounded-xl font-medium text-sm transition-all bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 disabled:opacity-50"
                >
                  {calling ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                  <span>Call hello</span>
                </button>
              </div>
            </div>

            {/* Response Box */}
            <div className="border-t border-slate-900 pt-3">
              <span className="text-xs font-mono text-slate-500 block mb-1.5">Server Response:</span>
              <div className="bg-slate-900 p-4 rounded-xl border border-slate-800/60 font-mono text-base flex items-center justify-between">
                <span className={responseOutput ? "text-emerald-400 font-semibold" : "text-slate-500 italic"}>
                  {responseOutput || 'Click "Call hello" above to invoke tool'}
                </span>
                {responseOutput && (
                  <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-sans">
                    200 OK
                  </span>
                )}
              </div>
            </div>
          </div>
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
              <p className="text-xs text-slate-400 mb-3">
                Paste into your <code className="text-indigo-300">claude_desktop_config.json</code>:
              </p>
              <pre className="bg-slate-950 p-3.5 rounded-xl text-xs font-mono text-indigo-200 overflow-x-auto border border-slate-800/80">
                {claudeDesktopConfig}
              </pre>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800/60 flex items-center justify-between text-xs font-mono">
              <span className="text-slate-400 truncate">SSE: {sseUrl}</span>
              <button
                onClick={() => handleCopy(sseUrl, 'sse')}
                className="text-indigo-400 hover:text-indigo-300 ml-2 shrink-0"
              >
                {copiedKey === 'sse' ? 'Copied' : 'Copy'}
              </button>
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
              <p className="text-xs text-slate-400 mb-3">
                All endpoints configured for <code className="text-indigo-300">/mcp-server</code>:
              </p>
              <div className="space-y-2">
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800/80 text-xs font-mono flex items-center justify-between">
                  <span className="text-slate-400 truncate">SSE: <span className="text-amber-300">{sseUrl}</span></span>
                  <button onClick={() => handleCopy(sseUrl, 'sse2')} className="text-indigo-400 hover:text-indigo-300 shrink-0 ml-2">Copy</button>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800/80 text-xs font-mono flex items-center justify-between">
                  <span className="text-slate-400 truncate">POST: <span className="text-amber-300">{mcpUrl}</span></span>
                  <button onClick={() => handleCopy(mcpUrl, 'mcp')} className="text-indigo-400 hover:text-indigo-300 shrink-0 ml-2">Copy</button>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800/80 text-xs font-mono flex items-center justify-between">
                  <span className="text-slate-400 truncate">REST: <span className="text-emerald-300">{helloRestUrl}</span></span>
                  <button onClick={() => handleCopy(helloRestUrl, 'rest')} className="text-indigo-400 hover:text-indigo-300 shrink-0 ml-2">Copy</button>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800/60 text-xs text-slate-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Messages callback automatically routed to /mcp-server/messages</span>
            </div>
          </div>
        </section>

        {/* Server Routing & Deployment Guide */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-indigo-400" />
              <h3 className="text-sm font-semibold text-white">Server Routing & Deployment Guide</h3>
            </div>
            <span className="text-xs bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 px-2.5 py-0.5 rounded-full font-sans">
              Apache • Nginx • cPanel
            </span>
          </div>
          <p className="text-xs text-slate-400 mb-4">
            If you upload via FTP to <code className="text-indigo-300">/public_html/mcp-server/</code>, your web server must route endpoint requests to the handler:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
            {/* Apache / cPanel / Shared hosting */}
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/80 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5 font-sans">
                  <span className="font-semibold text-white">Apache / cPanel (.htaccess)</span>
                  <span className="text-[11px] text-emerald-400">Included in dist/</span>
                </div>
                <p className="text-[11px] font-sans text-slate-400 mb-2">
                  Already generated in <code className="text-indigo-300">public/.htaccess</code> and uploaded via FTP with <code className="text-indigo-300">index.php</code>:
                </p>
                <pre className="bg-slate-900 p-2.5 rounded text-[11px] text-slate-300 overflow-x-auto whitespace-pre">
{`RewriteEngine On
RewriteBase /mcp-server/
RewriteRule ^(sse|messages|mcp|hello|api/.*)$ index.php [QSA,L]
RewriteCond %{REQUEST_FILENAME} !-f
RewriteRule ^ index.html [L]`}
                </pre>
              </div>
            </div>

            {/* Nginx Reverse Proxy */}
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/80 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5 font-sans">
                  <span className="font-semibold text-white">Nginx Reverse Proxy</span>
                  <span className="text-[11px] text-slate-400">For Node.js / VPS</span>
                </div>
                <p className="text-[11px] font-sans text-slate-400 mb-2">
                  If running <code className="text-indigo-300">node server.ts</code> on port 3000, add to <code className="text-indigo-300">nginx.conf</code>:
                </p>
                <pre className="bg-slate-900 p-2.5 rounded text-[11px] text-slate-300 overflow-x-auto whitespace-pre">
{`location /mcp-server/ {
    proxy_pass http://127.0.0.1:3000/mcp-server/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection 'upgrade';
    proxy_buffering off; # Crucial for SSE
}`}
                </pre>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-900 py-4 px-6 text-center text-xs text-slate-500">
        MCP Server • Tool: hello • Responds: hello • Subdirectory: /mcp-server
      </footer>
    </div>
  );
}
