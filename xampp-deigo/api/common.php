<?php
// API backend for Deigo on a local Apache/PHP installation (XAMPP).
const DEIGO_MAX_BYTES = 262144000; // 250 MiB
const DEIGO_MAX_REDIRECTS = 5;

function deigo_json_error(string $message, int $status = 400): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode(['error' => $message], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function deigo_public_ipv4(string $ip): bool {
    if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) return false;
    return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
}

function deigo_url_parts(string $raw): array {
    if (strlen($raw) > 4096) throw new RuntimeException('El enlace es demasiado largo.');
    $parts = parse_url($raw);
    if ($parts === false || empty($parts['scheme']) || empty($parts['host'])) {
        throw new RuntimeException('Pega una URL completa y válida.');
    }
    $scheme = strtolower($parts['scheme']);
    if (!in_array($scheme, ['http', 'https'], true)) throw new RuntimeException('Solo se aceptan enlaces HTTP o HTTPS.');
    if (isset($parts['user']) || isset($parts['pass'])) throw new RuntimeException('No se aceptan enlaces que contengan credenciales.');
    $host = strtolower(rtrim($parts['host'], '.'));
    $port = $parts['port'] ?? ($scheme === 'https' ? 443 : 80);
    if (($scheme === 'http' && $port !== 80) || ($scheme === 'https' && $port !== 443)) {
        throw new RuntimeException('Por seguridad, solo se permiten los puertos web estándar.');
    }
    if ($host === 'localhost' || str_ends_with($host, '.localhost') || str_ends_with($host, '.local') || str_ends_with($host, '.internal')) {
        throw new RuntimeException('Ese dominio no está disponible para descargas públicas.');
    }
    if (filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) throw new RuntimeException('Por seguridad, usa un dominio público con IPv4.');

    if (filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
        if (!deigo_public_ipv4($host)) throw new RuntimeException('No se permiten direcciones de red privada o local.');
        $ip = $host;
    } else {
        $records = @dns_get_record($host, DNS_A);
        $ips = [];
        foreach (($records ?: []) as $record) {
            if (!empty($record['ip'])) $ips[] = $record['ip'];
        }
        if (!$ips) {
            $fallback = @gethostbynamel($host);
            if (is_array($fallback)) $ips = $fallback;
        }
        if (!$ips) throw new RuntimeException('No pudimos encontrar ese dominio. Revisa el enlace.');
        foreach ($ips as $candidate) {
            if (!deigo_public_ipv4($candidate)) throw new RuntimeException('El dominio no resuelve a una dirección pública segura.');
        }
        $ip = $ips[0];
    }

    $path = $parts['path'] ?? '/';
    if ($path === '') $path = '/';
    $url = $scheme . '://' . $host . (($scheme === 'https' && $port !== 443) || ($scheme === 'http' && $port !== 80) ? ':' . $port : '') . $path;
    if (isset($parts['query'])) $url .= '?' . $parts['query'];
    return ['url' => $url, 'scheme' => $scheme, 'host' => $host, 'port' => $port, 'ip' => $ip];
}

function deigo_resolve_location(string $base, string $location): string {
    $location = trim($location);
    if ($location === '') throw new RuntimeException('El servidor respondió con una redirección inválida.');
    if (preg_match('/^https?:\/\//i', $location)) return $location;
    $baseParts = parse_url($base);
    if (!$baseParts || empty($baseParts['scheme']) || empty($baseParts['host'])) throw new RuntimeException('No se pudo seguir la redirección.');
    $origin = $baseParts['scheme'] . '://' . $baseParts['host'];
    if (isset($baseParts['port'])) $origin .= ':' . $baseParts['port'];
    if (str_starts_with($location, '//')) return $baseParts['scheme'] . ':' . $location;
    if (str_starts_with($location, '/')) return $origin . $location;
    $basePath = $baseParts['path'] ?? '/';
    $directory = substr($basePath, 0, strrpos($basePath, '/') + 1);
    $combined = $directory . $location;
    $segments = [];
    foreach (explode('/', $combined) as $segment) {
        if ($segment === '' || $segment === '.') continue;
        if ($segment === '..') { array_pop($segments); continue; }
        $segments[] = $segment;
    }
    $resolved = $origin . '/' . implode('/', $segments);
    if (isset($baseParts['query']) && !str_contains($location, '?')) $resolved .= '?' . $baseParts['query'];
    return $resolved;
}

