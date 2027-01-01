import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MAX_BYTES = 250 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const MIME_BY_EXTENSION = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.csv': 'text/csv', '.txt': 'text/plain', '.json': 'application/json', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

function isPublicIPv4(address) {
  if (net.isIP(address) !== 4) return false;
  const p = address.split('.').map(Number);
  const [a, b, c] = p;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function normaliseUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 4096) throw new Error('El enlace es demasiado largo o no es válido.');
  let url;
  try { url = new URL(raw); } catch { throw new Error('El enlace no parece una URL válida.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Solo se aceptan enlaces HTTP o HTTPS.');
  if ((url.protocol === 'http:' && url.port && url.port !== '80') || (url.protocol === 'https:' && url.port && url.port !== '443')) {
    throw new Error('Por seguridad, solo se permiten los puertos web estándar.');
  }
  if (url.username || url.password) throw new Error('No se aceptan enlaces que contengan credenciales.');
  if (!url.hostname || url.hostname.length > 253) throw new Error('El enlace no contiene un dominio válido.');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Ese dominio no está disponible para descargas públicas.');
  }
  if (net.isIP(host) === 6) throw new Error('Por seguridad, usa un dominio público con IPv4.');
  if (net.isIP(host) === 4 && !isPublicIPv4(host)) throw new Error('No se permiten direcciones de red privada o local.');
  url.hash = '';
  return url;
}

async function resolvePublicIPv4(host) {
  if (net.isIP(host) === 4) {
    if (!isPublicIPv4(host)) throw new Error('No se permiten direcciones de red privada o local.');
    return host;
  }
  let records;
  try { records = await dns.lookup(host, { all: true, verbatim: true }); }
  catch { throw new Error('No pudimos encontrar ese dominio. Revisa el enlace.'); }
  if (!records.length || records.some((record) => !isPublicIPv4(record.address))) {
    throw new Error('El dominio no resuelve a una dirección pública segura.');
  }
  return records[0].address;
}

function oneRequest(url, method, headers = {}) {
  return new Promise(async (resolve, reject) => {
    let address;
    try { address = await resolvePublicIPv4(url.hostname); }
    catch (error) { reject(error); return; }
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      method,
      path: `${url.pathname}${url.search}`,
      headers: { 'User-Agent': 'Deigo/1.0 (direct-file-fetcher)', Accept: '*/*', ...headers },
      lookup: (_hostname, options, callback) => {
        if (options?.all) callback(null, [{ address, family: 4 }]);
        else callback(null, address, 4);
      },
      timeout: 15000,
    }, resolve);
    request.on('timeout', () => request.destroy(new Error('El servidor tardó demasiado en responder.')));
    request.on('error', reject);
    request.end();
  });
}

async function requestFollowingRedirects(raw, method, headers = {}, remaining = MAX_REDIRECTS) {
  const url = normaliseUrl(raw);
  const response = await oneRequest(url, method, headers);
  if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
    const location = response.headers.location;
    response.resume();
    if (!location) throw new Error('El servidor respondió con una redirección inválida.');
    if (remaining <= 0) throw new Error('El enlace tiene demasiadas redirecciones.');
    const next = new URL(location, url).href;
    return requestFollowingRedirects(next, method === 'HEAD' && response.statusCode === 303 ? 'GET' : method, headers, remaining - 1);
  }
  response.deigoUrl = url.href;
  return response;
}

function safeFileName(name) {
  const cleaned = String(name || 'descarga')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 180);
  return cleaned || 'descarga';
}
function getFileName(response, url) {
  const disposition = response.headers['content-disposition'] || '';
  const star = disposition.match(/filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i);
  const plain = disposition.match(/filename\s*=\s*"?([^";]+)"?/i);
  let name = star?.[1]?.trim().replace(/^"|"$/g, '') || plain?.[1]?.trim();
  if (name) {
    try { name = decodeURIComponent(name); } catch { /* retain original */ }
  } else {
    name = path.posix.basename(decodeURIComponent(url.pathname)) || 'descarga';
  }
  return safeFileName(name);
}
function parseLength(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}
function verifyFileResponse(response, name) {
  const type = String(response.headers['content-type'] || MIME_BY_EXTENSION[path.extname(name).toLowerCase()] || '').split(';')[0].trim().toLowerCase();
  if (!type || type === 'text/html' || type === 'application/xhtml+xml' || type === 'application/json' || type.endsWith('+json')) {
    throw new Error('Ese enlace parece ser una página web, no un archivo directo.');
  }
  if (type.startsWith('text/') && !['text/plain', 'text/csv', 'text/markdown', 'text/xml'].includes(type)) {
    throw new Error('El enlace no parece apuntar a un archivo descargable.');
  }
  const size = parseLength(response.headers['content-length']);
  if (size !== null && size > MAX_BYTES) throw new Error('El archivo supera el límite de 250 MB.');
  return { type: type || MIME_BY_EXTENSION[path.extname(name).toLowerCase()] || 'application/octet-stream', size };
}
function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(body);
}

