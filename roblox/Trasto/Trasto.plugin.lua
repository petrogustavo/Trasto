--!strict
-- Trasto Studio Plugin: importador de ciudad desde paquetes trasto-roblox v1.
-- Los datos OSM conservan sus etiquetas y distinguen alturas medidas de estimadas.

local HttpService = game:GetService("HttpService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")

local toolbar = plugin:CreateToolbar("Trasto")
local openButton = toolbar:CreateButton("TrastoImporter", "Abrir importador de proyectos Trasto", "")
openButton.ClickableWhenViewportHidden = true
local widgetInfo = DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Right, false, false, 410, 560, 330, 380)
local widget = plugin:CreateDockWidgetPluginGuiAsync("TrastoImporterWidget", widgetInfo)
widget.Title = "Trasto · Constructor urbano"

local root = Instance.new("Frame")
root.Name = "Root"; root.Size = UDim2.fromScale(1, 1); root.BackgroundColor3 = Color3.fromRGB(17, 24, 31); root.BorderSizePixel = 0; root.Parent = widget
local padding = Instance.new("UIPadding")
padding.PaddingTop = UDim.new(0, 13); padding.PaddingBottom = UDim.new(0, 13); padding.PaddingLeft = UDim.new(0, 13); padding.PaddingRight = UDim.new(0, 13); padding.Parent = root
local layout = Instance.new("UIListLayout"); layout.Padding = UDim.new(0, 8); layout.SortOrder = Enum.SortOrder.LayoutOrder; layout.Parent = root

local function label(text: string, order: number, height: number, color: Color3, font: Enum.Font, size: number): TextLabel
 local item = Instance.new("TextLabel"); item.LayoutOrder = order; item.Size = UDim2.new(1, 0, 0, height); item.BackgroundTransparency = 1; item.Text = text; item.TextColor3 = color; item.Font = font; item.TextSize = size; item.TextXAlignment = Enum.TextXAlignment.Left; item.TextWrapped = true; item.Parent = root; return item
end
label("TRASTO  /  CITY BUILDER", 1, 20, Color3.fromRGB(184, 237, 104), Enum.Font.GothamBold, 11)
label("Calles · andenes · edificios · zonas verdes · agua · SITP · polígonos", 2, 34, Color3.fromRGB(207, 218, 226), Enum.Font.Gotham, 11)

local scaleBox = Instance.new("TextBox")
scaleBox.LayoutOrder = 3; scaleBox.Size = UDim2.new(1, 0, 0, 30); scaleBox.BackgroundColor3 = Color3.fromRGB(10, 16, 22); scaleBox.TextColor3 = Color3.fromRGB(229, 237, 242); scaleBox.PlaceholderText = "Metros por stud (1 = escala real)"; scaleBox.Text = "1"; scaleBox.ClearTextOnFocus = false; scaleBox.Font = Enum.Font.Code; scaleBox.TextSize = 12; scaleBox.Parent = root
local input = Instance.new("TextBox")
input.Name = "PackageJson"; input.LayoutOrder = 4; input.Size = UDim2.new(1, 0, 1, -205); input.BackgroundColor3 = Color3.fromRGB(10, 16, 22); input.BorderColor3 = Color3.fromRGB(54, 72, 84); input.TextColor3 = Color3.fromRGB(229, 237, 242); input.PlaceholderColor3 = Color3.fromRGB(126, 143, 155); input.PlaceholderText = "Pega el contenido de trasto-bogota.roblox.json"; input.Text = ""; input.ClearTextOnFocus = false; input.MultiLine = true; input.TextWrapped = false; input.TextXAlignment = Enum.TextXAlignment.Left; input.TextYAlignment = Enum.TextYAlignment.Top; input.Font = Enum.Font.Code; input.TextSize = 11; input.Parent = root
local importButton = Instance.new("TextButton")
importButton.Name = "ImportButton"; importButton.LayoutOrder = 5; importButton.Size = UDim2.new(1, 0, 0, 38); importButton.BackgroundColor3 = Color3.fromRGB(184, 237, 104); importButton.TextColor3 = Color3.fromRGB(21, 31, 18); importButton.Font = Enum.Font.GothamBold; importButton.TextSize = 12; importButton.Text = "CONSTRUIR EN WORKSPACE"; importButton.Parent = root
local status = label("Esperando un paquete Trasto.", 6, 48, Color3.fromRGB(153, 169, 180), Enum.Font.Gotham, 10); status.Name = "Status"

local function safeName(value: string): string
 local cleaned = string.gsub(value, "[^%w_%- ]", ""); cleaned = string.gsub(cleaned, "%s+", "_"); if cleaned == "" then return "Elemento" end; return string.sub(cleaned, 1, 70)
end
local function colorFromHex(value: any): Color3
 if typeof(value) ~= "string" then return Color3.fromRGB(184, 237, 104) end
 local hex = string.gsub(value, "#", ""); if #hex ~= 6 or not string.match(hex, "^[%x]+$") then return Color3.fromRGB(184, 237, 104) end
 return Color3.fromRGB(tonumber(string.sub(hex, 1, 2), 16) or 184, tonumber(string.sub(hex, 3, 4), 16) or 237, tonumber(string.sub(hex, 5, 6), 16) or 104)
