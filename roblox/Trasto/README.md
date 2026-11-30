# Plugin Trasto para Roblox Studio

## Instalar
1. En Studio, crea un `Script` en `ServerStorage` y pega el contenido de `Trasto.plugin.lua`.
2. Clic derecho sobre el script → **Save as Local Plugin**.
3. Abre **Trasto** en la pestaña *Plugins*.

## Usar
1. **Elegir archivo** y selecciona el `.json` descargado de la web (no hay que pegar texto).
2. Marca qué construir y pulsa **Construir**.
3. **Ir a la zona construida** mueve la cámara.

- Importar otro archivo agrega solo lo que falta. **Reconstruir** reemplaza lo incluido en el archivo.
- Un lugar usa una sola escala.
- **Cancelar** detiene entre celdas; lo terminado se conserva.
- Para borrar una zona por completo hay que eliminar su carpeta **y** el Terrain.
- A 0,28 m/stud el mundo está a escala del avatar. Activa `StreamingEnabled` en lugares grandes.

Los paquetes de la versión 1 no son compatibles: vuelve a exportarlos desde la web.

Pruebas sin Studio: `npm run test:plugin` (API simulada; no sustituye una prueba en Studio).
