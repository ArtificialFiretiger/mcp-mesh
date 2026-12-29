<?php
/**
 * Standalone PHP MCP Server for Apache / LiteSpeed / cPanel / Hostinger
 * Implements Model Context Protocol (MCP) 2024-11-05
 * Supports full 3D polygon mesh tools:
 * render_scene, batch_add_objects, attach_object, list_objects,
 * add_object, modify_object, delete_object, create_group, transform_group,
 * duplicate_group, delete_group, list_groups, save_snapshot, restore_snapshot,
 * undo, list_snapshots, clear_scene, hello
 */

// Prevent PHP warnings/notices from corrupting JSON or SSE responses
@ini_set('display_errors', '0');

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

// State files in system temp directory
$sceneFile = sys_get_temp_dir() . '/mcp_scene_state.json';
$groupsFile = sys_get_temp_dir() . '/mcp_groups_state.json';
$snapshotsFile = sys_get_temp_dir() . '/mcp_snapshots_state.json';
$undoFile = sys_get_temp_dir() . '/mcp_undo_state.json';

function getSceneObjects($sceneFile) {
    if (file_exists($sceneFile)) {
        $data = json_decode(file_get_contents($sceneFile), true);
        if (is_array($data)) return $data;
    }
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
            'id' => 'obj-capsule-1',
            'name' => 'Emerald Capsule',
            'type' => 'capsule',
            'position' => [2.5, 1, 0],
            'rotation' => [0, 45, 0],
            'scale' => [1.4, 1.4, 1.4],
            'color' => '#10b981',
            'wireframe' => false,
            'roughness' => 0.4,
            'metalness' => 0.1
        ]
    ];
}

function saveSceneObjects($sceneFile, $objects) {
    $arr = array_values(is_array($objects) ? $objects : []);
    @file_put_contents($sceneFile, json_encode($arr));
}

function getSceneGroups($groupsFile) {
    if (file_exists($groupsFile)) {
        $data = json_decode(file_get_contents($groupsFile), true);
        if (is_array($data)) return $data;
    }
    return [];
}

function saveSceneGroups($groupsFile, $groups) {
    $arr = array_values(is_array($groups) ? $groups : []);
    @file_put_contents($groupsFile, json_encode($arr));
}

function getSnapshots($snapshotsFile) {
    if (file_exists($snapshotsFile)) {
        $data = json_decode(file_get_contents($snapshotsFile), true);
        if (is_array($data)) return $data;
    }
    return [];
}

function saveSnapshots($snapshotsFile, $snaps) {
    $arr = array_values(is_array($snaps) ? $snaps : []);
    @file_put_contents($snapshotsFile, json_encode($arr));
}

function formatPhpSnapshotsSummary($snaps) {
    $out = [];
    foreach ($snaps as $s) {
        $out[] = [
            'id' => $s['id'] ?? '',
            'name' => $s['name'] ?? 'Snapshot',
            'timestamp' => $s['timestamp'] ?? date('c'),
            'count' => count($s['objects'] ?? [])
        ];
    }
    return $out;
}

function pushUndoState($undoFile, $sceneFile, $groupsFile) {
    $undoStack = [];
    if (file_exists($undoFile)) {
        $undoStack = json_decode(file_get_contents($undoFile), true);
        if (!is_array($undoStack)) $undoStack = [];
    }
    $undoStack[] = [
        'objects' => getSceneObjects($sceneFile),
        'groups' => getSceneGroups($groupsFile)
    ];
    if (count($undoStack) > 30) {
        array_shift($undoStack);
    }
    @file_put_contents($undoFile, json_encode($undoStack));
}

function popUndoState($undoFile, $sceneFile, $groupsFile) {
    if (!file_exists($undoFile)) return false;
    $undoStack = json_decode(file_get_contents($undoFile), true);
    if (!is_array($undoStack) || count($undoStack) === 0) return false;
    $last = array_pop($undoStack);
    @file_put_contents($undoFile, json_encode($undoStack));
    saveSceneObjects($sceneFile, $last['objects'] ?? []);
    saveSceneGroups($groupsFile, $last['groups'] ?? []);
    return true;
}

function computePhpBoundingBox($obj) {
    $pos = $obj['position'] ?? [0, 0, 0];
    $scale = $obj['scale'] ?? [1, 1, 1];
    $px = floatval($pos[0] ?? 0);
    $py = floatval($pos[1] ?? 0);
    $pz = floatval($pos[2] ?? 0);
    $sx = floatval($scale[0] ?? 1);
    $sy = floatval($scale[1] ?? 1);
    $sz = floatval($scale[2] ?? 1);

    $halfX = 0.5 * $sx;
    $halfY = 0.5 * $sy;
    $halfZ = 0.5 * $sz;

    $type = strtolower($obj['type'] ?? 'box');
    switch ($type) {
        case 'box':
            $halfX = 0.5 * $sx; $halfY = 0.5 * $sy; $halfZ = 0.5 * $sz; break;
        case 'sphere':
            $halfX = 0.75 * $sx; $halfY = 0.75 * $sy; $halfZ = 0.75 * $sz; break;
        case 'cylinder':
            $halfX = 0.6 * $sx; $halfY = 0.6 * $sy; $halfZ = 0.6 * $sz; break;
        case 'cone':
            $halfX = 0.7 * $sx; $halfY = 0.7 * $sy; $halfZ = 0.7 * $sz; break;
        case 'capsule':
            $halfX = 0.4 * $sx; $halfY = 0.8 * $sy; $halfZ = 0.4 * $sz; break;
        case 'torus':
            $halfX = 0.82 * $sx; $halfY = 0.22 * $sy; $halfZ = 0.82 * $sz; break;
        case 'pyramid':
            $halfX = 0.6 * $sx; $halfY = 0.7 * $sy; $halfZ = 0.6 * $sz; break;
        case 'plane':
            $halfX = 0.8 * $sx; $halfY = 0.02 * $sy; $halfZ = 0.8 * $sz; break;
        case 'curved_tube':
            $halfX = 0.4 * $sx; $halfY = 0.7 * $sy; $halfZ = 0.4 * $sz; break;
    }

    $round = function($n) { return round($n, 2); };
    return [
        'min' => [$round($px - $halfX), $round($py - $halfY), $round($pz - $halfZ)],
        'max' => [$round($px + $halfX), $round($py + $halfY), $round($pz + $halfZ)],
        'size' => [$round($halfX * 2), $round($halfY * 2), $round($halfZ * 2)],
        'center' => [$round($px), $round($py), $round($pz)],
        'attachmentPoints' => [
            'top' => [$round($px), $round($py + $halfY), $round($pz)],
            'bottom' => [$round($px), $round($py - $halfY), $round($pz)],
            'center' => [$round($px), $round($py), $round($pz)],
            'left' => [$round($px - $halfX), $round($py), $round($pz)],
            'right' => [$round($px + $halfX), $round($py), $round($pz)],
            'front' => [$round($px), $round($py), $round($pz + $halfZ)],
            'back' => [$round($px), $round($py), $round($pz - $halfZ)]
        ]
    ];
}

function getObjectStats($type) {
    switch ($type) {
        case 'box': return ['vertices' => 24, 'faces' => 12];
        case 'sphere': return ['vertices' => 482, 'faces' => 960];
        case 'cylinder': return ['vertices' => 66, 'faces' => 64];
        case 'cone': return ['vertices' => 34, 'faces' => 64];
        case 'capsule': return ['vertices' => 256, 'faces' => 512];
        case 'torus': return ['vertices' => 288, 'faces' => 576];
        case 'plane': return ['vertices' => 4, 'faces' => 2];
        case 'pyramid': return ['vertices' => 5, 'faces' => 4];
        case 'curved_tube': return ['vertices' => 320, 'faces' => 640];
        default: return ['vertices' => 8, 'faces' => 6];
    }
}

/**
 * Generates a PNG rendering of the 3D scene in PHP
 */