end
local function toWorld(coordinate: any, origin: any, metersPerStud: number): Vector3?
 if typeof(coordinate) ~= "table" or typeof(origin) ~= "table" then return nil end
 local lon, lat = tonumber(coordinate[1]), tonumber(coordinate[2]); local originLon, originLat = tonumber(origin[1]), tonumber(origin[2])
 if not lon or not lat or not originLon or not originLat then return nil end
 local latRad = math.rad(originLat); local east = (lon - originLon) * 111320 * math.cos(latRad); local north = (lat - originLat) * 110540
 return Vector3.new(east / metersPerStud, 0, -north / metersPerStud)
end
local function makeSegment(parent: Instance, a: Vector3, b: Vector3, color: Color3, width: number, thickness: number, name: string, material: Enum.Material?)
 local delta = b - a; local length = delta.Magnitude; if length < 0.05 then return end
 local part = Instance.new("Part"); part.Name = name; part.Anchored = true; part.CanCollide = true; part.Material = material or Enum.Material.SmoothPlastic; part.Color = color
 part.Size = Vector3.new(math.max(0.15, width), math.max(0.08, thickness), length); part.CFrame = CFrame.lookAt((a + b) / 2, b); part.TopSurface = Enum.SurfaceType.Smooth; part.BottomSurface = Enum.SurfaceType.Smooth; part.Parent = parent
end
local function makeWall(parent: Instance, a: Vector3, b: Vector3, height: number, color: Color3, name: string)
 local bottomA, bottomB = a, b; local topA, topB = a + Vector3.new(0, height, 0), b + Vector3.new(0, height, 0)
 local delta = topB - bottomA; local length = Vector3.new(delta.X, 0, delta.Z).Magnitude; if length < 0.05 then return end
 local part = Instance.new("Part"); part.Name = name; part.Anchored = true; part.CanCollide = true; part.Material = Enum.Material.Concrete; part.Color = color
 part.Size = Vector3.new(0.35, height, length); part.CFrame = CFrame.lookAt((bottomA + topB) / 2, Vector3.new(topB.X, (bottomA.Y + topB.Y) / 2, topB.Z)); part.Parent = parent
end
local function makePoint(parent: Instance, position: Vector3, color: Color3, name: string, diameter: number)
 local part = Instance.new("Part"); part.Name = name; part.Shape = Enum.PartType.Ball; part.Anchored = true; part.CanCollide = false; part.Material = Enum.Material.Neon; part.Color = color; part.Size = Vector3.new(diameter, diameter, diameter); part.Position = position + Vector3.new(0, diameter / 2, 0); part.Parent = parent
