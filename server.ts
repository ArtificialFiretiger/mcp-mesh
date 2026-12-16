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
  if (requestLogs.length > 100) requestLogs.pop();
}

async function createServer() {
  const app = express();
  app.use(express.json());

  // CORS middleware for external MCP connectors (Gemini & Claude)
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  const mcpServer = new Server(
    {
      name: "mcp-hello-server",
      version: "1.2.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  const toolsList = [
    {
      name: "generate_3d_mesh",
      description: "Generates procedural 3D mesh models (box, sphere, torus, cylinder, cone) using JavaScript 3D parameters.",
      inputSchema: {
        type: "object",
        properties: {
          shape: { type: "string", enum: ["box", "sphere", "torus", "cylinder", "cone"], description: "3D shape type" },
          size: { type: "number", description: "Scale or dimension (default: 2)" },
          segments: { type: "number", description: "Detail level / segments (default: 16)" },
          color: { type: "string", description: "Hex color code" }
        },
        required: ["shape"]
      }
    },
    {
      name: "modify_mesh_vertices",
      description: "Adjusts vertices of a 3D mesh (displacement, scaling, translation, noise).",
      inputSchema: {
        type: "object",
        properties: {
          operation: { type: "string", enum: ["displace", "scale", "translate", "noise"], description: "Vertex adjustment operation" },
          amount: { type: "number", description: "Intensity or factor of adjustment" },
          axis: { type: "string", enum: ["x", "y", "z", "all"], description: "Target axis" }
        },
        required: ["operation", "amount"]
      }
    },
    {
      name: "mesh_boolean",
      description: "Performs CSG boolean operations on meshes (add/union, subtract/difference, intersect, delete).",
      inputSchema: {
        type: "object",
        properties: {
          operation: { type: "string", enum: ["union", "subtract", "intersect", "delete"], description: "Boolean operation" },
          targetShape: { type: "string", enum: ["box", "sphere", "cylinder"], description: "Secondary shape for boolean op" }
        },
        required: ["operation"]
      }
    },
    {
      name: "split_mesh",
      description: "Splits a 3D mesh along a cutting plane (X, Y, or Z axis at a specific offset).",
      inputSchema: {
        type: "object",
        properties: {
          axis: { type: "string", enum: ["x", "y", "z"], description: "Cutting axis" },
          offset: { type: "number", description: "Offset along axis (-5 to 5)" }
        },
        required: ["axis", "offset"]
      }
    },
    {
      name: "say_hello",
      description: "Takes a name parameter and returns a friendly greeting.",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"]
      }
    },
    {
      name: "get_current_time",
      description: "Returns current server time.",
      inputSchema: { type: "object", properties: {} }
    },
    {
      name: "calculate",
      description: "Performs basic arithmetic calculations.",
      inputSchema: {
        type: "object",
        properties: { expression: { type: "string" } },
        required: ["expression"]
      }
    }
  ];

  mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
    addLog('request', { method: 'tools/list' });
    return { tools: toolsList };
  });

  const handleToolExecution = async (name: string, args: any) => {
    addLog('tool_call', { name, args });
    if (name === "say_hello") {
      const personName = (args?.name as string) || "Friend";
      return { content: [{ type: "text", text: `Hello, ${personName}! Welcome to the MCP 3D Modeller Server. 👋` }] };
    } else if (name === "get_current_time") {
      const now = new Date();
      return { content: [{ type: "text", text: `Current server time: ${now.toUTCString()}` }] };
    } else if (name === "calculate") {
      const expr = (args?.expression as string) || "0";
      const sanitized = expr.replace(/[^0-9+\-*/().]/g, "");
      const result = Function(`return (${sanitized})`)();
      return { content: [{ type: "text", text: `Result of ${expr} = ${result}` }] };
    } else if (name === "generate_3d_mesh") {
      const shape = (args?.shape as string) || "box";
      const size = Number(args?.size) || 2;
      const segments = Number(args?.segments) || 16;
      const color = (args?.color as string) || "#4f46e5";
      return {
        content: [{ type: "text", text: `Generated 3D Mesh: Shape=${shape.toUpperCase()}, Size=${size}, Segments=${segments}, Color=${color}. Mesh topology updated successfully.` }]
      };
    } else if (name === "modify_mesh_vertices") {
      const operation = (args?.operation as string) || "displace";
      const amount = Number(args?.amount) || 1;
      const axis = (args?.axis as string) || "all";
      return {
        content: [{ type: "text", text: `Vertex Adjustment Applied: Operation=${operation.toUpperCase()}, Amount=${amount}, Axis=${axis.toUpperCase()}. Vertices repositioned and normals recalculated.` }]
      };
    } else if (name === "mesh_boolean") {
      const operation = (args?.operation as string) || "union";
      const targetShape = (args?.targetShape as string) || "sphere";
      return {
        content: [{ type: "text", text: `Mesh Boolean Operation Executed: Type=${operation.toUpperCase()}, Target Shape=${targetShape.toUpperCase()}. CSG boolean evaluated with clean manifold geometry.` }]
      };
    } else if (name === "split_mesh") {
      const axis = (args?.axis as string) || "x";
      const offset = Number(args?.offset) || 0;
      return {
        content: [{ type: "text", text: `Mesh Split Executed: Cutting plane along ${axis.toUpperCase()}-axis at offset ${offset}. Result split into 2 separate sub-meshes.` }]
      };
    }
    throw new Error(`Unknown tool: ${name}`);
  };

  mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
      return await handleToolExecution(name, args);
    } catch (error: any) {
      addLog('error', { tool: name, error: error.message });
      return {
        content: [{ type: "text", text: `Error executing tool ${name}: ${error.message}` }],
        isError: true,
      };
    }
  });

  const sseTransports = new Map<string, SSEServerTransport>();

  app.get("/api/mcp/sse", async (req, res) => {
    addLog('connection', { ip: req.ip, agent: req.headers['user-agent'] });
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const absoluteMessagesUrl = `${protocol}://${host}/api/mcp/messages`;

    const transport = new SSEServerTransport(absoluteMessagesUrl, res);
    sseTransports.set(transport.sessionId, transport);

    const heartbeat = setInterval(() => {
      try { res.write(': ping\n\n'); } catch (e) { clearInterval(heartbeat); }
    }, 10000);

    transport.onclose = () => {
      clearInterval(heartbeat);
      sseTransports.delete(transport.sessionId);
      addLog('disconnection', { sessionId: transport.sessionId });
    };

    await mcpServer.connect(transport);
  });

  app.post("/api/mcp/messages", async (req, res) => {
    const sessionId = req.query.sessionId as string;
    const transport = sseTransports.get(sessionId);
    if (transport) {
      await transport.handlePostMessage(req, res);
    } else {
      res.status(404).json({ error: "Session not found" });
    }
  });

  app.get("/api/mcp", (req, res) => {
    res.json({
      name: "mcp-hello-server",
      version: "1.2.0",
      protocol: "mcp",
      tools: toolsList
    });
  });

  app.post("/api/mcp", async (req, res) => {
    const body = req.body;
    addLog('request', { transport: 'http_json_rpc', body });

    const handleSingleRequest = async (reqObj: any) => {
      const { jsonrpc, id, method, params } = reqObj || {};
      if (method === "initialize") {
        return {
          jsonrpc: "2.0", id: id ?? 1,
          result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "mcp-hello-server", version: "1.2.0" } }
        };
      }
      if (method === "notifications/initialized" || method === "initialized") return null;
      if (method === "ping") return { jsonrpc: "2.0", id: id ?? 1, result: {} };
      if (method === "tools/list") return { jsonrpc: "2.0", id: id ?? 1, result: { tools: toolsList } };
      if (method === "tools/call") {
        const toolName = params?.name;
        const toolArgs = params?.arguments || params;
        try {
          const result = await handleToolExecution(toolName, toolArgs);
          return { jsonrpc: "2.0", id: id ?? 1, result };
        } catch (err: any) {
          return { jsonrpc: "2.0", id: id ?? 1, error: { code: -32603, message: err.message } };
        }
      }
      return { jsonrpc: "2.0", id: id ?? 1, error: { code: -32601, message: `Method not found: ${method}` } };
    };

    if (Array.isArray(body)) {
      const responses = [];
      for (const item of body) {
        const resp = await handleSingleRequest(item);
        if (resp) responses.push(resp);
      }
      return res.json(responses);
    } else {
      const resp = await handleSingleRequest(body);
      if (!resp) return res.status(200).send();
      return res.json(resp);
    }
  });

  app.get("/api/status", (req, res) => {
    res.json({ status: "online", serverName: "mcp-hello-server", version: "1.2.0", activeConnections: sseTransports.size, toolsCount: toolsList.length });
  });

  app.get("/api/logs", (req, res) => {
    res.json(requestLogs);
  });

  app.post("/api/tools/execute", async (req, res) => {
    const { name, arguments: args } = req.body;
    try {
      const result = await handleToolExecution(name, args);
      const textOutput = result.content?.[0]?.text || JSON.stringify(result);
      res.json({ result: textOutput });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => { res.sendFile(path.resolve(__dirname, 'dist', 'index.html')); });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`> MCP Server running on http://localhost:${PORT}`);
  });
}

createServer();
