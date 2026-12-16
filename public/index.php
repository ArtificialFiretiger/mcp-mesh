<?php
/**
 * Standalone PHP MCP Server for Apache / LiteSpeed / cPanel / Hostinger
 * Implements Model Context Protocol (MCP) 2024-11-05
 * Supports SSE streaming for Claude Desktop & direct JSON-RPC for Gemini
 */

// Global CORS headers for cross-origin LLM connectors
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

// Determine public base URL (https://artificialfiretiger.com/mcp-server)
$isHttps = (
    (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ||
    (isset($_SERVER['SERVER_PORT']) && $_SERVER['SERVER_PORT'] == 443) ||
    (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https') ||
    (isset($_SERVER['HTTP_CF_VISITOR']) && strpos($_SERVER['HTTP_CF_VISITOR'], 'https') !== false)
);
$proto = $isHttps ? 'https' : 'http';
$host = $_SERVER['HTTP_X_FORWARDED_HOST'] ?? ($_SERVER['HTTP_HOST'] ?? 'artificialfiretiger.com');
$baseUrl = $proto . '://' . $host . '/mcp-server';

function getGreetingText($args) {
    $name = '';
    if (isset($args['name']) && is_string($args['name'])) {
        $name = trim($args['name']);
    }
    return $name !== '' ? "hello, " . htmlspecialchars($name) . "!" : "hello";
}

// Helper to execute JSON-RPC MCP methods
function handleRpcRequest($req) {
    $id = $req['id'] ?? 1;
    $m = $req['method'] ?? '';
    $params = $req['params'] ?? [];

    if ($m === 'initialize') {
        return [
            "jsonrpc" => "2.0",
            "id" => $id,
            "result" => [
                "protocolVersion" => "2024-11-05",
                "capabilities" => [
                    "tools" => (object)[]
                ],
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
        return [
            "jsonrpc" => "2.0",
            "id" => $id,
            "result" => (object)[]
        ];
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
        $toolName = $params['name'] ?? '';
        $args = $params['arguments'] ?? [];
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
}

// 1. Direct REST /hello endpoint
if (preg_match('#/hello/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $rawInput = json_decode(file_get_contents('php://input'), true);
    $name = $_GET['name'] ?? ($rawInput['name'] ?? '');
    $greeting = getGreetingText(['name' => $name]);
    echo json_encode(["message" => $greeting, "response" => $greeting]);
    exit;
}

// 2. Status & Dashboard Test Endpoints
if (preg_match('#/api/status/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    echo json_encode([
        "status" => "online",
        "server" => "php-mcp-server",
        "tool" => "hello",
        "version" => "1.0.0",
        "baseUrl" => $baseUrl
    ]);
    exit;
}

if (preg_match('#/api/test-hello/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $input = json_decode(file_get_contents('php://input'), true) ?: [];
    $text = getGreetingText($input);
    echo json_encode(["result" => $text]);
    exit;
}

// Session message queue directory in system temp
$queueDir = sys_get_temp_dir() . '/mcp_queues';
if (!is_dir($queueDir)) {
    @mkdir($queueDir, 0777, true);
}

// 3. Handle ANY POST request (JSON-RPC for Gemini or Claude /messages)
if ($method === 'POST') {
    header("Content-Type: application/json; charset=utf-8");
    $raw = file_get_contents('php://input');
    $body = json_decode($raw, true);

    $sessionId = $_GET['sessionId'] ?? ($_GET['session_id'] ?? '');

    $responsePayload = null;

    if (is_array($body) && array_keys($body) === range(0, count($body) - 1)) {
        // Batch requests
        $responses = [];
        foreach ($body as $singleReq) {
            $resp = handleRpcRequest($singleReq);
            if ($resp) $responses[] = $resp;
        }
        $responsePayload = $responses;
    } else if (is_array($body)) {
        // Single request
        $responsePayload = handleRpcRequest($body);
    } else {
        http_response_code(400);
        echo json_encode(["error" => "Invalid JSON payload"]);
        exit;
    }

    // If a session exists, also push to the SSE queue file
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

// 4. SSE Transport (GET /sse or GET /api/mcp/sse)
if (preg_match('#/sse/?$#', $uri)) {
    // Disable all output buffering for real-time SSE streaming
    if (function_exists('apache_setenv')) {
        @apache_setenv('no-gzip', '1');
    }
    @ini_set('zlib.output_compression', '0');
    @ini_set('implicit_flush', '1');
    while (ob_get_level()) {
        @ob_end_clean();
    }

    // Generate unique session ID and queue
    $sessionId = bin2hex(random_bytes(16));
    $queueFile = $queueDir . '/sess_' . $sessionId . '.json';
    @file_put_contents($queueFile, json_encode([]));

    // Full absolute URL for the messages endpoint as required by MCP spec
    $messagesUrl = $baseUrl . '/messages?sessionId=' . $sessionId;

    header("Content-Type: text/event-stream; charset=utf-8");
    header("Cache-Control: no-cache, no-transform");
    header("Connection: keep-alive");
    header("X-Accel-Buffering: no");

    // Pad buffer to bypass proxy/LiteSpeed minimum buffers
    echo ":" . str_repeat(" ", 1024) . "\n\n";

    // Send the required MCP 'endpoint' event with the FULL absolute URL
    echo "event: endpoint\n";
    echo "data: " . $messagesUrl . "\n\n";
    @ob_flush();
    @flush();

    // Stream loop: keep connection open for up to 50 seconds, sending heartbeats & queued messages
    $startTime = time();
    $lastPing = time();

    while (time() - $startTime < 50) {
        if (connection_aborted()) {
            break;
        }

        // Check for queued responses from POST /messages
        if (file_exists($queueFile)) {
            $queueData = json_decode(file_get_contents($queueFile), true);
            if (!empty($queueData) && is_array($queueData)) {
                // Clear queue
                @file_put_contents($queueFile, json_encode([]));

                foreach ($queueData as $msg) {
                    echo "event: message\n";
                    echo "data: " . json_encode($msg) . "\n\n";
                }
                @ob_flush();
                @flush();
            }
        }

        // Heartbeat ping every 10 seconds
        if (time() - $lastPing >= 10) {
            echo ": ping\n\n";
            @ob_flush();
            @flush();
            $lastPing = time();
        }

        usleep(250000); // 250ms interval
    }

    // Clean up queue file
    @unlink($queueFile);
    exit;
}

// 5. Fallback: serve frontend index.html
if (file_exists(__DIR__ . '/index.html')) {
    readfile(__DIR__ . '/index.html');
    exit;
}

http_response_code(404);
echo "MCP Server - Endpoint not found";
