<?php
/**
 * Standalone PHP MCP Server for Apache / LiteSpeed / cPanel / Hostinger
 * Implements Model Context Protocol (MCP) 2024-11-05
 * Supports 3D polygon mesh tools: add_object, modify_object, delete_object, list_objects, clear_scene, hello
 */

// Global CORS headers
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS, PUT, DELETE");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, Accept");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$rawUri = $_SERVER['REQUEST_URI'] ?? '/';
$uri = parse_url($rawUri, PHP_URL_PATH) ?? '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Determine public base URL
$isHttps = (
    (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ||
    (isset($_SERVER['SERVER_PORT']) && $_SERVER['SERVER_PORT'] == 443) ||
    (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https') ||
    (isset($_SERVER['HTTP_CF_VISITOR']) && strpos($_SERVER['HTTP_CF_VISITOR'], 'https') !== false)
);
$proto = $isHttps ? 'https' : 'http';
$host = $_SERVER['HTTP_X_FORWARDED_HOST'] ?? ($_SERVER['HTTP_HOST'] ?? 'artificialfiretiger.com');
$baseUrl = $proto . '://' . $host . '/mcp-server';

// Scene state storage
$sceneFile = sys_get_temp_dir() . '/mcp_scene_state.json';

function getSceneObjects($sceneFile) {
    if (file_exists($sceneFile)) {
        $data = json_decode(file_get_contents($sceneFile), true);
        if (is_array($data)) return $data;
    }
    // Default starter primitives
    return [
        [
            'id' => 'obj-cube-1',
            'name' => 'Neon Cube',
            'type' => 'box',
            'position' => [-2, 0.75, 0],
            'rotation' => [0, 25, 0],
            'scale' => [1.5, 1.5, 1.5],
            'color' => '#6366f1',
            'wireframe' => false,
            'roughness' => 0.3,
            'metalness' => 0.2
        ],
        [
            'id' => 'obj-sphere-1',
            'name' => 'Gold Sphere',
            'type' => 'sphere',
            'position' => [0.5, 1, 0],
            'rotation' => [0, 0, 0],
            'scale' => [1.8, 1.8, 1.8],
            'color' => '#f59e0b',
            'wireframe' => false,
            'roughness' => 0.2,
            'metalness' => 0.8
        ],
        [
            'id' => 'obj-pyramid-1',
            'name' => 'Emerald Pyramid',
            'type' => 'pyramid',
            'position' => [2.5, 0.9, 0],
            'rotation' => [0, 45, 0],
            'scale' => [1.4, 1.8, 1.4],
            'color' => '#10b981',
            'wireframe' => false,
            'roughness' => 0.4,
            'metalness' => 0.1
        ]
    ];
}

function saveSceneObjects($sceneFile, $objects) {
    @file_put_contents($sceneFile, json_encode($objects));
}

function getObjectStats($type) {
    switch ($type) {
        case 'box': return ['vertices' => 24, 'faces' => 12];
        case 'sphere': return ['vertices' => 482, 'faces' => 960];
        case 'cylinder': return ['vertices' => 66, 'faces' => 64];
        case 'cone': return ['vertices' => 34, 'faces' => 64];
        case 'torus': return ['vertices' => 288, 'faces' => 576];
        case 'plane': return ['vertices' => 4, 'faces' => 2];
        case 'pyramid': return ['vertices' => 5, 'faces' => 4];
        default: return ['vertices' => 8, 'faces' => 6];
    }
}

// Tools definitions
$toolsList = [
    [
        "name" => "hello",
        "description" => "Returns a friendly hello response.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "name" => ["type" => "string", "description" => "Optional name to say hello to"]
            ]
        ]
    ],
    [
        "name" => "add_object",
        "description" => "Add a 3D primitive polygon object (box, sphere, cylinder, cone, torus, plane, pyramid) to the 3D scene.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "type" => ["type" => "string", "enum" => ["box", "sphere", "cylinder", "cone", "torus", "plane", "pyramid"]],
                "name" => ["type" => "string"],
                "color" => ["type" => "string"],
                "position" => ["type" => "array", "items" => ["type" => "number"]],
                "scale" => ["type" => "array", "items" => ["type" => "number"]],
                "rotation" => ["type" => "array", "items" => ["type" => "number"]],
                "wireframe" => ["type" => "boolean"]
            ],
            "required" => ["type"]
        ]
    ],
    [
        "name" => "modify_object",
        "description" => "Modify an existing 3D object's position, rotation, scale, color, or wireframe by id or name.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "id" => ["type" => "string"],
                "position" => ["type" => "array", "items" => ["type" => "number"]],
                "rotation" => ["type" => "array", "items" => ["type" => "number"]],
                "scale" => ["type" => "array", "items" => ["type" => "number"]],
                "color" => ["type" => "string"],
                "wireframe" => ["type" => "boolean"]
            ],
            "required" => ["id"]
        ]
    ],
    [
        "name" => "delete_object",
        "description" => "Delete a 3D object from the scene by its id or name.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "id" => ["type" => "string"]
            ],
            "required" => ["id"]
        ]
    ],
    [
        "name" => "list_objects",
        "description" => "List all 3D objects currently in the scene with their polygon types, positions, colors, and transforms.",
        "inputSchema" => ["type" => "object", "properties" => (object)[]]
    ],
    [
        "name" => "clear_scene",
        "description" => "Clear and remove all 3D objects from the scene.",
        "inputSchema" => ["type" => "object", "properties" => (object)[]]
    ]
];