function renderPhpScenePng($objects, $angle = 'isometric', $w = 640, $h = 480) {
    if (!function_exists('imagecreatetruecolor')) {
        // Fallback transparent 1x1 PNG base64
        return [
            'base64' => 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
            'dataUrl' => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
        ];
    }

    $im = imagecreatetruecolor($w, $h);
    imagealphablending($im, true);
    imagesavealpha($im, true);

    // Dark sleek gradient background
    for ($y = 0; $y < $h; $y++) {
        $ratio = $y / $h;
        $r = intval(15 + $ratio * 12);
        $g = intval(23 + $ratio * 15);
        $b = intval(42 + $ratio * 18);
        $color = imagecolorallocate($im, $r, $g, $b);
        imageline($im, 0, $y, $w, $y, $color);
    }

    // Camera preset angles
    $camPos = [7.0, 5.0, 8.0];
    $target = [0.0, 1.2, 0.0];
    switch (strtolower($angle)) {
        case 'front': $camPos = [0.0, 2.0, 10.0]; break;
        case 'side': $camPos = [10.0, 2.0, 0.0]; break;
        case 'top': $camPos = [0.01, 12.0, 0.01]; break;
        case 'three-quarters': $camPos = [6.0, 3.5, 7.0]; break;
        case 'back': $camPos = [0.0, 2.0, -10.0]; break;
        default: $camPos = [7.0, 5.0, 8.0]; break;
    }

    // Grid lines on ground plane
    $gridCol = imagecolorallocatealpha($im, 51, 65, 85, 60);
    $axisXCol = imagecolorallocatealpha($im, 239, 68, 68, 40);
    $axisZCol = imagecolorallocatealpha($im, 59, 130, 246, 40);

    // Simple 3D to 2D projection function
    $project = function($worldPt) use ($camPos, $target, $w, $h) {
        // Forward vector
        $fx = $target[0] - $camPos[0];
        $fy = $target[1] - $camPos[1];
        $fz = $target[2] - $camPos[2];
        $flen = sqrt($fx*$fx + $fy*$fy + $fz*$fz) ?: 1.0;
        $fx /= $flen; $fy /= $flen; $fz /= $flen;

        // Gimbal-safe World Up
        $wux = 0.0; $wuy = 1.0; $wuz = 0.0;
        if (abs($fx) < 0.01 && abs($fz) < 0.01) {
            $wux = 0.0; $wuy = 0.0; $wuz = ($fy < 0) ? -1.0 : 1.0;
        }

        // Right vector: Forward x WorldUp
        $rx = $fy*$wuz - $fz*$wuy;
        $ry = $fz*$wux - $fx*$wuz;
        $rz = $fx*$wuy - $fy*$wux;
        $rlen = sqrt($rx*$rx + $ry*$ry + $rz*$rz) ?: 1.0;
        $rx /= $rlen; $ry /= $rlen; $rz /= $rlen;

        // True Up vector: Right x Forward
        $ux = $ry*$fz - $rz*$fy;
        $uy = $rz*$fx - $rx*$fz;
        $uz = $rx*$fy - $ry*$fx;
        $ulen = sqrt($ux*$ux + $uy*$uy + $uz*$uz) ?: 1.0;
        $ux /= $ulen; $uy /= $ulen; $uz /= $ulen;

        // Translation relative to camera
        $dx = $worldPt[0] - $camPos[0];
        $dy = $worldPt[1] - $camPos[1];
        $dz = $worldPt[2] - $camPos[2];

        // View space coordinates
        $vx = $dx * $rx + $dy * $ry + $dz * $rz;
        $vy = $dx * $ux + $dy * $uy + $dz * $uz;
        $vz = $dx * $fx + $dy * $fy + $dz * $fz;

        if ($vz <= 0.1) return null; // Behind camera

        $fov = 50.0 * M_PI / 180.0;
        $focal = ($h / 2) / tan($fov / 2);

        $sx = ($w / 2) + ($vx / $vz) * $focal;
        $sy = ($h / 2) - ($vy / $vz) * $focal;

        return ['x' => intval($sx), 'y' => intval($sy), 'z' => $vz];
    };

    // Draw floor grid
    for ($g = -6; $g <= 6; $g++) {
        $p1 = $project([$g, 0, -6]);
        $p2 = $project([$g, 0, 6]);
        if ($p1 && $p2) {
            $col = ($g === 0) ? $axisZCol : $gridCol;
            imageline($im, $p1['x'], $p1['y'], $p2['x'], $p2['y'], $col);
        }
        $p3 = $project([-6, 0, $g]);
        $p4 = $project([6, 0, $g]);
        if ($p3 && $p4) {
            $col = ($g === 0) ? $axisXCol : $gridCol;
            imageline($im, $p3['x'], $p3['y'], $p4['x'], $p4['y'], $col);
        }
    }

    // Sort objects from back to front by distance to camera
    $sortedObjects = $objects;
    usort($sortedObjects, function($a, $b) use ($camPos) {
        $posA = $a['position'] ?? [0,0,0];
        $posB = $b['position'] ?? [0,0,0];
        $distA = pow($posA[0]-$camPos[0], 2) + pow($posA[1]-$camPos[1], 2) + pow($posA[2]-$camPos[2], 2);
        $distB = pow($posB[0]-$camPos[0], 2) + pow($posB[1]-$camPos[1], 2) + pow($posB[2]-$camPos[2], 2);
        return $distB <=> $distA;
    });

    // Draw each object
    foreach ($sortedObjects as $obj) {
        $pos = $obj['position'] ?? [0, 1, 0];
        $scale = $obj['scale'] ?? [1, 1, 1];
        $colorHex = $obj['color'] ?? '#6366f1';
        $hex = ltrim($colorHex, '#');
        if (strlen($hex) === 3) {
            $hex = $hex[0].$hex[0].$hex[1].$hex[1].$hex[2].$hex[2];
        }
        $r = hexdec(substr($hex, 0, 2)) ?: 99;
        $g = hexdec(substr($hex, 2, 2)) ?: 102;
        $b = hexdec(substr($hex, 4, 2)) ?: 241;

        $baseCol = imagecolorallocate($im, $r, $g, $b);
        $darkCol = imagecolorallocate($im, intval($r * 0.7), intval($g * 0.7), intval($b * 0.7));
        $lightCol = imagecolorallocate($im, min(255, intval($r * 1.3)), min(255, intval($g * 1.3)), min(255, intval($b * 1.3)));
        $borderCol = imagecolorallocate($im, min(255, intval($r * 1.4)), min(255, intval($g * 1.4)), min(255, intval($b * 1.4)));

        $bbox = computePhpBoundingBox($obj);
        $min = $bbox['min'];
        $max = $bbox['max'];

        // 8 corners of bounding box
        $corners = [
            [$min[0], $min[1], $min[2]],
            [$max[0], $min[1], $min[2]],
            [$max[0], $max[1], $min[2]],
            [$min[0], $max[1], $min[2]],
            [$min[0], $min[1], $max[2]],
            [$max[0], $min[1], $max[2]],
            [$max[0], $max[1], $max[2]],
            [$min[0], $max[1], $max[2]],
        ];

        $pts = array_map($project, $corners);
        $allValid = true;
        foreach ($pts as $p) {
            if (!$p) { $allValid = false; break; }
        }

        if ($allValid) {
            // Box faces: front, back, top, bottom, left, right
            $faces = [
                ['pts' => [$pts[4], $pts[5], $pts[6], $pts[7]], 'col' => $baseCol],
                ['pts' => [$pts[0], $pts[1], $pts[2], $pts[3]], 'col' => $darkCol],
                ['pts' => [$pts[3], $pts[2], $pts[6], $pts[7]], 'col' => $lightCol],
                ['pts' => [$pts[0], $pts[1], $pts[5], $pts[4]], 'col' => $darkCol],
                ['pts' => [$pts[0], $pts[3], $pts[7], $pts[4]], 'col' => $baseCol],
                ['pts' => [$pts[1], $pts[2], $pts[6], $pts[5]], 'col' => $darkCol],
            ];

            foreach ($faces as $face) {
                $flatPts = [
                    intval($face['pts'][0]['x']), intval($face['pts'][0]['y']),
                    intval($face['pts'][1]['x']), intval($face['pts'][1]['y']),
                    intval($face['pts'][2]['x']), intval($face['pts'][2]['y']),
                    intval($face['pts'][3]['x']), intval($face['pts'][3]['y'])
                ];
                if (version_compare(PHP_VERSION, '8.1.0', '>=')) {
                    @imagefilledpolygon($im, $flatPts, $face['col']);
                    @imagepolygon($im, $flatPts, $borderCol);
                } else {
                    @imagefilledpolygon($im, $flatPts, 4, $face['col']);
                    @imagepolygon($im, $flatPts, 4, $borderCol);
                }
            }

            // Draw label
            $centerPt = $project($bbox['center']);
            if ($centerPt) {
                $label = $obj['name'] ?? ($obj['type'] ?? 'object');
                $textCol = imagecolorallocate($im, 241, 245, 249);
                imagestring($im, 2, max(4, $centerPt['x'] - 30), max(4, $centerPt['y'] - 8), $label, $textCol);
            }
        }
    }

    // HUD Header & conventions watermark
    $hudBg = imagecolorallocatealpha($im, 15, 23, 42, 40);
    imagefilledrectangle($im, 0, 0, $w, 28, $hudBg);
    $hudText = imagecolorallocate($im, 148, 163, 184);
    $boldText = imagecolorallocate($im, 255, 255, 255);
    imagestring($im, 2, 10, 7, "MCP 3D RENDER", $boldText);
    imagestring($im, 2, 110, 7, "Angle: $angle | Objects: " . count($objects) . " | Y-Up X-Right Z-Fwd", $hudText);

    ob_start();
    imagepng($im);
    $pngData = ob_get_clean();
    imagedestroy($im);

    $b64 = base64_encode($pngData);
    return [
        'base64' => $b64,
        'dataUrl' => 'data:image/png;base64,' . $b64
    ];
}

