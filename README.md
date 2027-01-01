# Deigo

Página web para descargar archivos desde enlaces públicos y directos, conservando el formato original.

## Ejecutar con Node.js

Necesitas Node.js 20 o superior:

```bash
npm start
```

Abre `http://localhost:3000`.

## Usar con XAMPP (Windows)

La versión PHP lista para XAMPP está en `xampp-deigo/`. Sigue las instrucciones incluidas en `xampp-deigo/INSTRUCCIONES-XAMPP.txt` y copia esa carpeta a `C:\\xampp\\htdocs\\deigo`.

## Límites

- Acepta enlaces directos HTTP/HTTPS a archivos públicos (audio, video, imágenes, documentos y otros).
- Descarga en el formato original; no convierte entre formatos.
- No descarga publicaciones de YouTube, TikTok, Spotify u otras plataformas. Si pegas esos enlaces, la página muestra instrucciones para usar las opciones oficiales.
- Descarga solo contenido que tengas derecho a guardar; límite 250 MB.
- No necesita API keys ni tokens.