function deigo_curl_once(string $url, string $method = 'HEAD', bool $rangeProbe = false): array {
    if (!function_exists('curl_init')) throw new RuntimeException('XAMPP necesita tener activada la extensión cURL de PHP.');
    $parts = deigo_url_parts($url);
    $headers = [];
    $ch = curl_init($parts['url']);
    if (!$ch) throw new RuntimeException('No se pudo preparar la solicitud.');
    $options = [
        CURLOPT_RETURNTRANSFER => $method === 'HEAD',
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_MAXREDIRS => 0,
        CURLOPT_CONNECTTIMEOUT => 12,
        CURLOPT_TIMEOUT => 25,
        CURLOPT_USERAGENT => 'Deigo-XAMPP/1.0',
        CURLOPT_HTTPHEADER => ['Accept: */*'],
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_RESOLVE => [$parts['host'] . ':' . $parts['port'] . ':' . $parts['ip']],
        CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$headers): int {
            $length = strlen($line);
            if (preg_match('/^HTTP\//i', $line)) $headers = [];
            $separator = strpos($line, ':');
            if ($separator !== false) {
                $key = strtolower(trim(substr($line, 0, $separator)));
                $value = trim(substr($line, $separator + 1));
                if (isset($headers[$key])) $headers[$key] .= ', ' . $value;
                else $headers[$key] = $value;
            }
            return $length;
        },
    ];
    if ($method === 'HEAD') {
        $options[CURLOPT_NOBODY] = true;
    } else {
        $options[CURLOPT_NOBODY] = false;
        $options[CURLOPT_RANGE] = $rangeProbe ? '0-0' : '';
        $probeBytes = 0;
        $options[CURLOPT_WRITEFUNCTION] = static function ($curl, string $data) use (&$probeBytes, $rangeProbe): int {
            $probeBytes += strlen($data);
            if ($rangeProbe && $probeBytes > 1048576) return 0;
            return strlen($data);
        };
    }
    curl_setopt_array($ch, $options);
    $result = curl_exec($ch);
    $error = curl_error($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($result === false) throw new RuntimeException($error !== '' ? 'No se pudo conectar con el archivo: ' . $error : 'No se pudo conectar con el archivo.');
    return ['status' => $status, 'headers' => $headers, 'parts' => $parts];
}

function deigo_file_meta(string $raw): array {
    $current = $raw;
    for ($attempt = 0; $attempt <= DEIGO_MAX_REDIRECTS; $attempt++) {
        $result = deigo_curl_once($current, 'HEAD');
        if (in_array($result['status'], [405, 501], true)) {
            $result = deigo_curl_once($current, 'GET', true);
        }
        if (in_array($result['status'], [301, 302, 303, 307, 308], true)) {
            if ($attempt === DEIGO_MAX_REDIRECTS) throw new RuntimeException('El enlace tiene demasiadas redirecciones.');
            $current = deigo_resolve_location($result['parts']['url'], $result['headers']['location'] ?? '');
            continue;
        }
        if ($result['status'] < 200 || $result['status'] >= 300) {
            throw new RuntimeException('El servidor del archivo respondió con el estado ' . $result['status'] . '.');
        }
        $headers = $result['headers'];
        $name = deigo_filename($headers, $result['parts']['url']);
        $typeHeader = $headers['content-type'] ?? deigo_guess_type($name);
        $type = strtolower(trim(explode(';', $typeHeader)[0]));
        if ($type === '' || $type === 'text/html' || $type === 'application/xhtml+xml' || $type === 'application/json' || str_ends_with($type, '+json')) {
            throw new RuntimeException('Ese enlace parece ser una página web, no un archivo directo.');
        }
        if (str_starts_with($type, 'text/') && !in_array($type, ['text/plain', 'text/csv', 'text/markdown', 'text/xml'], true)) {
            throw new RuntimeException('El enlace no parece apuntar a un archivo descargable.');
        }
        $size = null;
        if (isset($headers['content-range']) && preg_match('/\/(\d+)$/', $headers['content-range'], $matches)) $size = (int)$matches[1];
        elseif (isset($headers['content-length']) && ctype_digit($headers['content-length'])) $size = (int)$headers['content-length'];
        if ($size !== null && $size > DEIGO_MAX_BYTES) throw new RuntimeException('El archivo supera el límite de 250 MB.');
        return ['url' => $result['parts']['url'], 'headers' => $headers, 'name' => $name, 'type' => $type ?: 'application/octet-stream', 'size' => $size];
    }
    throw new RuntimeException('No se pudo comprobar el enlace.');
}