function exportPhpSceneToObj($objects) {
    $lines = [
        "# Wavefront OBJ File",
        "# Exported by MCP 3D Scene Server",
        "# Object count: " . count($objects),
        "# Units: Y-Up, X-Right, Z-Forward",
        ""
    ];
    $vOffset = 1;
    foreach ($objects as $obj) {
        $name = preg_replace('/\s+/', '_', $obj['name'] ?? 'Object');
        $lines[] = "o $name";
        $lines[] = "# ID: " . ($obj['id'] ?? '');
        $lines[] = "# Type: " . ($obj['type'] ?? 'box');
        $lines[] = "# Color: " . ($obj['color'] ?? '#6366f1');
        $bbox = computePhpBoundingBox($obj);
        $min = $bbox['min'];
        $max = $bbox['max'];
        $corners = [
            [$min[0], $min[1], $min[2]],
            [$max[0], $min[1], $min[2]],
            [$max[0], $max[1], $min[2]],
            [$min[0], $max[1], $min[2]],
            [$min[0], $min[1], $max[2]],
            [$max[0], $min[1], $max[2]],
            [$max[0], $max[1], $max[2]],
            [$min[0], $max[1], $max[2]],
        ];
        foreach ($corners as $c) {
            $lines[] = sprintf("v %.4f %.4f %.4f", $c[0], $c[1], $c[2]);
        }
        $faces = [
            [4,5,6], [4,6,7],
            [1,0,3], [1,3,2],
            [3,7,6], [3,6,2],
            [0,1,5], [0,5,4],
            [0,4,7], [0,7,3],
            [5,1,2], [5,2,6]
        ];
        foreach ($faces as $f) {
            $lines[] = "f " . ($vOffset + $f[0]) . " " . ($vOffset + $f[1]) . " " . ($vOffset + $f[2]);
        }
        $vOffset += 8;
        $lines[] = "";
    }
    return implode("\n", $lines);
}

function exportPhpSceneToGltf($objects, $groups) {
    $nodes = [];
    $meshes = [];
    $materials = [];
    $accessors = [];
    $bufferViews = [];
    $binData = '';

    foreach ($objects as $idx => $obj) {
        $hex = ltrim($obj['color'] ?? '#6366f1', '#');
        if (strlen($hex) === 3) $hex = $hex[0].$hex[0].$hex[1].$hex[1].$hex[2].$hex[2];
        $r = (hexdec(substr($hex, 0, 2)) ?: 99) / 255.0;
        $g = (hexdec(substr($hex, 2, 2)) ?: 102) / 255.0;
        $b = (hexdec(substr($hex, 4, 2)) ?: 241) / 255.0;
        $materials[] = [
            'name' => 'mat_' . ($obj['name'] ?? $idx),
            'pbrMetallicRoughness' => [
                'baseColorFactor' => [round($r, 3), round($g, 3), round($b, 3), 1.0],
                'metallicFactor' => floatval($obj['metalness'] ?? 0.2),
                'roughnessFactor' => floatval($obj['roughness'] ?? 0.3)
            ],
            'doubleSided' => true
        ];

        $bbox = computePhpBoundingBox($obj);
        $min = $bbox['min'];
        $max = $bbox['max'];
        $corners = [
            [$min[0], $min[1], $min[2]],
            [$max[0], $min[1], $min[2]],
            [$max[0], $max[1], $min[2]],
            [$min[0], $max[1], $min[2]],
            [$min[0], $min[1], $max[2]],
            [$max[0], $min[1], $max[2]],
            [$max[0], $max[1], $max[2]],
            [$min[0], $max[1], $max[2]],
        ];
        $faces = [
            4,5,6, 4,6,7, 1,0,3, 1,3,2,
            3,7,6, 3,6,2, 0,1,5, 0,5,4,
            0,4,7, 0,7,3, 5,1,2, 5,2,6
        ];

        $posBytes = '';
        foreach ($corners as $c) {
            $posBytes .= pack('fff', $c[0], $c[1], $c[2]);
        }
        $posOffset = strlen($binData);
        $binData .= $posBytes;
        $posView = count($bufferViews);
        $bufferViews[] = ['buffer' => 0, 'byteOffset' => $posOffset, 'byteLength' => strlen($posBytes), 'target' => 34962];
        $posAcc = count($accessors);
        $accessors[] = ['bufferView' => $posView, 'byteOffset' => 0, 'componentType' => 5126, 'count' => 8, 'type' => 'VEC3', 'min' => $min, 'max' => $max];

        $indBytes = '';
        foreach ($faces as $fi) {
            $indBytes .= pack('v', $fi);
        }
        while (strlen($indBytes) % 4 !== 0) $indBytes .= "\0";
        $indOffset = strlen($binData);
        $binData .= $indBytes;
        $indView = count($bufferViews);
        $bufferViews[] = ['buffer' => 0, 'byteOffset' => $indOffset, 'byteLength' => count($faces) * 2, 'target' => 34963];
        $indAcc = count($accessors);
        $accessors[] = ['bufferView' => $indView, 'byteOffset' => 0, 'componentType' => 5123, 'count' => count($faces), 'type' => 'SCALAR', 'min' => [0], 'max' => [7]];

        $meshIdx = count($meshes);
        $meshes[] = [
            'name' => $obj['name'] ?? "Mesh_$idx",
            'primitives' => [[
                'attributes' => ['POSITION' => $posAcc],
                'indices' => $indAcc,
                'material' => $idx,
                'mode' => 4
            ]]
        ];

        $nodes[] = [
            'name' => $obj['name'] ?? "Node_$idx",
            'mesh' => $meshIdx,
            'extras' => [
                'id' => $obj['id'] ?? null,
                'type' => $obj['type'] ?? 'box',
                'color' => $obj['color'] ?? '#6366f1',
                'wireframe' => !empty($obj['wireframe']),
                'groupId' => $obj['groupId'] ?? null,
                'originalPosition' => $obj['position'] ?? [0,1,0],
                'originalRotation' => $obj['rotation'] ?? [0,0,0],
                'originalScale' => $obj['scale'] ?? [1,1,1]
            ]
        ];
    }

    return [
        'asset' => ['version' => '2.0', 'generator' => 'MCP 3D Scene Server'],
        'scene' => 0,
        'scenes' => [['name' => 'Scene', 'nodes' => array_keys($nodes)]],
        'nodes' => $nodes,
        'meshes' => $meshes,
        'materials' => $materials,
        'accessors' => $accessors,
        'bufferViews' => $bufferViews,
        'buffers' => [['byteLength' => strlen($binData), 'uri' => 'data:application/octet-stream;base64,' . base64_encode($binData)]],
        'extras' => ['mcpSceneVersion' => '2.0', 'objects' => $objects, 'groups' => $groups]
    ];
}

function importPhpObjToScene($objText) {
    $lines = preg_split('/\r?\n/', $objText);
    $rawVerts = [];
    $groups = [];
    $curr = ['name' => 'Imported Mesh', 'vIndices' => [], 'faces' => 0, 'color' => null];
    $palette = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
    $palIdx = 0;

    foreach ($lines as $line) {
        $t = trim($line);
        if ($t === '' || $t[0] === '#') {
            if (preg_match('/color[:=]\s*(#[0-9a-fA-F]{3,6})/i', $t, $m)) {
                $curr['color'] = $m[1];
            }
            continue;
        }
        $parts = preg_split('/\s+/', $t);
        $cmd = $parts[0];
        if ($cmd === 'o' || $cmd === 'g') {
            if (!empty($curr['vIndices'])) $groups[] = $curr;
            $curr = [
                'name' => trim(implode(' ', array_slice($parts, 1))) ?: ('Mesh_' . (count($groups) + 1)),
                'vIndices' => [],
                'faces' => 0,
                'color' => $palette[$palIdx++ % count($palette)]
            ];
        } elseif ($cmd === 'v') {
            $rawVerts[] = [floatval($parts[1] ?? 0), floatval($parts[2] ?? 0), floatval($parts[3] ?? 0)];
        } elseif ($cmd === 'f') {
            $curr['faces']++;
            for ($i = 1; $i < count($parts); $i++) {
                $seg = explode('/', $parts[$i])[0];
                if (is_numeric($seg)) {
                    $idx = intval($seg);
                    $abs = $idx > 0 ? $idx - 1 : count($rawVerts) + $idx;
                    if ($abs >= 0 && $abs < count($rawVerts)) $curr['vIndices'][] = $abs;
                }
            }
        }
    }
    if (!empty($curr['vIndices'])) $groups[] = $curr;

    $objects = [];
    foreach ($groups as $grp) {
        if (empty($grp['vIndices'])) continue;
        $minX = $minY = $minZ = INF;
        $maxX = $maxY = $maxZ = -INF;
        foreach ($grp['vIndices'] as $vi) {
            list($x, $y, $z) = $rawVerts[$vi];
            if ($x < $minX) $minX = $x; if ($x > $maxX) $maxX = $x;
            if ($y < $minY) $minY = $y; if ($y > $maxY) $maxY = $y;
            if ($z < $minZ) $minZ = $z; if ($z > $maxZ) $maxZ = $z;
        }
        $objects[] = [
            'id' => 'obj-' . dechex(time()) . '-' . substr(md5(uniqid()), 0, 4),
            'name' => str_replace('_', ' ', $grp['name']),
            'type' => 'box',
            'position' => [round(($minX+$maxX)/2, 2), round(($minY+$maxY)/2, 2), round(($minZ+$maxZ)/2, 2)],
            'rotation' => [0, 0, 0],
            'scale' => [round(max(0.2, $maxX-$minX), 2), round(max(0.2, $maxY-$minY), 2), round(max(0.2, $maxZ-$minZ), 2)],
            'color' => $grp['color'] ?? $palette[$palIdx++ % count($palette)],
            'wireframe' => false,
            'roughness' => 0.3,
            'metalness' => 0.2
        ];
    }
    return ['objects' => $objects, 'vertexCount' => count($rawVerts)];
}

