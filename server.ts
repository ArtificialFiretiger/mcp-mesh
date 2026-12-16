import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

interface LogEntry {
  id: string;
  timestamp: string;
  type: 'connection' | 'disconnection' | 'tool_call' | 'request' | 'error';
  details: any;
}

const requestLogs: LogEntry[] = [];
function addLog(type: LogEntry['type'], details: any) {
  const entry: LogEntry = {
    id: Math.random().toString(36).substring(2, 9),
    timestamp: new Date().toISOString(),
    type,
    details,
  };
  requestLogs.unshift(entry);
  if (requestLogs.length > 50) requestLogs.pop();
}

async function createServer() {
  const app = express();
  app.use(express.json());

  // Global CORS headers for Claude, Gemini, and external MCP clients
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  // Create MCP Server with single tool: hello
  const mcpServer = new Server(
    {
      name: "mcp-hello-server",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  const toolsList = [
    {
      name: "hello",
      description: "Returns a friendly hello response.",
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Optional name to say hello to",
          },
        },
      },
    },
  ];

  // MCP List Tools Handler
  mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
    addLog('request', { method: 'tools/list' });
    return { tools: toolsList };
  });

  // Core execution helper for the 'hello' tool
  const executeHelloTool = (args: any) => {
    const rawName = args?.name ? String(args.name).trim() : '';
    const responseText = rawName ? `hello, ${rawName}!` : `hello`;
    return {
      content: [
        {
          type: "text",
          text: responseText,
        },
      ],
    };
  };

  // MCP Call Tool Handler
  mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    addLog('tool_call', { name, args });

    if (name === "hello" || name === "say_hello") {
      return executeHelloTool(args);
    }

    throw new Error(`Tool not found: ${name}. This MCP server supports tool: hello`);
  });

  // SSE Transport (Claude Desktop and SSE-based Gemini connectors)
  const sseTransports = new Map<string, SSEServerTransport>();

  const handleSseConnection = async (req: express.Request, res: express.Response) => {
    addLog('connection', { ip: req.ip, userAgent: req.headers['user-agent'] });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`;
    const absoluteMessagesUrl = `${protocol}://${host}/messages`;

    const transport = new SSEServerTransport(absoluteMessagesUrl, res);
    sseTransports.set(transport.sessionId, transport);

    // Keep-alive heartbeat every 10 seconds to avoid Cloud Run / proxy timeouts
    const pingInterval = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(pingInterval);
      }
    }, 10000);

    transport.onclose = () => {
      clearInterval(pingInterval);
      sseTransports.delete(transport.sessionId);
      addLog('disconnection', { sessionId: transport.sessionId });
    };

    await mcpServer.connect(transport);
  };

  const handleSseMessages = async (req: express.Request, res: express.Response) => {
    const sessionId = req.query.sessionId as string;
    const transport = sseTransports.get(sessionId);
    if (transport) {
      await transport.handlePostMessage(req, res);
    } else {
      res.status(404).json({ error: "Session not found" });
    }
  };

  // Support standard /sse & /messages as well as /api/mcp/sse & /api/mcp/messages
  app.get("/sse", handleSseConnection);
  app.get("/api/mcp/sse", handleSseConnection);
  app.post("/messages", handleSseMessages);
  app.post("/api/mcp/messages", handleSseMessages);

  // Stateless Direct HTTP JSON-RPC (for Gemini MCP connectors or direct HTTP clients)
  const handleJsonRpc = async (req: express.Request, res: express.Response) => {
    const body = req.body;
    addLog('request', { transport: 'json_rpc', body });

    const processSingleRpc = (rpcReq: any) => {
      const { jsonrpc, id, method, params } = rpcReq || {};

      if (method === "initialize") {
        return {
          jsonrpc: "2.0",
          id: id ?? 1,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "mcp-hello-server", version: "1.0.0" },
          },
        };
      }

      if (method === "notifications/initialized" || method === "initialized") {
        return null;
      }

      if (method === "ping") {
        return { jsonrpc: "2.0", id: id ?? 1, result: {} };
      }

      if (method === "tools/list") {
        return {
          jsonrpc: "2.0",
          id: id ?? 1,
          result: { tools: toolsList },
        };
      }

      if (method === "tools/call") {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        if (toolName === "hello" || toolName === "say_hello") {
          return {
            jsonrpc: "2.0",
            id: id ?? 1,
            result: executeHelloTool(toolArgs),
          };
        }
        return {
          jsonrpc: "2.0",
          id: id ?? 1,
          error: { code: -32601, message: `Tool not found: ${toolName}` },
        };
      }

      return {
        jsonrpc: "2.0",
        id: id ?? 1,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    };

    if (Array.isArray(body)) {
      const responses = body.map(processSingleRpc).filter(Boolean);
      return res.json(responses);
    } else {
      const resp = processSingleRpc(body);
      if (!resp) return res.status(200).send();
      return res.json(resp);
    }
  };

  app.post("/mcp", handleJsonRpc);
  app.post("/api/mcp", handleJsonRpc);

  // Direct REST API call "hello" responding "hello"
  app.get("/hello", (req, res) => {
    const name = req.query.name ? String(req.query.name).trim() : '';
    const text = name ? `hello, ${name}!` : `hello`;
    res.json({ message: text, response: text });
  });

  app.post("/hello", (req, res) => {
    const name = req.body?.name ? String(req.body.name).trim() : '';
    const text = name ? `hello, ${name}!` : `hello`;
    res.json({ message: text, response: text });
  });

  // REST API status & test endpoints for web UI
  app.get("/api/status", (req, res) => {
    res.json({
      status: "online",
      serverName: "mcp-hello-server",
      version: "1.0.0",
      tool: "hello",
      activeSseConnections: sseTransports.size,
    });
  });

  app.get("/api/logs", (req, res) => {
    res.json(requestLogs);
  });

  app.post("/api/test-hello", (req, res) => {
    const result = executeHelloTool(req.body);
    addLog('tool_call', { source: 'dashboard_test', args: req.body });
    res.json({
      result: result.content[0].text,
      raw: result,
    });
  });

  // Frontend integration: Vite middleware in dev or static files in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`> Basic MCP Server running on port ${PORT}`);
    console.log(`> SSE Endpoint: /sse or /api/mcp/sse`);
    console.log(`> JSON-RPC Endpoint: /mcp or /api/mcp`);
    console.log(`> Tool: hello`);
  });
}

createServer();
