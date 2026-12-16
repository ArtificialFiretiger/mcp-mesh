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

export interface Scene3DObject {
  id: string;
  name: string;
  type: 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'pyramid';
  position: [number, number, number];
  rotation: [number, number, number]; // in degrees
  scale: [number, number, number];
  color: string;
  wireframe: boolean;
  roughness: number;
  metalness: number;
}

// In-memory scene store with initial demo primitives
let sceneObjects: Scene3DObject[] = [
  {
    id: 'obj-cube-1',
    name: 'Neon Cube',
    type: 'box',
    position: [-2, 0.75, 0],
    rotation: [0, 25, 0],
    scale: [1.5, 1.5, 1.5],
    color: '#6366f1',
    wireframe: false,
    roughness: 0.3,
    metalness: 0.2,
  },
  {
    id: 'obj-sphere-1',
    name: 'Gold Sphere',
    type: 'sphere',
    position: [0.5, 1, 0],
    rotation: [0, 0, 0],
    scale: [1.8, 1.8, 1.8],
    color: '#f59e0b',
    wireframe: false,
    roughness: 0.2,
    metalness: 0.8,
  },
  {
    id: 'obj-pyramid-1',
    name: 'Emerald Pyramid',
    type: 'pyramid',
    position: [2.5, 0.9, 0],
    rotation: [0, 45, 0],
    scale: [1.4, 1.8, 1.4],
    color: '#10b981',
    wireframe: false,
    roughness: 0.4,
    metalness: 0.1,
  },
];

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