function executeToolCall($name, $args, $sceneFile) {
    if ($name === 'hello' || $name === 'say_hello') {
        $nameVal = isset($args['name']) && is_string($args['name']) ? trim($args['name']) : '';
        $text = $nameVal !== '' ? "hello, $nameVal!" : "hello";
        return ["content" => [["type" => "text", "text" => $text]]];
    }

    $objects = getSceneObjects($sceneFile);

    if ($name === 'add_object') {
        $type = strtolower($args['type'] ?? 'box');
        $id = 'obj-' . dechex(time()) . '-' . substr(md5(uniqid()), 0, 4);
        $objName = $args['name'] ?? (ucfirst($type) . ' ' . (count($objects) + 1));
        $color = $args['color'] ?? '#6366f1';
        $pos = isset($args['position']) && is_array($args['position']) && count($args['position']) >= 3
            ? [floatval($args['position'][0]), floatval($args['position'][1]), floatval($args['position'][2])]
            : [rand(-30, 30) / 10, 1.0, rand(-15, 15) / 10];
        $rot = isset($args['rotation']) && is_array($args['rotation']) && count($args['rotation']) >= 3
            ? [floatval($args['rotation'][0]), floatval($args['rotation'][1]), floatval($args['rotation'][2])]
            : [0.0, 0.0, 0.0];
        $scale = isset($args['scale']) && is_array($args['scale']) && count($args['scale']) >= 3
            ? [floatval($args['scale'][0]), floatval($args['scale'][1]), floatval($args['scale'][2])]
            : [1.0, 1.0, 1.0];
        $wireframe = !empty($args['wireframe']);

        $newObj = [
            'id' => $id,
            'name' => $objName,
            'type' => $type,
            'position' => $pos,
            'rotation' => $rot,
            'scale' => $scale,
            'color' => $color,
            'wireframe' => $wireframe,
            'roughness' => 0.3,
            'metalness' => 0.2
        ];
        $objects[] = $newObj;
        saveSceneObjects($sceneFile, $objects);
        $stats = getObjectStats($type);
        return [
            "content" => [[
                "type" => "text",
                "text" => "Added 3D object '$objName' ($type) with ID '$id' at [" . implode(', ', $pos) . "]. Polygons: {$stats['faces']} faces, {$stats['vertices']} vertices."
            ]]
        ];
    }

    if ($name === 'modify_object') {
        $targetId = strtolower(strval($args['id'] ?? ''));
        $found = false;
        foreach ($objects as &$obj) {
            if (strtolower($obj['id']) === $targetId || strtolower($obj['name']) === $targetId) {
                if (isset($args['position']) && is_array($args['position'])) {
                    $obj['position'] = [floatval($args['position'][0]), floatval($args['position'][1]), floatval($args['position'][2])];
                }
                if (isset($args['rotation']) && is_array($args['rotation'])) {
                    $obj['rotation'] = [floatval($args['rotation'][0]), floatval($args['rotation'][1]), floatval($args['rotation'][2])];
                }
                if (isset($args['scale']) && is_array($args['scale'])) {
                    $obj['scale'] = [floatval($args['scale'][0]), floatval($args['scale'][1]), floatval($args['scale'][2])];
                }
                if (isset($args['color'])) $obj['color'] = strval($args['color']);
                if (isset($args['wireframe'])) $obj['wireframe'] = (bool)$args['wireframe'];
                if (isset($args['name'])) $obj['name'] = strval($args['name']);
                $found = $obj;
                break;
            }
        }
        if (!$found) throw new Exception("Object not found with id '$targetId'");
        saveSceneObjects($sceneFile, $objects);
        return [
            "content" => [[
                "type" => "text",
                "text" => "Updated 3D object '{$found['name']}' (ID: {$found['id']}). Position: [" . implode(', ', $found['position']) . "], Color: {$found['color']}."
            ]]
        ];
    }

    if ($name === 'delete_object') {
        $targetId = strtolower(strval($args['id'] ?? ''));
        $newObjects = [];
        $deleted = null;
        foreach ($objects as $obj) {
            if (strtolower($obj['id']) === $targetId || strtolower($obj['name']) === $targetId) {
                $deleted = $obj;
            } else {
                $newObjects[] = $obj;
            }
        }
        if (!$deleted) throw new Exception("Object not found with id '$targetId'");
        saveSceneObjects($sceneFile, $newObjects);
        return [
            "content" => [[
                "type" => "text",
                "text" => "Deleted 3D object '{$deleted['name']}' (ID: {$deleted['id']}) from scene. Remaining objects: " . count($newObjects) . "."
            ]]
        ];
    }

    if ($name === 'list_objects') {
        if (count($objects) === 0) {
            return ["content" => [["type" => "text", "text" => "Scene is empty. Use 'add_object' to add primitive polygon meshes."]]];
        }
        $lines = [];
        foreach ($objects as $o) {
            $stats = getObjectStats($o['type']);
            $lines[] = "- [{$o['id']}] '{$o['name']}' ({$o['type']}) | pos:[" . implode(',', $o['position']) . "] | color:{$o['color']} | {$stats['faces']} faces";
        }
        return ["content" => [["type" => "text", "text" => "3D Scene Objects (" . count($objects) . "):\n" . implode("\n", $lines)]]];
    }

    if ($name === 'clear_scene') {
        $c = count($objects);
        saveSceneObjects($sceneFile, []);
        return ["content" => [["type" => "text", "text" => "Cleared scene. Removed $c objects."]]];
    }

    throw new Exception("Tool not found: $name");
}