$CONVENTIONS_DOC = "[3D Conventions: Y-Up, X-Right, Z-Forward. Rotation in Degrees [0-360]. Pivot at center [0,0,0]. Dimensions at scale 1: Box 1x1x1, Sphere d=1.5, Cylinder h=1.2 r=0.6, Capsule h=1.6 r=0.4, Cone h=1.4 r=0.7, Torus R=0.6 r=0.22, Pyramid h=1.4 base=1.2, Plane 1.6x1.6, Curved Tube along points.]";

// Tools definitions
$toolsList = [
    [
        "name" => "render_scene",
        "description" => "Render and return a PNG screenshot image of the 3D scene from a specified camera angle. Essential for visually verifying model alignment, spotting floating ears, detached necks, or checking proportions. " . $CONVENTIONS_DOC,
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "camera_angle" => [
                    "type" => "string",
                    "enum" => ["isometric", "front", "side", "top", "three-quarters", "back"],
                    "description" => "Camera preset view angle (default: 'isometric')"
                ],
                "width" => ["type" => "number", "description" => "Render width in pixels (default: 640)"],
                "height" => ["type" => "number", "description" => "Render height in pixels (default: 480)"]
            ]
        ]
    ],
    [
        "name" => "batch_add_objects",
        "description" => "Add multiple 3D objects in a single call (e.g. entire animals, reindeer, characters with body, legs, neck, head, antlers). Optionally auto-assigns all created shapes to a named group. " . $CONVENTIONS_DOC,
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "group_name" => ["type" => "string", "description" => "Optional group name to bundle all created objects into (e.g. 'Reindeer')"],
                "objects" => [
                    "type" => "array",
                    "description" => "Array of object definitions to create",
                    "items" => [
                        "type" => "object",
                        "properties" => [
                            "type" => ["type" => "string", "enum" => ["box", "sphere", "cylinder", "cone", "capsule", "torus", "plane", "pyramid", "curved_tube"]],
                            "name" => ["type" => "string"],
                            "color" => ["type" => "string"],
                            "position" => ["type" => "array", "items" => ["type" => "number"]],
                            "rotation" => ["type" => "array", "items" => ["type" => "number"], "description" => "[rx, ry, rz] in DEGREES"],
                            "scale" => ["type" => "array", "items" => ["type" => "number"]],
                            "wireframe" => ["type" => "boolean"],
                            "points" => ["type" => "array", "items" => ["type" => "array", "items" => ["type" => "number"]]]
                        ],
                        "required" => ["type"]
                    ]
                ]
            ],
            "required" => ["objects"]
        ]
    ],
    [
        "name" => "attach_object",
        "description" => "Automatically align and attach an object to another object using connection points (e.g. attach bottom of antler to top of head). Removes coordinate guesswork. " . $CONVENTIONS_DOC,
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "source_id" => ["type" => "string", "description" => "ID or name of the object to move (e.g. antler)"],
                "target_id" => ["type" => "string", "description" => "ID or name of the reference object (e.g. head)"],
                "source_point" => ["type" => "string", "enum" => ["top", "bottom", "center", "left", "right", "front", "back"]],
                "target_point" => ["type" => "string", "enum" => ["top", "bottom", "center", "left", "right", "front", "back"]],
                "offset" => ["type" => "array", "items" => ["type" => "number"], "description" => "Optional [dx, dy, dz] adjustment"]
            ],
            "required" => ["source_id", "target_id", "source_point", "target_point"]
        ]
    ],
    [
        "name" => "list_objects",
        "description" => "List all 3D objects currently in the scene with full transforms (position, rotation in degrees, scale), colors, parent group, and calculated 3D bounding boxes and connection points. " . $CONVENTIONS_DOC,
        "inputSchema" => ["type" => "object", "properties" => (object)[]]
    ],
    [
        "name" => "add_object",
        "description" => "Add a single 3D primitive polygon object. Supports box, sphere, cylinder, cone, capsule, torus, plane, pyramid, and curved_tube. " . $CONVENTIONS_DOC,
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "type" => ["type" => "string", "enum" => ["box", "sphere", "cylinder", "cone", "capsule", "torus", "plane", "pyramid", "curved_tube"]],
                "name" => ["type" => "string"],
                "color" => ["type" => "string"],
                "position" => ["type" => "array", "items" => ["type" => "number"]],
                "scale" => ["type" => "array", "items" => ["type" => "number"]],
                "rotation" => ["type" => "array", "items" => ["type" => "number"], "description" => "[rx, ry, rz] in DEGREES"],
                "wireframe" => ["type" => "boolean"],
                "group_id" => ["type" => "string"],
                "points" => ["type" => "array", "items" => ["type" => "array", "items" => ["type" => "number"]]]
            ],
            "required" => ["type"]
        ]
    ],
    [
        "name" => "modify_object",
        "description" => "Edit position, rotation (in degrees), scale, color, wireframe, roughness, metalness, or texture maps of an existing 3D object by ID or name. " . $CONVENTIONS_DOC,
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "id" => ["type" => "string"],
                "name" => ["type" => "string"],
                "position" => ["type" => "array", "items" => ["type" => "number"]],
                "rotation" => ["type" => "array", "items" => ["type" => "number"], "description" => "New [rx, ry, rz] in DEGREES"],
                "scale" => ["type" => "array", "items" => ["type" => "number"]],
                "color" => ["type" => "string"],
                "wireframe" => ["type" => "boolean"],
                "roughness" => ["type" => "number"],
                "metalness" => ["type" => "number"],
                "textureDataUrl" => ["type" => ["string", "null"]],
                "bumpMapDataUrl" => ["type" => ["string", "null"]],
                "textureName" => ["type" => ["string", "null"]],
                "textureRepeat" => ["type" => "array", "items" => ["type" => "number"]],
                "bumpScale" => ["type" => "number"]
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
        "name" => "create_group",
        "description" => "Group multiple objects together (e.g. 'Reindeer', 'Antlers') so they can be transformed, duplicated, or deleted as a unit.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "name" => ["type" => "string", "description" => "Group name (e.g. 'Reindeer')"],
                "object_ids" => ["type" => "array", "items" => ["type" => "string"], "description" => "Object IDs or names to group"]
            ],
            "required" => ["name", "object_ids"]
        ]
    ],
    [
        "name" => "transform_group",
        "description" => "Move, rotate, or scale an entire group and all its child objects together (e.g. move the whole animal).",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "group_id_or_name" => ["type" => "string"],
                "offset_position" => ["type" => "array", "items" => ["type" => "number"], "description" => "[dx, dy, dz] delta translation"],
                "offset_rotation" => ["type" => "array", "items" => ["type" => "number"], "description" => "[drx, dry, drz] delta rotation in DEGREES"],
                "scale_multiplier" => ["type" => "number", "description" => "Uniform scale multiplier"]
            ],
            "required" => ["group_id_or_name"]
        ]
    ],
    [
        "name" => "duplicate_group",
        "description" => "Duplicate an entire group and all its children with a position offset (e.g. clone a reindeer to create a herd).",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "group_id_or_name" => ["type" => "string"],
                "new_group_name" => ["type" => "string"],
                "offset" => ["type" => "array", "items" => ["type" => "number"], "description" => "[dx, dy, dz] offset to place copy"]
            ],
            "required" => ["group_id_or_name"]
        ]
    ],
    [
        "name" => "delete_group",
        "description" => "Delete a group and all its member objects.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "group_id_or_name" => ["type" => "string"]
            ],
            "required" => ["group_id_or_name"]
        ]
    ],
    [
        "name" => "list_groups",
        "description" => "List all groups and their member objects.",
        "inputSchema" => ["type" => "object", "properties" => (object)[]]
    ],
    [
        "name" => "save_snapshot",
        "description" => "Save a named snapshot of the current 3D scene (e.g. 'before_antlers') to safely try experimental changes. Updates existing snapshot if name matches.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "name" => ["type" => "string", "description" => "Snapshot label or title"]
            ],
            "required" => ["name"]
        ]
    ],
    [
        "name" => "restore_snapshot",
        "description" => "Restore the 3D scene (objects and groups) from a previously saved snapshot by name or ID.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "name" => ["type" => "string", "description" => "Snapshot label or ID to restore"],
                "id" => ["type" => "string", "description" => "Optional snapshot ID (e.g. 'snap-...')"]
            ]
        ]
    ],
    [
        "name" => "undo",
        "description" => "Revert the 3D scene to the state before the last modifying operation.",
        "inputSchema" => ["type" => "object", "properties" => (object)[]]
    ],
    [
        "name" => "list_snapshots",
        "description" => "List all saved scene snapshots.",
        "inputSchema" => ["type" => "object", "properties" => (object)[]]
    ],
    [
        "name" => "clear_scene",
        "description" => "Clear all 3D objects and groups from the scene.",
        "inputSchema" => ["type" => "object", "properties" => (object)[]]
    ],
    [
        "name" => "export_scene",
        "description" => "Export the current 3D scene objects to standard Wavefront OBJ (.obj) or glTF 2.0 (.gltf) format. " . $CONVENTIONS_DOC,
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "format" => ["type" => "string", "enum" => ["obj", "gltf"], "description" => "Target format: 'obj' or 'gltf'"]
            ]
        ]
    ],
    [
        "name" => "import_scene",
        "description" => "Import 3D models into the scene from Wavefront OBJ (.obj) or glTF 2.0 (.gltf) text. " . $CONVENTIONS_DOC,
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "format" => ["type" => "string", "enum" => ["obj", "gltf"]],
                "content" => ["type" => "string", "description" => "Raw Wavefront OBJ text or glTF 2.0 JSON string"],
                "merge" => ["type" => "boolean", "description" => "Append to scene (true) or replace (false)"]
            ],
            "required" => ["content"]
        ]
    ],
    [
        "name" => "hello",
        "description" => "Returns a friendly hello response.",
        "inputSchema" => [
            "type" => "object",
            "properties" => [
                "name" => ["type" => "string", "description" => "Optional name to say hello to"]
            ]
        ]
    ]
];