async function inspect(raw) {
  let response = await requestFollowingRedirects(raw, 'HEAD');
  if (response.statusCode === 405 || response.statusCode === 501) {
    response.resume();
    response = await requestFollowingRedirects(raw, 'GET', { Range: 'bytes=0-0' });
  }
  if (response.statusCode < 200 || response.statusCode >= 300) {
    response.resume();
    throw new Error(`El servidor del archivo respondió con el estado ${response.statusCode}.`);
  }
  const effective = normaliseUrl(response.deigoUrl || raw);
  const name = getFileName(response, effective);
  let size = parseLength(response.headers['content-length']);
  const range = String(response.headers['content-range'] || '').match(/\/(\d+)$/);
  if (range) size = Number(range[1]);
  const type = String(response.headers['content-type'] || MIME_BY_EXTENSION[path.extname(name).toLowerCase()] || '').split(';')[0].trim().toLowerCase();
  if (!type || type === 'text/html' || type === 'application/xhtml+xml' || type === 'application/json' || type.endsWith('+json')) {
    response.resume();
    throw new Error('Ese enlace parece ser una página web, no un archivo directo.');
  }
  if (size !== null && size > MAX_BYTES) {
    response.resume();
    throw new Error('El archivo supera el límite de 250 MB.');
  }
  response.resume();
  return { name, type, size };
}

async function download(raw, response) {
  const upstream = await requestFollowingRedirects(raw, 'GET');
  if (upstream.statusCode < 200 || upstream.statusCode >= 300) {
    upstream.resume();
    throw new Error(`El servidor del archivo respondió con el estado ${upstream.statusCode}.`);
  }
  const effective = normaliseUrl(upstream.deigoUrl || raw);
  const name = getFileName(upstream, effective);
  let info;
  try { info = verifyFileResponse(upstream, name); }
  catch (error) { upstream.resume(); throw error; }
  const downloadHeaders = {
    'Content-Type': info.type,
    'Content-Disposition': `attachment; filename="${name.replace(/["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  if (info.size !== null) downloadHeaders['Content-Length'] = info.size;
  response.writeHead(200, downloadHeaders);
  let received = 0;
  upstream.on('data', (chunk) => {
    received += chunk.length;
    if (received > MAX_BYTES) {
      upstream.destroy(new Error('El archivo supera el límite de 250 MB.'));
      response.destroy();
    }
  });
  upstream.on('error', () => response.destroy());
  upstream.pipe(response);
}

const MIME_TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveStatic(request, response) {
  const pathname = new URL(request.url, 'http://local').pathname;
  const packageName = { '/Linkora-XAMPP.zip': 'Linkora-XAMPP.zip', '/Deigo-XAMPP.zip': 'Deigo-XAMPP.zip' }[pathname];
  if (packageName) {
    const archive = path.join(ROOT, packageName);
    import('node:fs').then(({ createReadStream, statSync }) => {
      try {
        const size = statSync(archive).size;
        response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': size, 'Content-Disposition': `attachment; filename="${packageName}"`, 'Cache-Control': 'no-store' });
        createReadStream(archive).pipe(response);
      } catch {
        response.writeHead(404); response.end('Archivo no encontrado');
      }
    });
    return;
  }
  const requested = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(ROOT, requested);
  if (!file.startsWith(`${ROOT}${path.sep}`) && file !== path.join(ROOT, 'index.html')) {
    response.writeHead(403); response.end('Forbidden'); return;
  }
  const extension = path.extname(file).toLowerCase();
  if (!['.html', '.css', '.js', '.svg', '.ico'].includes(extension)) {
    response.writeHead(404); response.end('Not found'); return;
  }
  import('node:fs').then(({ createReadStream }) => {
    const stream = createReadStream(file);
    stream.on('error', () => { response.writeHead(404); response.end('Not found'); });
    response.writeHead(200, { 'Content-Type': MIME_TYPES[extension] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
    stream.pipe(response);
  });
}

const server = http.createServer(async (request, response) => {
  const origin = request.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== request.headers.host) {
        response.writeHead(403); response.end('Forbidden'); return;
      }
    } catch {
      response.writeHead(403); response.end('Forbidden'); return;
    }
  }
  if (request.method === 'GET' && request.url.startsWith('/api/inspect')) {
    try {
      const url = new URL(request.url, `http://${request.headers.host}`).searchParams.get('url');
      if (!url) throw new Error('Pega el enlace directo del archivo.');
      const result = await inspect(url);
      sendJson(response, 200, result);
    } catch (error) { sendJson(response, 400, { error: error.message || 'No se pudo comprobar el enlace.' }); }
    return;
  }
  if (request.method === 'GET' && request.url.startsWith('/api/download')) {
    try {
      const url = new URL(request.url, `http://${request.headers.host}`).searchParams.get('url');
      if (!url) throw new Error('Falta el enlace del archivo.');
      await download(url, response);
    } catch (error) {
      if (!response.headersSent) sendJson(response, 400, { error: error.message || 'No se pudo descargar el archivo.' });
      else response.destroy();
    }
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }); response.end(); return;
  }
  serveStatic(request, response);
});

server.listen(PORT, '0.0.0.0', () => console.log(`Deigo listo en http://0.0.0.0:${PORT}`));