function handleRpcRequest($req, $toolsList, $sceneFile) {
    $id = $req['id'] ?? 1;
    $m = $req['method'] ?? '';
    $params = $req['params'] ?? [];

    if ($m === 'initialize') {
        return [
            "jsonrpc" => "2.0",
            "id" => $id,
            "result" => [
                "protocolVersion" => "2024-11-05",
                "capabilities" => ["tools" => (object)[]],
                "serverInfo" => [
                    "name" => "mcp-3d-editor-server",
                    "version" => "1.1.0"
                ]
            ]
        ];
    }

    if ($m === 'notifications/initialized' || $m === 'initialized') return null;
    if ($m === 'ping') return ["jsonrpc" => "2.0", "id" => $id, "result" => (object)[]];

    if ($m === 'tools/list') {
        return [
            "jsonrpc" => "2.0",
            "id" => $id,
            "result" => ["tools" => $toolsList]
        ];
    }

    if ($m === 'tools/call') {
        $toolName = $params['name'] ?? '';
        $args = $params['arguments'] ?? [];
        try {
            $result = executeToolCall($toolName, $args, $sceneFile);
            return [
                "jsonrpc" => "2.0",
                "id" => $id,
                "result" => $result
            ];
        } catch (Exception $e) {
            return [
                "jsonrpc" => "2.0",
                "id" => $id,
                "error" => ["code" => -32603, "message" => $e->getMessage()]
            ];
        }
    }

    return [
        "jsonrpc" => "2.0",
        "id" => $id,
        "error" => ["code" => -32601, "message" => "Method not found: $m"]
    ];
}