function executeToolCall($name, $args, $sceneFile, $groupsFile, $snapshotsFile, $undoFile) {
    if ($name === 'hello' || $name === 'say_hello') {
        $nameVal = isset($args['name']) && is_string($args['name']) ? trim($args['name']) : '';
        $text = $nameVal !== '' ? "hello, $nameVal!" : "hello";
        return ["content" => [["type" => "text", "text" => $text]]];
    }

    $objects = getSceneObjects($sceneFile);
    $groups = getSceneGroups($groupsFile);
    $snapshots = getSnapshots($snapshotsFile);

    if ($name === 'render_scene') {
        $angle = $args['camera_angle'] ?? 'isometric';
        $w = intval($args['width'] ?? 640) ?: 640;
        $h = intval($args['height'] ?? 480) ?: 480;
        $render = renderPhpScenePng($objects, $angle, $w, $h);

        return [
            "content" => [
                [
                    "type" => "image",
                    "data" => $render['base64'],
                    "mimeType" => "image/png"
                ],
                [
                    "type" => "text",
                    "text" => "Rendered 3D Scene (" . count($objects) . " objects) from '$angle' angle.\n\n![3D Scene Render](" . $render['dataUrl'] . ")"
                ]
            ]
        ];
    }

    if ($name === 'batch_add_objects') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $rawList = isset($args['objects']) && is_array($args['objects']) ? $args['objects'] : [];
        if (empty($rawList)) {
            throw new Exception("No objects provided in 'objects' array");
        }

        $newGroup = null;
        if (!empty($args['group_name'])) {
            $newGroup = [
                'id' => 'grp-' . dechex(time()) . '-' . substr(md5(uniqid()), 0, 4),
                'name' => strval($args['group_name']),
                'objectIds' => []
            ];
            $groups[] = $newGroup;
        }

        $created = [];
        foreach ($rawList as $idx => $spec) {
            $type = strtolower($spec['type'] ?? 'box');
            $id = 'obj-' . dechex(time()) . '-' . $idx . '-' . substr(md5(uniqid()), 0, 4);
            $objName = $spec['name'] ?? (ucfirst($type) . ' ' . (count($objects) + 1));
            $color = $spec['color'] ?? '#6366f1';
            $pos = isset($spec['position']) && is_array($spec['position']) && count($spec['position']) >= 3
                ? [floatval($spec['position'][0]), floatval($spec['position'][1]), floatval($spec['position'][2])]
                : [0.0, 1.0, 0.0];
            $rot = isset($spec['rotation']) && is_array($spec['rotation']) && count($spec['rotation']) >= 3
                ? [floatval($spec['rotation'][0]), floatval($spec['rotation'][1]), floatval($spec['rotation'][2])]
                : [0.0, 0.0, 0.0];
            $scale = isset($spec['scale']) && is_array($spec['scale']) && count($spec['scale']) >= 3
                ? [floatval($spec['scale'][0]), floatval($spec['scale'][1]), floatval($spec['scale'][2])]
                : [1.0, 1.0, 1.0];
            $wireframe = !empty($spec['wireframe']);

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
                'metalness' => 0.2,
                'groupId' => $newGroup ? $newGroup['id'] : null,
                'points' => $spec['points'] ?? null
            ];

            $objects[] = $newObj;
            $created[] = $newObj;
            if ($newGroup) {
                // Update in group array
                foreach ($groups as &$g) {
                    if ($g['id'] === $newGroup['id']) {
                        $g['objectIds'][] = $id;
                    }
                }
            }
        }

        saveSceneObjects($sceneFile, $objects);
        saveSceneGroups($groupsFile, $groups);

        $summary = implode(', ', array_map(function($o) { return "'{$o['name']}' [{$o['id']}]"; }, $created));
        $grpMsg = $newGroup ? " into group '{$newGroup['name']}' [{$newGroup['id']}]" : '';
        return [
            "content" => [[
                "type" => "text",
                "text" => "Batch added " . count($created) . " objects successfully$grpMsg: $summary. Total scene objects: " . count($objects) . "."
            ]]
        ];
    }

    if ($name === 'attach_object') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $sourceId = strtolower(strval($args['source_id'] ?? ''));
        $targetId = strtolower(strval($args['target_id'] ?? ''));

        $srcIdx = -1;
        $tgtIdx = -1;
        foreach ($objects as $i => $obj) {
            if (strtolower($obj['id']) === $sourceId || strtolower($obj['name']) === $sourceId) $srcIdx = $i;
            if (strtolower($obj['id']) === $targetId || strtolower($obj['name']) === $targetId) $tgtIdx = $i;
        }

        if ($srcIdx === -1) throw new Exception("Source object not found: '{$args['source_id']}'");
        if ($tgtIdx === -1) throw new Exception("Target object not found: '{$args['target_id']}'");

        $sourcePoint = strtolower($args['source_point'] ?? 'bottom');
        $targetPoint = strtolower($args['target_point'] ?? 'top');
        $offset = isset($args['offset']) && is_array($args['offset']) ? [floatval($args['offset'][0]), floatval($args['offset'][1]), floatval($args['offset'][2])] : [0, 0, 0];

        $srcBbox = computePhpBoundingBox($objects[$srcIdx]);
        $tgtBbox = computePhpBoundingBox($objects[$tgtIdx]);

        $srcPt = $srcBbox['attachmentPoints'][$sourcePoint] ?? $srcBbox['center'];
        $tgtPt = $tgtBbox['attachmentPoints'][$targetPoint] ?? $tgtBbox['center'];

        $dx = $tgtPt[0] - $srcPt[0] + $offset[0];
        $dy = $tgtPt[1] - $srcPt[1] + $offset[1];
        $dz = $tgtPt[2] - $srcPt[2] + $offset[2];

        $objects[$srcIdx]['position'] = [
            round($objects[$srcIdx]['position'][0] + $dx, 2),
            round($objects[$srcIdx]['position'][1] + $dy, 2),
            round($objects[$srcIdx]['position'][2] + $dz, 2)
        ];

        saveSceneObjects($sceneFile, $objects);
        return [
            "content" => [[
                "type" => "text",
                "text" => "Attached '{$objects[$srcIdx]['name']}' ($sourcePoint) to '{$objects[$tgtIdx]['name']}' ($targetPoint). New position: [" . implode(', ', $objects[$srcIdx]['position']) . "]."
            ]]
        ];
    }

    if ($name === 'list_objects') {
        if (count($objects) === 0) {
            return ["content" => [["type" => "text", "text" => "Scene is currently empty. Use 'add_object' or 'batch_add_objects' to add 3D primitive polygon meshes."]]];
        }
        $lines = [];
        foreach ($objects as $o) {
            $bbox = computePhpBoundingBox($o);
            $grpName = '';
            if (!empty($o['groupId'])) {
                foreach ($groups as $g) {
                    if ($g['id'] === $o['groupId']) { $grpName = " in Group '{$g['name']}'"; break; }
                }
            }
            $rot = $o['rotation'] ?? [0, 0, 0];
            $scale = $o['scale'] ?? [1, 1, 1];
            $wire = !empty($o['wireframe']) ? 'true' : 'false';

            $texInfo = !empty($o['textureDataUrl']) ? " | Texture: '" . ($o['textureName'] ?? 'Custom') . "'" : "";
            $rough = isset($o['roughness']) ? $o['roughness'] : 0.35;
            $metal = isset($o['metalness']) ? $o['metalness'] : 0.2;
            $lines[] = "- [{$o['id']}] '{$o['name']}' ({$o['type']})$grpName\n" .
                       "  Transform: Pos [" . implode(', ', $o['position']) . "] | Rot [" . implode(', ', $rot) . "] deg | Scale [" . implode(', ', $scale) . "]\n" .
                       "  Color: {$o['color']} | Wireframe: $wire | Roughness: $rough | Metalness: $metal$texInfo\n" .
                       "  BoundingBox: Min [" . implode(', ', $bbox['min']) . "] | Max [" . implode(', ', $bbox['max']) . "] | Size [" . implode(', ', $bbox['size']) . "]\n" .
                       "  Attachment Points: Top [" . implode(', ', $bbox['attachmentPoints']['top']) . "] | Bottom [" . implode(', ', $bbox['attachmentPoints']['bottom']) . "] | Center [" . implode(', ', $bbox['attachmentPoints']['center']) . "]";
        }
        return ["content" => [["type" => "text", "text" => "3D Scene Objects (" . count($objects) . "):\n\n" . implode("\n\n", $lines)]]];
    }

    if ($name === 'add_object') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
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
        $groupId = $args['group_id'] ?? null;

        $newObj = [
            'id' => $id,
            'name' => $objName,
            'type' => $type,
            'position' => $pos,
            'rotation' => $rot,
            'scale' => $scale,
            'color' => $color,
            'wireframe' => $wireframe,
            'roughness' => isset($args['roughness']) ? max(0.0, min(1.0, floatval($args['roughness']))) : 0.3,
            'metalness' => isset($args['metalness']) ? max(0.0, min(1.0, floatval($args['metalness']))) : 0.2,
            'groupId' => $groupId,
            'points' => $args['points'] ?? null,
            'textureDataUrl' => isset($args['textureDataUrl']) ? strval($args['textureDataUrl']) : null,
            'bumpMapDataUrl' => isset($args['bumpMapDataUrl']) ? strval($args['bumpMapDataUrl']) : null,
            'textureName' => isset($args['textureName']) ? strval($args['textureName']) : null,
            'textureRepeat' => (isset($args['textureRepeat']) && is_array($args['textureRepeat']) && count($args['textureRepeat']) >= 2)
                ? [max(0.1, floatval($args['textureRepeat'][0])), max(0.1, floatval($args['textureRepeat'][1]))]
                : null,
            'bumpScale' => isset($args['bumpScale']) ? max(0.0, min(0.3, floatval($args['bumpScale']))) : null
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
        pushUndoState($undoFile, $sceneFile, $groupsFile);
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
                if (isset($args['roughness'])) $obj['roughness'] = max(0.0, min(1.0, floatval($args['roughness'])));
                if (isset($args['metalness'])) $obj['metalness'] = max(0.0, min(1.0, floatval($args['metalness'])));
                if (array_key_exists('textureDataUrl', $args)) $obj['textureDataUrl'] = $args['textureDataUrl'] ? strval($args['textureDataUrl']) : null;
                if (array_key_exists('bumpMapDataUrl', $args)) $obj['bumpMapDataUrl'] = $args['bumpMapDataUrl'] ? strval($args['bumpMapDataUrl']) : null;
                if (array_key_exists('textureName', $args)) $obj['textureName'] = $args['textureName'] ? strval($args['textureName']) : null;
                if (isset($args['textureRepeat']) && is_array($args['textureRepeat']) && count($args['textureRepeat']) >= 2) {
                    $obj['textureRepeat'] = [max(0.1, floatval($args['textureRepeat'][0])), max(0.1, floatval($args['textureRepeat'][1]))];
                }
                if (isset($args['bumpScale'])) $obj['bumpScale'] = max(0.0, min(0.3, floatval($args['bumpScale'])));
                $found = $obj;
                break;
            }
        }
        if (!$found) throw new Exception("Object not found with id '$targetId'");
        saveSceneObjects($sceneFile, $objects);
        return [
            "content" => [[
                "type" => "text",
                "text" => "Updated 3D object '{$found['name']}' (ID: {$found['id']}). Position: [" . implode(', ', $found['position']) . "], Rotation: [" . implode(', ', $found['rotation'] ?? [0,0,0]) . "] deg, Color: {$found['color']}."
            ]]
        ];
    }

    if ($name === 'delete_object') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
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

    if ($name === 'create_group') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $grpName = strval($args['name'] ?? 'New Group');
        $objIds = array_map('strtolower', $args['object_ids'] ?? []);

        $matchedIds = [];
        $matchedNames = [];
        foreach ($objects as &$o) {
            if (in_array(strtolower($o['id']), $objIds) || in_array(strtolower($o['name']), $objIds)) {
                $matchedIds[] = $o['id'];
                $matchedNames[] = $o['name'];
            }
        }

        $newGroup = [
            'id' => 'grp-' . dechex(time()) . '-' . substr(md5(uniqid()), 0, 4),
            'name' => $grpName,
            'objectIds' => $matchedIds
        ];

        foreach ($objects as &$o) {
            if (in_array($o['id'], $matchedIds)) {
                $o['groupId'] = $newGroup['id'];
            }
        }

        $groups[] = $newGroup;
        saveSceneObjects($sceneFile, $objects);
        saveSceneGroups($groupsFile, $groups);

        return [
            "content" => [[
                "type" => "text",
                "text" => "Created group '{$newGroup['name']}' (ID: {$newGroup['id']}) containing " . count($matchedIds) . " objects: " . implode(', ', $matchedNames) . "."
            ]]
        ];
    }

    if ($name === 'transform_group') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $target = strtolower(strval($args['group_id_or_name'] ?? ''));
        $foundGrp = null;
        foreach ($groups as $g) {
            if (strtolower($g['id']) === $target || strtolower($g['name']) === $target) {
                $foundGrp = $g;
                break;
            }
        }
        if (!$foundGrp) throw new Exception("Group not found: '{$args['group_id_or_name']}'");

        $dx = floatval($args['offset_position'][0] ?? 0);
        $dy = floatval($args['offset_position'][1] ?? 0);
        $dz = floatval($args['offset_position'][2] ?? 0);
        $drx = floatval($args['offset_rotation'][0] ?? 0);
        $dry = floatval($args['offset_rotation'][1] ?? 0);
        $drz = floatval($args['offset_rotation'][2] ?? 0);
        $sm = floatval($args['scale_multiplier'] ?? 1) ?: 1.0;

        $modCount = 0;
        foreach ($objects as &$o) {
            if (in_array($o['id'], $foundGrp['objectIds'])) {
                $o['position'] = [$o['position'][0] + $dx, $o['position'][1] + $dy, $o['position'][2] + $dz];
                $o['rotation'] = [
                    fmod(($o['rotation'][0] ?? 0) + $drx, 360),
                    fmod(($o['rotation'][1] ?? 0) + $dry, 360),
                    fmod(($o['rotation'][2] ?? 0) + $drz, 360)
                ];
                if ($sm != 1.0) {
                    $o['scale'] = [($o['scale'][0] ?? 1) * $sm, ($o['scale'][1] ?? 1) * $sm, ($o['scale'][2] ?? 1) * $sm];
                }
                $modCount++;
            }
        }

        saveSceneObjects($sceneFile, $objects);
        return [
            "content" => [[
                "type" => "text",
                "text" => "Transformed group '{$foundGrp['name']}' ($modCount objects). Offset: [$dx, $dy, $dz], Rot: [$drx, $dry, $drz] deg, Scale: $sm."
            ]]
        ];
    }

    if ($name === 'duplicate_group') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $target = strtolower(strval($args['group_id_or_name'] ?? ''));
        $foundGrp = null;
        foreach ($groups as $g) {
            if (strtolower($g['id']) === $target || strtolower($g['name']) === $target) {
                $foundGrp = $g;
                break;
            }
        }
        if (!$foundGrp) throw new Exception("Group not found: '{$args['group_id_or_name']}'");

        $offset = isset($args['offset']) && is_array($args['offset']) ? [floatval($args['offset'][0]), floatval($args['offset'][1]), floatval($args['offset'][2])] : [5.0, 0.0, 0.0];
        $newName = $args['new_group_name'] ?? ($foundGrp['name'] . ' (Copy)');

        $newGroup = [
            'id' => 'grp-' . dechex(time()) . '-' . substr(md5(uniqid()), 0, 4),
            'name' => $newName,
            'objectIds' => []
        ];

        $clonedCount = 0;
        foreach ($objects as $orig) {
            if (in_array($orig['id'], $foundGrp['objectIds'])) {
                $cloneId = 'obj-' . dechex(time()) . '-' . substr(md5(uniqid()), 0, 4);
                $clone = $orig;
                $clone['id'] = $cloneId;
                $clone['name'] = $orig['name'] . ' (Copy)';
                $clone['groupId'] = $newGroup['id'];
                $clone['position'] = [
                    $orig['position'][0] + $offset[0],
                    $orig['position'][1] + $offset[1],
                    $orig['position'][2] + $offset[2]
                ];
                $objects[] = $clone;
                $newGroup['objectIds'][] = $cloneId;
                $clonedCount++;
            }
        }

        $groups[] = $newGroup;
        saveSceneObjects($sceneFile, $objects);
        saveSceneGroups($groupsFile, $groups);

        return [
            "content" => [[
                "type" => "text",
                "text" => "Duplicated group '{$foundGrp['name']}' to '{$newGroup['name']}' (ID: {$newGroup['id']}) with offset [" . implode(', ', $offset) . "]. Cloned $clonedCount objects."
            ]]
        ];
    }

    if ($name === 'delete_group') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $target = strtolower(strval($args['group_id_or_name'] ?? ''));
        $gIdx = -1;
        foreach ($groups as $i => $g) {
            if (strtolower($g['id']) === $target || strtolower($g['name']) === $target) {
                $gIdx = $i;
                break;
            }
        }
        if ($gIdx === -1) throw new Exception("Group not found: '{$args['group_id_or_name']}'");

        $delGrp = $groups[$gIdx];
        array_splice($groups, $gIdx, 1);

        $beforeCount = count($objects);
        $objects = array_values(array_filter($objects, function($o) use ($delGrp) {
            return !in_array($o['id'], $delGrp['objectIds']);
        }));
        $removed = $beforeCount - count($objects);

        saveSceneObjects($sceneFile, $objects);
        saveSceneGroups($groupsFile, $groups);

        return [
            "content" => [[
                "type" => "text",
                "text" => "Deleted group '{$delGrp['name']}' and its $removed member objects."
            ]]
        ];
    }

    if ($name === 'list_groups') {
        if (count($groups) === 0) {
            return ["content" => [["type" => "text", "text" => "No groups created yet. Use 'create_group' or 'batch_add_objects' with group_name."]]];
        }
        $lines = [];
        foreach ($groups as $g) {
            $lines[] = "- [{$g['id']}] '{$g['name']}': " . count($g['objectIds'] ?? []) . " objects";
        }
        return ["content" => [["type" => "text", "text" => "Scene Groups (" . count($groups) . "):\n" . implode("\n", $lines)]]];
    }

    if ($name === 'save_snapshot') {
        $rawName = trim(strval($args['name'] ?? ''));
        $snapName = $rawName !== '' ? $rawName : ('Snapshot ' . (count($snapshots) + 1));
        $existingIdx = -1;
        foreach ($snapshots as $idx => $s) {
            if (strtolower(trim(strval($s['name'] ?? ''))) === strtolower($snapName)) {
                $existingIdx = $idx;
                break;
            }
        }
        $snap = [
            'id' => $existingIdx >= 0 ? ($snapshots[$existingIdx]['id'] ?? ('snap-' . dechex(time()) . '-' . substr(md5(uniqid()), 0, 4))) : ('snap-' . dechex(time()) . '-' . substr(md5(uniqid()), 0, 4)),
            'name' => $snapName,
            'timestamp' => date('c'),
            'objects' => array_values($objects),
            'groups' => array_values($groups)
        ];
        if ($existingIdx >= 0) {
            $snapshots[$existingIdx] = $snap;
        } else {
            $snapshots[] = $snap;
        }
        saveSnapshots($snapshotsFile, $snapshots);
        $verb = $existingIdx >= 0 ? "Updated" : "Saved";
        return [
            "content" => [[
                "type" => "text",
                "text" => "$verb snapshot '{$snap['name']}' (ID: {$snap['id']}) containing " . count($objects) . " objects and " . count($groups) . " groups."
            ]]
        ];
    }

    if ($name === 'restore_snapshot') {
        $rawLookup = $args['id'] ?? $args['snapshot_id'] ?? $args['name'] ?? $args['snapshot_name'] ?? $args['snapshot'] ?? '';
        $target = strtolower(trim(strval($rawLookup), " \t\n\r\0\x0B'\""));
        if ($target === '') {
            throw new Exception("Missing snapshot 'name' or 'id' to restore.");
        }

        $found = null;
        // Search newest to oldest: exact ID first, then exact name
        for ($i = count($snapshots) - 1; $i >= 0; $i--) {
            if (strtolower(trim(strval($snapshots[$i]['id'] ?? ''))) === $target) {
                $found = $snapshots[$i];
                break;
            }
        }
        if (!$found) {
            for ($i = count($snapshots) - 1; $i >= 0; $i--) {
                if (strtolower(trim(strval($snapshots[$i]['name'] ?? ''))) === $target) {
                    $found = $snapshots[$i];
                    break;
                }
            }
        }
        if (!$found) {
            $avail = array_map(function($s) { return "'{$s['name']}' [{$s['id']}]"; }, $snapshots);
            $availMsg = !empty($avail) ? (" Available snapshots: " . implode(', ', $avail)) : " No snapshots saved.";
            throw new Exception("Snapshot not found: '$rawLookup'.$availMsg");
        }

        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $restoredObjects = array_values(is_array($found['objects'] ?? null) ? $found['objects'] : []);
        $restoredGroups = array_values(is_array($found['groups'] ?? null) ? $found['groups'] : []);
        saveSceneObjects($sceneFile, $restoredObjects);
        saveSceneGroups($groupsFile, $restoredGroups);

        return [
            "content" => [[
                "type" => "text",
                "text" => "Restored scene from snapshot '{$found['name']}' [{$found['id']}] (" . count($restoredObjects) . " objects, " . count($restoredGroups) . " groups)."
            ]]
        ];
    }

    if ($name === 'undo') {
        $ok = popUndoState($undoFile, $sceneFile, $groupsFile);
        if (!$ok) throw new Exception("No undo history available.");
        $currObjs = getSceneObjects($sceneFile);
        return [
            "content" => [[
                "type" => "text",
                "text" => "Reverted to previous state. Scene now has " . count($currObjs) . " objects."
            ]]
        ];
    }

    if ($name === 'list_snapshots') {
        if (count($snapshots) === 0) {
            return ["content" => [["type" => "text", "text" => "No snapshots saved yet. Use 'save_snapshot' to bookmark scene states."]]];
        }
        $lines = [];
        foreach ($snapshots as $s) {
            $lines[] = "- '{$s['name']}' [{$s['id']}] saved at {$s['timestamp']} (" . count($s['objects'] ?? []) . " objects)";
        }
        return ["content" => [["type" => "text", "text" => "Saved Snapshots (" . count($snapshots) . "):\n" . implode("\n", $lines)]]];
    }

    if ($name === 'clear_scene') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $c = count($objects);
        saveSceneObjects($sceneFile, []);
        saveSceneGroups($groupsFile, []);
        return ["content" => [["type" => "text", "text" => "Cleared scene. Removed $c objects."]]];
    }

    if ($name === 'export_scene') {
        $fmt = strtolower(strval($args['format'] ?? 'obj'));
        if ($fmt === 'gltf') {
            $gltf = exportPhpSceneToGltf($objects, $groups);
            $str = json_encode($gltf, JSON_PRETTY_PRINT);
            return ["content" => [["type" => "text", "text" => "Exported 3D Scene to glTF 2.0 (" . count($objects) . " objects):\n\n```json\n" . substr($str, 0, 1500) . "\n```"]]];
        } else {
            $objStr = exportPhpSceneToObj($objects);
            return ["content" => [["type" => "text", "text" => "Exported 3D Scene to Wavefront OBJ (" . count($objects) . " objects):\n\n```obj\n" . substr($objStr, 0, 1500) . "\n```"]]];
        }
    }

    if ($name === 'import_scene') {
        pushUndoState($undoFile, $sceneFile, $groupsFile);
        $rawContent = trim(strval($args['content'] ?? ''));
        if ($rawContent === '') throw new Exception("Missing 'content' parameter");
        $isJson = ($rawContent[0] === '{' || $rawContent[0] === '[');
        $fmt = strtolower(strval($args['format'] ?? ($isJson ? 'gltf' : 'obj')));
        $merge = !isset($args['merge']) || (bool)$args['merge'];

        if (!$merge) {
            $objects = [];
            $groups = [];
        }

        if ($fmt === 'gltf' || $isJson) {
            $gltf = json_decode($rawContent, true);
            if (!is_array($gltf)) throw new Exception("Invalid glTF JSON");
            $imported = [];
            if (!empty($gltf['extras']['objects']) && is_array($gltf['extras']['objects'])) {
                $imported = $gltf['extras']['objects'];
                if (!empty($gltf['extras']['groups']) && is_array($gltf['extras']['groups'])) {
                    $groups = array_merge($groups, $gltf['extras']['groups']);
                }
            } elseif (!empty($gltf['nodes']) && is_array($gltf['nodes'])) {
                foreach ($gltf['nodes'] as $idx => $n) {
                    $ex = $n['extras'] ?? [];
                    $imported[] = [
                        'id' => $ex['id'] ?? ('obj-' . dechex(time()) . '-' . $idx),
                        'name' => $n['name'] ?? ("Node_" . ($idx + 1)),
                        'type' => $ex['type'] ?? 'box',
                        'position' => $n['translation'] ?? ($ex['originalPosition'] ?? [0,1,0]),
                        'rotation' => $ex['originalRotation'] ?? [0,0,0],
                        'scale' => $n['scale'] ?? ($ex['originalScale'] ?? [1,1,1]),
                        'color' => $ex['color'] ?? '#6366f1',
                        'wireframe' => !empty($ex['wireframe']),
                        'roughness' => 0.3,
                        'metalness' => 0.2
                    ];
                }
            }
            $objects = array_merge($objects, $imported);
            saveSceneObjects($sceneFile, $objects);
            saveSceneGroups($groupsFile, $groups);
            return ["content" => [["type" => "text", "text" => "Successfully imported " . count($imported) . " objects from glTF (Total: " . count($objects) . ")."]]];
        } else {
            $res = importPhpObjToScene($rawContent);
            $objects = array_merge($objects, $res['objects']);
            saveSceneObjects($sceneFile, $objects);
            return ["content" => [["type" => "text", "text" => "Successfully imported " . count($res['objects']) . " objects (" . $res['vertexCount'] . " vertices) from OBJ."]]];
        }
    }

    throw new Exception("Tool not found: $name");
}

