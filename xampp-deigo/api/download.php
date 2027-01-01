<?php
require_once __DIR__ . '/common.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') deigo_json_error('Método no permitido.', 405);
$url = $_GET['url'] ?? '';
if (!is_string($url) || $url === '') deigo_json_error('Falta el enlace del archivo.');
try {
    deigo_download($url);
} catch (Throwable $error) {
    deigo_json_error($error->getMessage());
}