// REST Endpoints for 3D Scene and Hello
if (preg_match('#/hello/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $rawInput = json_decode(file_get_contents('php://input'), true);
    $name = $_GET['name'] ?? ($rawInput['name'] ?? '');
    $text = $name !== '' ? "hello, " . htmlspecialchars($name) . "!" : "hello";
    echo json_encode(["message" => $text, "response" => $text]);
    exit;
}

if (preg_match('#/api/scene/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    echo json_encode(["objects" => getSceneObjects($sceneFile)]);
    exit;
}

if (preg_match('#/api/status/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $objs = getSceneObjects($sceneFile);
    echo json_encode([
        "status" => "online",
        "server" => "php-mcp-server",
        "version" => "1.1.0",
        "toolsCount" => count($toolsList),
        "objectsCount" => count($objs),
        "baseUrl" => $baseUrl
    ]);
    exit;
}

$queueDir = sys_get_temp_dir() . '/mcp_queues';
if (!is_dir($queueDir)) {
    @mkdir($queueDir, 0777, true);
}

// Handle POST (JSON-RPC for Gemini or Claude /messages)
if ($method === 'POST') {
    header("Content-Type: application/json; charset=utf-8");
    $raw = file_get_contents('php://input');
    $body = json_decode($raw, true);
    $sessionId = $_GET['sessionId'] ?? ($_GET['session_id'] ?? '');

    $responsePayload = null;

    if (is_array($body) && array_keys($body) === range(0, count($body) - 1)) {
        $responses = [];
        foreach ($body as $singleReq) {
            $resp = handleRpcRequest($singleReq, $toolsList, $sceneFile);
            if ($resp) $responses[] = $resp;
        }
        $responsePayload = $responses;
    } else if (is_array($body)) {
        $responsePayload = handleRpcRequest($body, $toolsList, $sceneFile);
    } else {
        http_response_code(400);
        echo json_encode(["error" => "Invalid JSON payload"]);
        exit;
    }

    if (!empty($sessionId) && $responsePayload !== null) {
        $cleanSessionId = preg_replace('/[^a-zA-Z0-9_\-]/', '', $sessionId);
        $queueFile = $queueDir . '/sess_' . $cleanSessionId . '.json';
        $existing = file_exists($queueFile) ? json_decode(file_get_contents($queueFile), true) : [];
        if (!is_array($existing)) $existing = [];
        $existing[] = $responsePayload;
        @file_put_contents($queueFile, json_encode($existing));
    }

    if ($responsePayload === null) {
        http_response_code(200);
        exit;
    }

    echo json_encode($responsePayload);
    exit;
}

// SSE Transport (GET /sse)
if (preg_match('#/sse/?$#', $uri)) {
    if (function_exists('apache_setenv')) {
        @apache_setenv('no-gzip', '1');
    }
    @ini_set('zlib.output_compression', '0');
    @ini_set('implicit_flush', '1');
    while (ob_get_level()) {
        @ob_end_clean();
    }

    $sessionId = bin2hex(random_bytes(16));
    $queueFile = $queueDir . '/sess_' . $sessionId . '.json';
    @file_put_contents($queueFile, json_encode([]));

    $messagesUrl = $baseUrl . '/messages?sessionId=' . $sessionId;

    header("Content-Type: text/event-stream; charset=utf-8");
    header("Cache-Control: no-cache, no-transform");
    header("Connection: keep-alive");
    header("X-Accel-Buffering: no");

    echo ":" . str_repeat(" ", 1024) . "\n\n";
    echo "event: endpoint\n";
    echo "data: " . $messagesUrl . "\n\n";
    @ob_flush();
    @flush();

    $startTime = time();
    $lastPing = time();

    while (time() - $startTime < 50) {
        if (connection_aborted()) break;

        if (file_exists($queueFile)) {
            $queueData = json_decode(file_get_contents($queueFile), true);
            if (!empty($queueData) && is_array($queueData)) {
                @file_put_contents($queueFile, json_encode([]));
                foreach ($queueData as $msg) {
                    echo "event: message\n";
                    echo "data: " . json_encode($msg) . "\n\n";
                }
                @ob_flush();
                @flush();
            }
        }

        if (time() - $lastPing >= 10) {
            echo ": ping\n\n";
            @ob_flush();
            @flush();
            $lastPing = time();
        }

        usleep(250000);
    }

    @unlink($queueFile);
    exit;
}

// Fallback: serve frontend index.html
if (file_exists(__DIR__ . '/index.html')) {
    readfile(__DIR__ . '/index.html');
    exit;
}

http_response_code(404);
echo "MCP Server - Endpoint not found";