function handleRpcRequest($req, $toolsList, $sceneFile, $groupsFile, $snapshotsFile, $undoFile) {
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
                    "name" => "mcp-3d-scene-server",
                    "version" => "2.0.0"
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
        if (is_string($args)) {
            $decoded = json_decode($args, true);
            $args = is_array($decoded) ? $decoded : [];
        } elseif (!is_array($args)) {
            $args = [];
        }
        try {
            $result = executeToolCall($toolName, $args, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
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

// REST Endpoints
if (preg_match('#/hello/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $rawInput = json_decode(file_get_contents('php://input'), true);
    $name = $_GET['name'] ?? ($rawInput['name'] ?? '');
    $text = $name !== '' ? "hello, " . htmlspecialchars($name) . "!" : "hello";
    echo json_encode(["message" => $text, "response" => $text]);
    exit;
}

if (preg_match('#/api/scene/add/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $input = json_decode(file_get_contents('php://input'), true);
    if (!is_array($input)) $input = [];
    try {
        $res = executeToolCall('add_object', $input, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
        echo json_encode(["success" => true, "message" => $res['content'][0]['text'] ?? 'Added', "objects" => getSceneObjects($sceneFile), "groups" => getSceneGroups($groupsFile)]);
    } catch (Exception $e) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/modify/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $input = json_decode(file_get_contents('php://input'), true);
    if (!is_array($input)) $input = [];
    try {
        $res = executeToolCall('modify_object', $input, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
        echo json_encode(["success" => true, "message" => $res['content'][0]['text'] ?? 'Updated', "objects" => getSceneObjects($sceneFile)]);
    } catch (Exception $e) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/delete/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $input = json_decode(file_get_contents('php://input'), true);
    if (!is_array($input)) $input = [];
    try {
        $res = executeToolCall('delete_object', $input, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
        echo json_encode(["success" => true, "message" => $res['content'][0]['text'] ?? 'Deleted', "objects" => getSceneObjects($sceneFile), "groups" => getSceneGroups($groupsFile)]);
    } catch (Exception $e) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/batch/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $input = json_decode(file_get_contents('php://input'), true);
    try {
        $res = executeToolCall('batch_add_objects', $input, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
        echo json_encode(["success" => true, "result" => $res, "objects" => getSceneObjects($sceneFile), "groups" => getSceneGroups($groupsFile)]);
    } catch (Exception $e) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/attach/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $input = json_decode(file_get_contents('php://input'), true);
    try {
        $res = executeToolCall('attach_object', $input, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
        echo json_encode(["success" => true, "result" => $res, "objects" => getSceneObjects($sceneFile)]);
    } catch (Exception $e) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/export/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $fmt = strtolower($_GET['format'] ?? 'obj');
    $objs = getSceneObjects($sceneFile);
    $grps = getSceneGroups($groupsFile);
    if ($fmt === 'gltf') {
        $gltf = exportPhpSceneToGltf($objs, $grps);
        if (($_GET['download'] ?? '') === 'true') {
            header('Content-Disposition: attachment; filename="scene.gltf"');
            echo json_encode($gltf, JSON_PRETTY_PRINT);
            exit;
        }
        echo json_encode(["success" => true, "format" => "gltf", "data" => $gltf]);
    } else {
        $objStr = exportPhpSceneToObj($objs);
        if (($_GET['download'] ?? '') === 'true') {
            header('Content-Type: text/plain; charset=utf-8');
            header('Content-Disposition: attachment; filename="scene.obj"');
            echo $objStr;
            exit;
        }
        echo json_encode(["success" => true, "format" => "obj", "data" => $objStr]);
    }
    exit;
}

if (preg_match('#/api/scene/import/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $input = json_decode(file_get_contents('php://input'), true);
    try {
        $res = executeToolCall('import_scene', $input, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
        echo json_encode([
            "success" => true,
            "message" => $res['content'][0]['text'] ?? 'Imported',
            "objects" => getSceneObjects($sceneFile),
            "groups" => getSceneGroups($groupsFile)
        ]);
    } catch (Exception $e) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/render/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    try {
        $angle = $_GET['angle'] ?? 'isometric';
        $w = intval($_GET['width'] ?? 640) ?: 640;
        $h = intval($_GET['height'] ?? 480) ?: 480;
        $render = renderPhpScenePng(getSceneObjects($sceneFile), $angle, $w, $h);
        echo json_encode(array_merge(["success" => true], $render));
    } catch (Throwable $e) {
        http_response_code(500);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/undo/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    try {
        executeToolCall('undo', [], $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
        echo json_encode(["success" => true, "objects" => getSceneObjects($sceneFile), "groups" => getSceneGroups($groupsFile)]);
    } catch (Exception $e) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/snapshot/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $input = json_decode(file_get_contents('php://input'), true);
    if (!is_array($input)) $input = [];
    $action = strtolower(strval($input['action'] ?? 'save'));
    try {
        if ($action === 'restore') {
            $res = executeToolCall('restore_snapshot', $input, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
            echo json_encode([
                "success" => true,
                "message" => $res['content'][0]['text'] ?? 'Snapshot restored',
                "result" => $res,
                "objects" => getSceneObjects($sceneFile),
                "groups" => getSceneGroups($groupsFile),
                "snapshots" => formatPhpSnapshotsSummary(getSnapshots($snapshotsFile))
            ]);
        } elseif ($action === 'delete') {
            $target = strtolower(trim(strval($input['id'] ?? $input['name'] ?? '')));
            $snaps = getSnapshots($snapshotsFile);
            $filtered = [];
            foreach ($snaps as $s) {
                if (strtolower(trim(strval($s['id'] ?? ''))) === $target || strtolower(trim(strval($s['name'] ?? ''))) === $target) {
                    continue;
                }
                $filtered[] = $s;
            }
            saveSnapshots($snapshotsFile, $filtered);
            echo json_encode([
                "success" => true,
                "snapshots" => formatPhpSnapshotsSummary($filtered)
            ]);
        } else {
            $res = executeToolCall('save_snapshot', $input, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
            echo json_encode([
                "success" => true,
                "message" => $res['content'][0]['text'] ?? 'Snapshot saved',
                "result" => $res,
                "snapshots" => formatPhpSnapshotsSummary(getSnapshots($snapshotsFile))
            ]);
        }
    } catch (Exception $e) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
    exit;
}

if (preg_match('#/api/scene/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);
        if (isset($input['objects']) && is_array($input['objects'])) {
            pushUndoState($undoFile, $sceneFile, $groupsFile);
            saveSceneObjects($sceneFile, $input['objects']);
            if (isset($input['groups']) && is_array($input['groups'])) {
                saveSceneGroups($groupsFile, $input['groups']);
            }
        }
    }
    $undoData = file_exists($undoFile) ? json_decode(file_get_contents($undoFile), true) : [];
    echo json_encode([
        "objects" => getSceneObjects($sceneFile),
        "groups" => getSceneGroups($groupsFile),
        "snapshots" => formatPhpSnapshotsSummary(getSnapshots($snapshotsFile)),
        "canUndo" => is_array($undoData) && count($undoData) > 0
    ]);
    exit;
}

if (preg_match('#/api/status/?$#', $uri)) {
    header("Content-Type: application/json; charset=utf-8");
    $objs = getSceneObjects($sceneFile);
    echo json_encode([
        "status" => "online",
        "server" => "php-mcp-server",
        "version" => "2.0.0",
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

// Handle POST (JSON-RPC for Gemini or Claude /messages or /mcp)
if ($method === 'POST') {
    header("Content-Type: application/json; charset=utf-8");
    $raw = file_get_contents('php://input');
    $body = json_decode($raw, true);
    $sessionId = $_GET['sessionId'] ?? ($_GET['session_id'] ?? '');

    $responsePayload = null;

    if (is_array($body) && array_keys($body) === range(0, count($body) - 1)) {
        $responses = [];
        foreach ($body as $singleReq) {
            $resp = handleRpcRequest($singleReq, $toolsList, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
            if ($resp) $responses[] = $resp;
        }
        $responsePayload = $responses;
    } else if (is_array($body)) {
        $responsePayload = handleRpcRequest($body, $toolsList, $sceneFile, $groupsFile, $snapshotsFile, $undoFile);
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
