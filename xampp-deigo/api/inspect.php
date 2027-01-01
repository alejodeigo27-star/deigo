<?php
require_once __DIR__ . '/common.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') deigo_json_error('Método no permitido.', 405);
$url = $_GET['url'] ?? '';
if (!is_string($url) || $url === '') deigo_json_error('Pega el enlace directo del archivo.');
try {
    $meta = deigo_file_meta($url);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode(['name' => $meta['name'], 'type' => $meta['type'], 'size' => $meta['size']], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
} catch (Throwable $error) {
    deigo_json_error($error->getMessage());
}
