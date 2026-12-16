<?php
/**
 * Standalone PHP MCP Server for Apache/cPanel shared hosting deployments
 * Handles MCP protocol (SSE and JSON-RPC) when running in /public_html/mcp-server/
 */

// Global CORS headers
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS, PUT, DELETE");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, Accept");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'];

// Helper to determine greeting text
function getGreetingText($args) {
    $name = '';
    if (isset($args['name']) && is_string($args['name'])) {
        $name = trim($args['name']);
    }
    return $name !== '' ? "hello, " . htmlspecialchars($name) . "!" : "hello";
}

// 1. Direct /hello REST API endpoint
if (preg_match('#/hello$#', $uri)) {
    header("Content-Type: application/json");
    $rawInput = json_decode(file_get_contents('php://input'), true);
    $name = isset($_GET['name']) ? $_GET['name'] : (isset($rawInput['name']) ? $rawInput['name'] : '');
    $greeting = getGreetingText(['name' => $name]);
    echo json_encode(["message" => $greeting, "response" => $greeting]);
    exit;
}

// 2. Status & Dashboard Test Endpoints
if (preg_match('#/api/status$#', $uri)) {
    header("Content-Type: application/json");
    echo json_encode([
        "status" => "online",
        "server" => "php-mcp-server",
        "tool" => "hello",
        "version" => "1.0.0"
    ]);
    exit;
}

if (preg_match('#/api/test-hello$#', $uri)) {
    header("Content-Type: application/json");
    $input = json_decode(file_get_contents('php://input'), true) ?: [];
    $text = getGreetingText($input);
    echo json_encode(["result" => $text]);
    exit;
}

// 3. SSE Transport (/sse)
if (preg_match('#/sse$#', $uri)) {
    header("Content-Type: text/event-stream");
    header("Cache-Control: no-cache");
    header("Connection: keep-alive");
    header("X-Accel-Buffering: no");

    // Compute messages endpoint dynamically based on subdirectory
    $isSubdir = strpos($uri, 'mcp-server') !== false;
    $prefix = $isSubdir ? '/mcp-server' : '';
    $messagesUrl = $prefix . '/messages?sessionId=php-session-' . uniqid();

    echo "event: endpoint\n";
    echo "data: " . $messagesUrl . "\n\n";
    echo ": ping\n\n";
    if (ob_get_level() > 0) ob_flush();
    flush();
    exit;
}

// 4. JSON-RPC Handler for /mcp, /messages, and POST /
if ($method === 'POST') {
    header("Content-Type: application/json");
    $raw = file_get_contents('php://input');
    $body = json_decode($raw, true);

    $processRpc = function($req) {
        $id = isset($req['id']) ? $req['id'] : 1;
        $m = isset($req['method']) ? $req['method'] : '';
        $params = isset($req['params']) ? $req['params'] : [];

        if ($m === 'initialize') {
            return [
                "jsonrpc" => "2.0",
                "id" => $id,
                "result" => [
                    "protocolVersion" => "2024-11-05",
                    "capabilities" => ["tools" => (object)[]],
                    "serverInfo" => [
                        "name" => "mcp-hello-server",
                        "version" => "1.0.0"
                    ]
                ]
            ];
        }

        if ($m === 'notifications/initialized' || $m === 'initialized') {
            return null;
        }

        if ($m === 'ping') {
            return ["jsonrpc" => "2.0", "id" => $id, "result" => (object)[]];
        }

        if ($m === 'tools/list') {
            return [
                "jsonrpc" => "2.0",
                "id" => $id,
                "result" => [
                    "tools" => [
                        [
                            "name" => "hello",
                            "description" => "Returns a friendly hello response.",
                            "inputSchema" => [
                                "type" => "object",
                                "properties" => [
                                    "name" => [
                                        "type" => "string",
                                        "description" => "Optional name to say hello to"
                                    ]
                                ]
                            ]
                        ]
                    ]
                ]
            ];
        }

        if ($m === 'tools/call') {
            $toolName = isset($params['name']) ? $params['name'] : '';
            $args = isset($params['arguments']) ? $params['arguments'] : [];
            if ($toolName === 'hello' || $toolName === 'say_hello') {
                $text = getGreetingText($args);
                return [
                    "jsonrpc" => "2.0",
                    "id" => $id,
                    "result" => [
                        "content" => [
                            [
                                "type" => "text",
                                "text" => $text
                            ]
                        ]
                    ]
                ];
            }
            return [
                "jsonrpc" => "2.0",
                "id" => $id,
                "error" => ["code" => -32601, "message" => "Tool not found: " . $toolName]
            ];
        }

        return [
            "jsonrpc" => "2.0",
            "id" => $id,
            "error" => ["code" => -32601, "message" => "Method not found: " . $m]
        ];
    };

    if (is_array($body) && array_keys($body) === range(0, count($body) - 1)) {
        $responses = [];
        foreach ($body as $singleReq) {
            $resp = $processRpc($singleReq);
            if ($resp) $responses[] = $resp;
        }
        echo json_encode($responses);
    } else if (is_array($body)) {
        $resp = $processRpc($body);
        if ($resp) echo json_encode($resp);
    } else {
        http_response_code(400);
        echo json_encode(["error" => "Invalid JSON payload"]);
    }
    exit;
}

// 5. Default fallback to index.html if available
if (file_exists(__DIR__ . '/index.html')) {
    readfile(__DIR__ . '/index.html');
    exit;
}

http_response_code(404);
echo "MCP Server Endpoint - Not Found";