// Helper to calculate approximate geometry polygon stats
function getObjectStats(obj: Scene3DObject) {
  switch (obj.type) {
    case 'box': return { vertices: 24, faces: 12 };
    case 'sphere': return { vertices: 482, faces: 960 };
    case 'cylinder': return { vertices: 66, faces: 64 };
    case 'cone': return { vertices: 34, faces: 64 };
    case 'torus': return { vertices: 288, faces: 576 };
    case 'plane': return { vertices: 4, faces: 2 };
    case 'pyramid': return { vertices: 5, faces: 4 };
    default: return { vertices: 8, faces: 6 };
  }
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

  // Create MCP Server with 3D Editor & Hello tools
  const mcpServer = new Server(
    {
      name: "mcp-3d-editor-server",
      version: "1.1.0",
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
    {
      name: "add_object",
      description: "Add a 3D primitive polygon object (box, sphere, cylinder, cone, torus, plane, pyramid) to the 3D scene.",
      inputSchema: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["box", "sphere", "cylinder", "cone", "torus", "plane", "pyramid"],
            description: "The primitive geometry type",
          },
          name: {
            type: "string",
            description: "Label or title for the object",
          },
          color: {
            type: "string",
            description: "Hex color code, e.g. '#6366f1' or '#ef4444'",
          },
          position: {
            type: "array",
            items: { type: "number" },
            description: "[x, y, z] position coordinates",
          },
          scale: {
            type: "array",
            items: { type: "number" },
            description: "[x, y, z] scale multiplier",
          },
          rotation: {
            type: "array",
            items: { type: "number" },
            description: "[x, y, z] rotation in degrees",
          },
          wireframe: {
            type: "boolean",
            description: "Whether to render wireframe polygon edges",
          },
        },
        required: ["type"],
      },
    },
    {
      name: "modify_object",
      description: "Modify an existing 3D object's position, rotation, scale, color, or wireframe by id or name.",
      inputSchema: {
        type: "object",
        properties: {
          id: {
            type: "string",
            description: "The ID or name of the 3D object to edit",
          },
          position: {
            type: "array",
            items: { type: "number" },
            description: "New [x, y, z] position coordinates",
          },
          rotation: {
            type: "array",
            items: { type: "number" },
            description: "New [x, y, z] rotation in degrees",
          },
          scale: {
            type: "array",
            items: { type: "number" },
            description: "New [x, y, z] scale",
          },
          color: {
            type: "string",
            description: "New hex color code",
          },
          wireframe: {
            type: "boolean",
            description: "Toggle wireframe polygon display",
          },
        },
        required: ["id"],
      },
    },
    {
      name: "delete_object",
      description: "Delete a 3D object from the scene by its id or name.",
      inputSchema: {
        type: "object",
        properties: {
          id: {
            type: "string",
            description: "The ID or name of the object to remove",
          },
        },
        required: ["id"],
      },
    },
    {
      name: "list_objects",
      description: "List all 3D objects currently in the scene with their polygon types, positions, colors, and transforms.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "clear_scene",
      description: "Clear and remove all 3D objects from the scene.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
  ];

  mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
    addLog('request', { method: 'tools/list' });
    return { tools: toolsList };
  });

  // Tool execution logic
  const executeToolCall = (name: string, args: any) => {
    if (name === "hello" || name === "say_hello") {
      const rawName = args?.name ? String(args.name).trim() : '';
      const text = rawName ? `hello, ${rawName}!` : `hello`;
      return { content: [{ type: "text", text }] };
    }

    if (name === "add_object") {
      const type = (args?.type || 'box').toLowerCase() as Scene3DObject['type'];
      const id = 'obj-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
      const objName = args?.name || `${type.charAt(0).toUpperCase() + type.slice(1)} ${sceneObjects.length + 1}`;
      const color = args?.color || '#6366f1';
      
      const pos: [number, number, number] = Array.isArray(args?.position) && args.position.length >= 3
        ? [Number(args.position[0]), Number(args.position[1]), Number(args.position[2])]
        : [(Math.random() - 0.5) * 4, 1, (Math.random() - 0.5) * 2];

      const rot: [number, number, number] = Array.isArray(args?.rotation) && args.rotation.length >= 3
        ? [Number(args.rotation[0]), Number(args.rotation[1]), Number(args.rotation[2])]
        : [0, 0, 0];

      let scale: [number, number, number] = [1, 1, 1];
      if (Array.isArray(args?.scale) && args.scale.length >= 3) {
        scale = [Number(args.scale[0]), Number(args.scale[1]), Number(args.scale[2])];
      } else if (typeof args?.scale === 'number') {
        scale = [args.scale, args.scale, args.scale];
      }

      const newObj: Scene3DObject = {
        id,
        name: objName,
        type,
        position: pos,
        rotation: rot,
        scale,
        color,
        wireframe: Boolean(args?.wireframe),
        roughness: 0.3,
        metalness: 0.2,
      };

      sceneObjects.push(newObj);
      const stats = getObjectStats(newObj);
      return {
        content: [{
          type: "text",
          text: `Added 3D object '${newObj.name}' (${newObj.type}) with ID '${newObj.id}' at [${pos.join(', ')}]. Polygons: ${stats.faces} faces, ${stats.vertices} vertices.`,
        }],
      };
    }

    if (name === "modify_object") {
      const targetId = String(args?.id || '').toLowerCase();
      const obj = sceneObjects.find(o => o.id.toLowerCase() === targetId || o.name.toLowerCase() === targetId);
      if (!obj) {
        throw new Error(`Object not found with id or name '${args?.id}'`);
      }

      if (Array.isArray(args?.position) && args.position.length >= 3) {
        obj.position = [Number(args.position[0]), Number(args.position[1]), Number(args.position[2])];
      }
      if (Array.isArray(args?.rotation) && args.rotation.length >= 3) {
        obj.rotation = [Number(args.rotation[0]), Number(args.rotation[1]), Number(args.rotation[2])];
      }
      if (Array.isArray(args?.scale) && args.scale.length >= 3) {
        obj.scale = [Number(args.scale[0]), Number(args.scale[1]), Number(args.scale[2])];
      }
      if (args?.color) obj.color = String(args.color);
      if (typeof args?.wireframe === 'boolean') obj.wireframe = args.wireframe;
      if (args?.name) obj.name = String(args.name);

      return {
        content: [{
          type: "text",
          text: `Updated 3D object '${obj.name}' (ID: ${obj.id}). Position: [${obj.position.join(', ')}], Color: ${obj.color}, Wireframe: ${obj.wireframe}.`,
        }],
      };
    }

    if (name === "delete_object") {
      const targetId = String(args?.id || '').toLowerCase();
      const index = sceneObjects.findIndex(o => o.id.toLowerCase() === targetId || o.name.toLowerCase() === targetId);
      if (index === -1) {
        throw new Error(`Object not found with id or name '${args?.id}'`);
      }
      const removed = sceneObjects.splice(index, 1)[0];
      return {
        content: [{
          type: "text",
          text: `Deleted 3D object '${removed.name}' (ID: ${removed.id}) from scene. Remaining objects: ${sceneObjects.length}.`,
        }],
      };
    }

    if (name === "list_objects") {
      if (sceneObjects.length === 0) {
        return {
          content: [{
            type: "text",
            text: `Scene is currently empty. Use 'add_object' to add primitive polygon meshes.`,
          }],
        };
      }
      const summary = sceneObjects.map(o => {
        const stats = getObjectStats(o);
        return `- [${o.id}] '${o.name}' (${o.type}) | pos:[${o.position.join(',')}] | rot:[${o.rotation.join(',')}] | scale:[${o.scale.join(',')}] | color:${o.color} | ${stats.faces} faces`;
      }).join('\n');
      return {
        content: [{
          type: "text",
          text: `3D Scene Objects (${sceneObjects.length}):\n${summary}`,
        }],
      };
    }

    if (name === "clear_scene") {
      const count = sceneObjects.length;
      sceneObjects = [];
      return {
        content: [{
          type: "text",
          text: `Cleared scene. Removed ${count} objects.`,
        }],
      };
    }

    throw new Error(`Tool not found: ${name}`);
  };

  mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    addLog('tool_call', { name, args });
    return executeToolCall(name, args);
  });

  // SSE Transport
  const sseTransports = new Map<string, SSEServerTransport>();

  const handleSseConnection = async (req: express.Request, res: express.Response) => {
    addLog('connection', { ip: req.ip, originalUrl: req.originalUrl, userAgent: req.headers['user-agent'] });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`;

    const isSubdir = req.originalUrl.includes('/mcp-server') || req.baseUrl.includes('/mcp-server');
    const basePath = isSubdir ? '/mcp-server' : '';
    const absoluteMessagesUrl = `${protocol}://${host}${basePath}/messages`;

    const transport = new SSEServerTransport(absoluteMessagesUrl, res);
    sseTransports.set(transport.sessionId, transport);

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

  // Stateless Direct HTTP JSON-RPC
  const handleJsonRpc = async (req: express.Request, res: express.Response) => {
    const body = req.body;
    addLog('request', { transport: 'json_rpc', path: req.originalUrl, body });

    const processSingleRpc = (rpcReq: any) => {
      const { jsonrpc, id, method, params } = rpcReq || {};

      if (method === "initialize") {
        return {
          jsonrpc: "2.0",
          id: id ?? 1,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "mcp-3d-editor-server", version: "1.1.0" },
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
        try {
          const result = executeToolCall(toolName, toolArgs);
          return {
            jsonrpc: "2.0",
            id: id ?? 1,
            result,
          };
        } catch (err: any) {
          return {
            jsonrpc: "2.0",
            id: id ?? 1,
            error: { code: -32603, message: err.message },
          };
        }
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

  // Direct REST API "hello" endpoint
  const handleHelloRest = (req: express.Request, res: express.Response) => {
    const name = (req.query.name || req.body?.name) ? String(req.query.name || req.body?.name).trim() : '';
    const text = name ? `hello, ${name}!` : `hello`;
    res.json({ message: text, response: text });
  };

  const apiRouter = express.Router();

  // SSE endpoints
  apiRouter.get("/sse", handleSseConnection);
  apiRouter.get("/api/mcp/sse", handleSseConnection);
  apiRouter.post("/messages", handleSseMessages);
  apiRouter.post("/api/mcp/messages", handleSseMessages);

  // JSON-RPC endpoints
  apiRouter.post("/mcp", handleJsonRpc);
  apiRouter.post("/api/mcp", handleJsonRpc);
  apiRouter.post("/", handleJsonRpc);

  // Direct REST endpoints
  apiRouter.get("/hello", handleHelloRest);
  apiRouter.post("/hello", handleHelloRest);
  apiRouter.get("/api/hello", handleHelloRest);
  apiRouter.post("/api/hello", handleHelloRest);

  // 3D Scene API for the web editor
  apiRouter.get("/api/scene", (req, res) => {
    res.json({ objects: sceneObjects });
  });

  apiRouter.post("/api/scene/add", (req, res) => {
    try {
      const resMsg = executeToolCall("add_object", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/modify", (req, res) => {
    try {
      const resMsg = executeToolCall("modify_object", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/delete", (req, res) => {
    try {
      const resMsg = executeToolCall("delete_object", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/clear", (req, res) => {
    try {
      const resMsg = executeToolCall("clear_scene", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.get("/api/status", (req, res) => {
    res.json({
      status: "online",
      serverName: "mcp-3d-editor-server",
      version: "1.1.0",
      toolsCount: toolsList.length,
      objectsCount: sceneObjects.length,
      activeSseConnections: sseTransports.size,
    });
  });

  apiRouter.get("/api/logs", (req, res) => {
    res.json(requestLogs);
  });

  apiRouter.post("/api/test-hello", (req, res) => {
    const result = executeToolCall("hello", req.body);
    addLog('tool_call', { source: 'dashboard_test', args: req.body });
    res.json({
      result: result.content[0].text,
      raw: result,
    });
  });

  // Mount router on BOTH '/mcp-server' and '/'
  app.use('/mcp-server', apiRouter);
  app.use('/', apiRouter);

  // Frontend integration
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use((req, res, next) => {
      if (req.url.startsWith('/mcp-server')) {
        req.url = req.url.replace('/mcp-server', '') || '/';
      }
      vite.middlewares(req, res, next);
    });
  } else {
    app.use('/mcp-server', express.static(path.resolve(__dirname, 'dist')));
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get(['/mcp-server/*', '/*'], (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`> 3D MCP Server & Editor running on port ${PORT}`);
    console.log(`> 3D Tools: add_object, modify_object, delete_object, list_objects, clear_scene, hello`);
  });
}

createServer();