function deigo_guess_type(string $name): string {
    $types = [
        'mp3' => 'audio/mpeg', 'wav' => 'audio/wav', 'm4a' => 'audio/mp4', 'aac' => 'audio/aac', 'ogg' => 'audio/ogg', 'flac' => 'audio/flac',
        'mp4' => 'video/mp4', 'webm' => 'video/webm', 'mov' => 'video/quicktime', 'mkv' => 'video/x-matroska',
        'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'gif' => 'image/gif', 'webp' => 'image/webp', 'svg' => 'image/svg+xml',
        'pdf' => 'application/pdf', 'zip' => 'application/zip', 'txt' => 'text/plain', 'csv' => 'text/csv', 'json' => 'application/json', 'doc' => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ];
    $extension = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    return $types[$extension] ?? '';
}

function deigo_filename(array $headers, string $url): string {
    $name = '';
    $disposition = $headers['content-disposition'] ?? '';
    if (preg_match("/filename\\*\\s*=\\s*(?:UTF-8'')?([^;]+)/i", $disposition, $match)) {
        $name = rawurldecode(trim($match[1], " \t\"'"));
    } elseif (preg_match('/filename\s*=\s*"?([^";]+)"?/i', $disposition, $match)) {
        $name = trim($match[1]);
    }
    if ($name === '') {
        $path = parse_url($url, PHP_URL_PATH) ?: '';
        $name = rawurldecode(basename($path)) ?: 'descarga';
    }
    $name = preg_replace('/[\\\\\/:*?"<>|\x00-\x1F\x7F]/u', '_', $name) ?? 'descarga';
    $name = trim(substr($name, 0, 180), " .\t\n\r\0\x0B");
    return $name !== '' ? $name : 'descarga';
}

function deigo_download(string $raw): void {
    $meta = deigo_file_meta($raw);
    $tmp = tempnam(sys_get_temp_dir(), 'deigo_');
    if ($tmp === false) throw new RuntimeException('No se pudo preparar la descarga temporal.');
    $file = fopen($tmp, 'wb');
    if ($file === false) { @unlink($tmp); throw new RuntimeException('No se pudo escribir el archivo temporal.'); }
    $parts = deigo_url_parts($meta['url']);
    $downloadHeaders = [];
    $received = 0;
    $ch = curl_init($parts['url']);
    $options = [
        CURLOPT_RETURNTRANSFER => false,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 12,
        CURLOPT_TIMEOUT => 300,
        CURLOPT_USERAGENT => 'Deigo-XAMPP/1.0',
        CURLOPT_HTTPHEADER => ['Accept: */*'],
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_RESOLVE => [$parts['host'] . ':' . $parts['port'] . ':' . $parts['ip']],
        CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$downloadHeaders): int {
            $length = strlen($line);
            if (preg_match('/^HTTP\//i', $line)) $downloadHeaders = [];
            $separator = strpos($line, ':');
            if ($separator !== false) {
                $key = strtolower(trim(substr($line, 0, $separator)));
                $value = trim(substr($line, $separator + 1));
                $downloadHeaders[$key] = isset($downloadHeaders[$key]) ? $downloadHeaders[$key] . ', ' . $value : $value;
            }
            return $length;
        },
        CURLOPT_WRITEFUNCTION => static function ($curl, string $data) use ($file, &$received): int {
            $received += strlen($data);
            if ($received > DEIGO_MAX_BYTES) return 0;
            return fwrite($file, $data);
        },
    ];
    curl_setopt_array($ch, $options);
    $ok = curl_exec($ch);
    $error = curl_error($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    fclose($file);
    if ($ok === false || $status < 200 || $status >= 300) {
        @unlink($tmp);
        throw new RuntimeException($received > DEIGO_MAX_BYTES ? 'El archivo supera el límite de 250 MB.' : ($error ?: 'No se pudo descargar el archivo (HTTP ' . $status . ').'));
    }
    $actualType = strtolower(trim(explode(';', $downloadHeaders['content-type'] ?? $meta['type'])[0]));
    if ($actualType === '' || $actualType === 'text/html' || $actualType === 'application/xhtml+xml' || $actualType === 'application/json' || str_ends_with($actualType, '+json')) {
        @unlink($tmp);
        throw new RuntimeException('El enlace no entregó un archivo descargable.');
    }
    $size = filesize($tmp);
    $name = deigo_filename($downloadHeaders ?: $meta['headers'], $meta['url']);
    $asciiName = preg_replace('/[^A-Za-z0-9._-]/', '_', $name) ?: 'descarga';
    if (ob_get_level()) { while (ob_get_level()) ob_end_clean(); }
    set_time_limit(0);
    header('Content-Type: ' . ($actualType ?: $meta['type']));
    header('Content-Disposition: attachment; filename="' . $asciiName . '"; filename*=UTF-8' . chr(39) . chr(39) . rawurlencode($name));
    header('Content-Length: ' . $size);
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    readfile($tmp);
    @unlink($tmp);
    exit;
}