end
local categories = {
 route = "01_Rutas_GTFS", stop = "02_Paraderos_GTFS", road = "03_Calles", sidewalk = "04_Andenes_y_ciclorutas",
 building = "05_Edificios", green = "06_Zonas_verdes", water = "07_Agua", polygon = "08_Poligonos",
}
local MAX_PARTS = 25000
local MAX_COORDINATES_PER_FEATURE = 2500
local function importPackage(data: any, scaleOverride: number): (number, number, number)
 assert(typeof(data) == "table" and data.format == "trasto-roblox", "Formato no reconocido. Exporta el proyecto desde Trasto.")
 assert(data.version == 1 and typeof(data.features) == "table", "Versión o lista de elementos no compatible.")
 local origin = data.origin; assert(typeof(origin) == "table", "El paquete no define origen geográfico.")
 local metersPerStud = scaleOverride > 0 and scaleOverride or 1
 local rootFolder = workspace:FindFirstChild("Trasto_Import") or Instance.new("Folder")
 rootFolder.Name = "Trasto_Import"; rootFolder.Parent = workspace
 local categoryFolders = {}
 for _, categoryName in pairs(categories) do
  local folder = rootFolder:FindFirstChild(categoryName) or Instance.new("Folder"); folder.Name = categoryName; folder.Parent = rootFolder; categoryFolders[categoryName] = folder
 end
 local imported, skipped, parts = 0, 0, 0
 ChangeHistoryService:SetWaypoint("Antes de construir Trasto")
 for index, feature in ipairs(data.features) do
  if parts >= MAX_PARTS then skipped += #data.features - index + 1; break end
  if typeof(feature) ~= "table" or typeof(feature.id) ~= "string" then skipped += 1; continue end
  local kind = tostring(feature.type or "unknown"); local category = categories[kind]
  if not category then skipped += 1; continue end
  local target = categoryFolders[category]; local stableName = safeName(feature.id)
  local existing = target:FindFirstChild(stableName); if existing then existing:Destroy() end
  local folder = Instance.new("Folder"); folder.Name = stableName; folder:SetAttribute("TrastoId", feature.id); folder:SetAttribute("TrastoType", kind); folder:SetAttribute("DisplayName", tostring(feature.name or stableName)); folder.Parent = target
  local props = typeof(feature.properties) == "table" and feature.properties or {}
  folder:SetAttribute("Source", tostring(props.source or "Trasto")); folder:SetAttribute("OSMId", tonumber(props.osmId) or 0)
  folder:SetAttribute("MeasuredHeightMeters", tonumber(props.heightMeters) or 0); folder:SetAttribute("HeightEstimated", props.heightEstimated == true)
  folder:SetAttribute("WidthMeters", tonumber(props.widthMeters) or 0); folder:SetAttribute("WidthEstimated", props.widthEstimated == true)
  folder:SetAttribute("HighwayClass", tostring(props.highway or "")); folder:SetAttribute("Surface", tostring(props.surface or ""))
  if typeof(props.tags) == "table" then folder:SetAttribute("OSMTagsJSON", HttpService:JSONEncode(props.tags)) end
  folder:SetAttribute("MetersPerStud", metersPerStud)
  local color = colorFromHex(feature.color); local coordinates = feature.coordinates; local made = false
  if kind == "stop" then
   local point = toWorld(coordinates, origin, metersPerStud); if point then makePoint(folder, point, color, safeName(tostring(feature.name or "Paradero")), 2.5); made = true; parts += 1 end
  elseif kind == "route" or kind == "road" or kind == "sidewalk" then
   if typeof(coordinates) == "table" and #coordinates <= MAX_COORDINATES_PER_FEATURE then
    local previous = nil; local widthMeters = tonumber(props.widthMeters) or (kind == "road" and 5 or kind == "sidewalk" and 1.8 or 2.2)
    local width = math.max(0.4, widthMeters / metersPerStud); if kind == "route" then width = 2.2 end
    for _, coordinate in ipairs(coordinates) do
     local point = toWorld(coordinate, origin, metersPerStud)
     if point then
      if previous then parts += 1; makeSegment(folder, previous + Vector3.new(0, 0.12, 0), point + Vector3.new(0, 0.12, 0), color, width, 0.16, string.format("Segmento_%04d", parts), kind == "sidewalk" and Enum.Material.Concrete or Enum.Material.Asphalt); made = true end
      previous = point
     end
    end
   end
  elseif kind == "building" or kind == "green" or kind == "water" or kind == "polygon" then
   local rings = typeof(coordinates) == "table" and coordinates or nil
   local ring = rings and (typeof(rings[1]) == "table" and typeof(rings[1][1]) == "table" and rings[1] or rings)
   if typeof(ring) == "table" and #ring >= 3 and #ring <= MAX_COORDINATES_PER_FEATURE then
    local points = {}; for _, coordinate in ipairs(ring) do local point = toWorld(coordinate, origin, metersPerStud); if point then table.insert(points, point) end end
    if #points >= 3 then
     local heightMeters = tonumber(props.heightMeters); local estimated = not heightMeters or heightMeters <= 0
     local height = kind == "building" and math.max(3, (heightMeters or 9) / metersPerStud) or 0.25
     if kind == "building" then
      for i = 1, #points - 1 do makeWall(folder, points[i], points[i + 1], height, color, string.format("Muro_%03d", i)); parts += 1 end
      for i = 1, #points - 1 do makeSegment(folder, points[i] + Vector3.new(0, height, 0), points[i + 1] + Vector3.new(0, height, 0), color, 0.35, 0.25, string.format("Borde_Techo_%03d", i)); parts += 1 end
      folder:SetAttribute("HeightMetersUsed", height * metersPerStud); folder:SetAttribute("HeightEstimated", estimated)
     else
      for i = 1, #points - 1 do makeSegment(folder, points[i] + Vector3.new(0, height, 0), points[i + 1] + Vector3.new(0, height, 0), color, kind == "polygon" and 1.2 or 0.65, 0.18, string.format("Borde_%03d", i), kind == "green" and Enum.Material.Grass or Enum.Material.SmoothPlastic); parts += 1 end
     end
     made = true
    end
   end
  end
  if made then imported += 1 else folder:Destroy(); skipped += 1 end
 end
 ChangeHistoryService:SetWaypoint("Construir ciudad Trasto")
 return imported, skipped, parts
end
importButton.Activated:Connect(function()
 if input.Text == "" then status.Text = "Pega primero el JSON exportado desde Trasto."; status.TextColor3 = Color3.fromRGB(255, 190, 115); return end
 importButton.Active = false; importButton.Text = "CONSTRUYENDO..."
 local ok, a, b, c = pcall(function()
  local scale = tonumber(scaleBox.Text) or 1; assert(scale > 0 and scale <= 1000, "La escala debe estar entre 0.01 y 1000 metros por stud.")
  local decoded = HttpService:JSONDecode(input.Text); return importPackage(decoded, scale)
 end)
 if ok then status.Text = string.format("Listo · %d elementos · %d piezas · %d omitidos. Límite: %d piezas por importación.", a, c, b, MAX_PARTS); status.TextColor3 = Color3.fromRGB(184, 237, 104)
 else status.Text = "No se pudo construir: " .. tostring(a); status.TextColor3 = Color3.fromRGB(255, 150, 150) end
 importButton.Active = true; importButton.Text = "CONSTRUIR EN WORKSPACE"
end)
openButton.Click:Connect(function() widget.Enabled = not widget.Enabled end)
