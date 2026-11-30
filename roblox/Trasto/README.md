# Plugin Trasto para Roblox Studio

## Instalación local (Windows)

1. Descarga `Trasto.plugin.lua` desde este repositorio.
2. Abre la carpeta de plugins de Roblox Studio: `%LOCALAPPDATA%\Roblox\Plugins`.
3. Copia allí el archivo y conserva la extensión `.plugin.lua`.
4. Cierra y vuelve a abrir Roblox Studio.
5. En la barra superior aparecerá la barra de herramientas **Trasto**. Pulsa el botón para abrir la ventana acoplable.

## Flujo de importación

1. Abre la web de Trasto y prepara el mapa.
2. Pulsa **Exportar a Roblox**. Se descargará `trasto-bogota.roblox.json`.
3. Abre el JSON con un editor de texto y copia su contenido completo.
4. En Roblox Studio, abre Trasto y pega el contenido en el cuadro de texto.
5. Pulsa **IMPORTAR EN WORKSPACE**.
6. Los elementos quedarán organizados en `Workspace/Trasto_Import`, con una carpeta por elemento.

## Qué importa esta versión

- **Rutas:** segmentos 3D siguiendo la geometría de `shapes.txt`.
- **Paraderos:** puntos esféricos con color de la ruta.
- **Polígonos:** contornos formados por segmentos.

El origen geográfico del paquete se convierte a un sistema local. La escala inicial es 1 metro = 1 stud. Cada elemento conserva un ID estable; al reimportarlo se reemplaza su carpeta anterior en lugar de duplicarse.

## Límites conocidos

- Esta primera versión no triangula ni rellena polígonos.
- Todavía no crea edificios, calles, andenes ni zonas verdes desde OSM.
- La comunicación se hace mediante archivo JSON y pegado; todavía no existe sincronización directa web↔plugin.
- Para importar rutas se necesita que el GTFS estático oficial esté disponible y que la geometría exista en `shapes.txt`.
- Importar geometría extensa puede crear muchos Parts. Prueba primero con una ruta pequeña y guarda una copia del lugar.

