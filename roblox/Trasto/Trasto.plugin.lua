-- Trasto Studio Plugin v2: constructor geográfico incremental (paquetes trasto-roblox v2).
-- El relieve, las rasantes y los materiales llegan calculados desde la web; aquí solo se construye.
-- El código usa la sintaxis común de Lua/Luau para poder probarlo fuera de Studio (tests/plugin).

local HttpService = game:GetService("HttpService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")
local StudioService = game:GetService("StudioService")

local ROOT_NAME = "Trasto"
local GRID_REVISION = 1
local CELL = 256
local VOXEL = 4
local COLUMNS = 64
local SHELL = 16 -- espesor mínimo de subsuelo bajo el punto más bajo de la celda
local SKIN = 8 -- profundidad pintada con el material de superficie

------------------------------------------------------------------ decodificación

local B64 = {}
do
	local alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	for i = 1, #alphabet do
		B64[string.byte(alphabet, i)] = i - 1
	end
end

local function base64Decode(text)
	local out, n = {}, 0
	local buffer, bits = 0, 0
	for i = 1, #text do
		local value = B64[string.byte(text, i)]
		if value then
			buffer = buffer * 64 + value
			bits = bits + 6
			if bits >= 8 then
				bits = bits - 8
				local divisor = 2 ^ bits
				n = n + 1
				out[n] = math.floor(buffer / divisor)
				buffer = buffer % divisor
			end
		end
	end
	return out
end

local function decodeHeights(cell, unit)
	local bytes = base64Decode(cell.heights)
	assert(#bytes == COLUMNS * COLUMNS * 2, "Relieve incompleto en la celda " .. cell.key)
	local heights = {}
	for i = 1, COLUMNS * COLUMNS do
		heights[i] = cell.minY + (bytes[2 * i - 1] + 256 * bytes[2 * i]) * unit
	end
	return heights
end

local function decodeSurface(cell)
	local bytes = base64Decode(cell.surface)
	local out, n = {}, 0
	for i = 1, #bytes - 1, 2 do
		for _ = 1, bytes[i] do
			n = n + 1
			out[n] = bytes[i + 1]
		end
	end
	assert(n == COLUMNS * COLUMNS, "Materiales incompletos en la celda " .. cell.key)
	return out
end

------------------------------------------------------------------ utilidades

local function child(parent, name, className)
	local found = parent:FindFirstChild(name)
	if found then
		return found
	end
	local created = Instance.new(className or "Folder")
	created.Name = name
	created.Parent = parent
	return created
end

local function safeName(value)
	local cleaned = string.gsub(tostring(value), "[%c/\\]", " ")
	if cleaned == "" then
		return "Elemento"
	end
	return string.sub(cleaned, 1, 80)
end

local function hexColor(value, fallback)
	local r, g, b = string.match(tostring(value), "^#(%x%x)(%x%x)(%x%x)$")
	if not r then
		return fallback
	end
	return Color3.fromRGB(tonumber(r, 16), tonumber(g, 16), tonumber(b, 16))
end

local function newPart(parent, name, size, cframe, color, material)
	local part = Instance.new("Part")
	part.Name = name
	part.Anchored = true
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	part.Size = size
	part.CFrame = cframe
	part.Color = color
	part.Material = material
	part.Parent = parent
	return part
end

-- Pieza alargada entre dos puntos 3D: toma la dirección y la pendiente reales del tramo.
local function strip(parent, name, a, b, width, thickness, color, material, extend)
	local length = (b - a).Magnitude
	if length < 0.05 then
		return nil
	end
	return newPart(parent, name, Vector3.new(width, thickness, length + (extend or 0)), CFrame.lookAt((a + b) / 2, b), color, material)
end

------------------------------------------------------------------ proyecto

local function openProject(pkg)
	assert(type(pkg) == "table" and pkg.format == "trasto-roblox", "El archivo no es un paquete de Trasto.")
	assert(pkg.version == 2, "Paquete de versión " .. tostring(pkg.version) .. ". Vuelve a exportarlo desde la web actual.")
	local grid = pkg.grid
	assert(grid and grid.revision == GRID_REVISION and grid.cellStuds == CELL and grid.voxelStuds == VOXEL, "La rejilla del paquete no es compatible con este plugin.")
	assert(grid.metersPerStud > 0, "Escala inválida.")
	local root = child(workspace, ROOT_NAME)
	local scale = root:GetAttribute("MetersPerStud")
	if scale == nil then
		-- El primer archivo fija el origen del lugar cerca del (0, 0) de Roblox (en múltiplos de celda).
		local sumX, sumZ, count = 0, 0, 0
		for _, cell in ipairs(pkg.cells) do
			sumX = sumX + cell.cx
			sumZ = sumZ + cell.cz
			count = count + 1
		end
		assert(count > 0, "El primer paquete debe contener al menos una celda.")
		root:SetAttribute("MetersPerStud", grid.metersPerStud)
		root:SetAttribute("GridRevision", grid.revision)
		root:SetAttribute("DatumMeters", grid.datumMeters)
		root:SetAttribute("AnchorLongitude", grid.anchor[1])
		root:SetAttribute("AnchorLatitude", grid.anchor[2])
		root:SetAttribute("OffsetX", math.floor(sumX / count + 0.5) * CELL)
		root:SetAttribute("OffsetZ", math.floor(sumZ / count + 0.5) * CELL)
		root:SetAttribute("Attribution", table.concat(pkg.attribution or {}, " | "))
	else
		assert(math.abs(scale - grid.metersPerStud) < 1e-6, string.format("Este lugar usa %s m por stud y el paquete %s. No se pueden mezclar escalas.", tostring(scale), tostring(grid.metersPerStud)))
		assert(root:GetAttribute("GridRevision") == grid.revision, "La rejilla del lugar es de otra versión.")
	end
	local transit = child(root, "Transporte")
	return {
		root = root,
		sectors = child(root, "Sectores"),
		routes = child(transit, "Rutas"),
		stops = child(transit, "Paraderos"),
		offsetX = root:GetAttribute("OffsetX"),
		offsetZ = root:GetAttribute("OffsetZ"),
		mps = grid.metersPerStud,
	}
end

------------------------------------------------------------------ terreno

local function writeTerrain(project, pkg, cell, previous)
	local heights = decodeHeights(cell, pkg.grid.heightUnit)
	local surface = decodeSurface(cell)
	local materials = {}
	for i, name in ipairs(pkg.materials) do
		materials[i - 1] = Enum.Material[name]
	end
	local air, ground = Enum.Material.Air, Enum.Material.Ground

	local bottom = math.floor((cell.minY - SHELL) / VOXEL) * VOXEL
	local top = math.ceil(cell.maxY / VOXEL) * VOXEL + VOXEL
	local layers = (top - bottom) / VOXEL
	local x0 = cell.cx * CELL - project.offsetX
	local z0 = cell.cz * CELL - project.offsetZ

	local mats, occupancy = {}, {}
	for i = 1, COLUMNS do
		mats[i], occupancy[i] = {}, {}
		for j = 1, layers do
			mats[i][j], occupancy[i][j] = {}, {}
		end
		for k = 1, COLUMNS do
			local index = (k - 1) * COLUMNS + i
			local height = heights[index]
			local material = materials[surface[index]]
			for j = 1, layers do
				local voxelBottom = bottom + (j - 1) * VOXEL
				-- La ocupación fraccionaria reproduce la pendiente por debajo del tamaño del vóxel.
				local fill = math.max(0, math.min(1, (height - voxelBottom) / VOXEL))
				if fill <= 0 then
					mats[i][j][k], occupancy[i][j][k] = air, 0
				else
					local chosen = ground
					if voxelBottom + VOXEL > height - SKIN then
						chosen = material
					end
					mats[i][j][k], occupancy[i][j][k] = chosen, fill
				end
			end
		end
	end

	local terrain = workspace.Terrain
	-- Si la celda ya existía (paisaje -> ciudad, o reconstrucción), se limpia el volumen anterior.
	if previous then
		local oldBottom, oldTop = previous:GetAttribute("TerrainBottom"), previous:GetAttribute("TerrainTop")
		if oldBottom and oldTop then
			terrain:FillBlock(CFrame.new(x0 + CELL / 2, (oldBottom + oldTop) / 2, z0 + CELL / 2), Vector3.new(CELL, oldTop - oldBottom, CELL), air)
		end
	end
	terrain:WriteVoxels(Region3.new(Vector3.new(x0, bottom, z0), Vector3.new(x0 + CELL, top, z0 + CELL)), VOXEL, mats, occupancy)
	return bottom, top
end

------------------------------------------------------------------ ciudad

local FACADES = {
	{ 176, 104, 78 }, { 190, 124, 92 }, { 214, 200, 178 }, { 196, 190, 180 }, { 160, 154, 148 }, { 224, 214, 196 },
}

local function buildBuilding(project, parent, building)
	local model = Instance.new("Model")
	model.Name = safeName(building.name ~= "" and building.name or building.id)
	model:SetAttribute("TrastoId", building.id)
	model:SetAttribute("HeightMeters", building.heightMeters)
	model:SetAttribute("HeightEstimated", building.heightEstimated == true)
	local seed = 0
	for i = 1, #building.id do
		seed = (seed * 31 + string.byte(building.id, i)) % 100003
	end
	local palette = FACADES[seed % #FACADES + 1]
	local color = Color3.fromRGB(palette[1], palette[2], palette[3])
	local thickness = math.max(0.4, 0.22 / project.mps)
	local height = building.top - building.base
	local material = Enum.Material.Concrete
	if palette[1] - palette[3] > 70 then
		material = Enum.Material.Brick
	end
	local parts = 0
	-- Muros siempre verticales: solo giran sobre el eje Y.
	for _, ring in ipairs(building.rings) do
		local count = #ring / 2
		for i = 0, count - 1 do
			local j = (i + 1) % count
			local a = Vector3.new(ring[2 * i + 1] - project.offsetX, building.base + height / 2, ring[2 * i + 2] - project.offsetZ)
			local b = Vector3.new(ring[2 * j + 1] - project.offsetX, building.base + height / 2, ring[2 * j + 2] - project.offsetZ)
			if strip(model, "Muro", a, b, thickness, height, color, material, thickness / 2) then
				parts = parts + 1
			end
		end
	end
	local roofColor = Color3.fromRGB(116, 108, 102)
	for _, slab in ipairs(building.roof) do
		local position = CFrame.new(slab[1] - project.offsetX, building.top - 0.3, slab[2] - project.offsetZ)
		newPart(model, "Cubierta", Vector3.new(slab[3], 0.6, slab[4]), position * CFrame.Angles(0, -building.roofAngle, 0), roofColor, Enum.Material.Concrete)
		parts = parts + 1
	end
	model.Parent = parent
	return parts
end

local function buildCell(project, pkg, cell, options)
	local name = "Celda_" .. cell.key
	local previous = project.sectors:FindFirstChild(name)
	if previous and not options.rebuild and previous:GetAttribute("Complete") == true then
		-- Nunca se degrada ciudad a paisaje ni se repite lo que ya existe.
		if previous:GetAttribute("Detail") == "full" or cell.detail == "context" then
			return false, 0
		end
	end
	if previous and previous:GetAttribute("Detail") == "full" and cell.detail == "context" then
		return false, 0
	end

	local folder = Instance.new("Folder")
	folder.Name = name
	folder:SetAttribute("Complete", false)
	folder:SetAttribute("Detail", cell.detail)
	folder:SetAttribute("DataHash", cell.hash)
	local bottom, top = writeTerrain(project, pkg, cell, previous)
	folder:SetAttribute("TerrainBottom", bottom)
	folder:SetAttribute("TerrainTop", top)
	if previous then
		previous:Destroy()
	end
	folder.Parent = project.sectors

	local parts = 0
	local ox, oz = project.offsetX, project.offsetZ
	if options.buildings and #cell.buildings > 0 then
		local buildings = child(folder, "Edificios")
		for _, building in ipairs(cell.buildings) do
			parts = parts + buildBuilding(project, buildings, building)
			options.tick(parts)
		end
	end
	if options.markings and #cell.markings > 0 then
		local markings = child(folder, "Marcas_viales")
		local width = math.max(0.15, 0.14 / project.mps)
		for _, m in ipairs(cell.markings) do
			local a = Vector3.new(m[1] - ox, m[2] + 0.12, m[3] - oz)
			local b = Vector3.new(m[4] - ox, m[5] + 0.12, m[6] - oz)
			local color = Color3.fromRGB(235, 235, 230)
			if m[7] == 1 then
				color = Color3.fromRGB(240, 190, 40)
			end
			local part = strip(markings, "Linea", a, b, width, 0.08, color, Enum.Material.SmoothPlastic, 0.05)
			if part then
				part.CanCollide = false
				part.CastShadow = false
				parts = parts + 1
				options.tick(parts)
			end
		end
	end
	if #cell.bridges > 0 then
		local bridges = child(folder, "Puentes_altura_estimada")
		for _, s in ipairs(cell.bridges) do
			local a = Vector3.new(s[1] - ox, s[2] - 0.5, s[3] - oz)
			local b = Vector3.new(s[4] - ox, s[5] - 0.5, s[6] - oz)
			if strip(bridges, "Tablero", a, b, s[7], 1, Color3.fromRGB(105, 108, 112), Enum.Material.Concrete, 0.4) then
				parts = parts + 1
				options.tick(parts)
			end
		end
	end
	folder:SetAttribute("Complete", true)
	return true, parts
end

------------------------------------------------------------------ transporte

-- Quita puntos casi alineados (en planta y en altura) para usar menos piezas.
local function simplify(points, tolerance)
	local out = { points[1] }
	local anchor = 1
	for i = 3, #points do
		local a, b = points[anchor], points[i]
		local direction = b - a
		local length = direction.Magnitude
		local fits = length < 60
		if fits and length > 0 then
			for j = anchor + 1, i - 1 do
				local offset = points[j] - a
				local t = math.max(0, math.min(1, offset:Dot(direction) / (length * length)))
				if (offset - direction * t).Magnitude > tolerance then
					fits = false
					break
				end
			end
		end
		if not fits then
			anchor = i - 1
			table.insert(out, points[anchor])
		end
	end
	if #points > 1 then
		table.insert(out, points[#points])
	end
	return out
end

-- Hilo del recorrido: cadena de tramos unidos con WeldConstraint; solo el primero va anclado.
local function buildThread(project, parent, chunk, color)
	local raw = {}
	for i = 1, #chunk.points - 2, 3 do
		table.insert(raw, Vector3.new(chunk.points[i] - project.offsetX, chunk.points[i + 1], chunk.points[i + 2] - project.offsetZ))
	end
	if #raw < 2 then
		return 0
	end
	local points = simplify(raw, 0.25)
	local model = Instance.new("Model")
	model.Name = "Tramo_" .. chunk.key
	model:SetAttribute("ChunkKey", chunk.key)
	model.Parent = parent
	local previous, parts = nil, 0
	for i = 2, #points do
		local part = strip(model, "Hilo", points[i - 1], points[i], 0.7, 0.35, color, Enum.Material.Neon, 0.2)
		if part then
			part.CanCollide = false
			part.CanTouch = false
			part.CanQuery = false
			part.CastShadow = false
			part.Massless = true
			if previous then
				local weld = Instance.new("WeldConstraint")
				weld.Part0 = previous
				weld.Part1 = part
				weld.Parent = part
				part.Anchored = false
			else
				model.PrimaryPart = part
			end
			previous = part
			parts = parts + 1
		end
	end
	return parts
end

local function buildRoute(project, route, options)
	local name = safeName(route.code .. " - " .. route.headsign)
	local folder = nil
	for _, existing in ipairs(project.routes:GetChildren()) do
		if existing:GetAttribute("RouteId") == route.id then
			folder = existing
		end
	end
	if not folder then
		folder = Instance.new("Folder")
		folder.Name = name
		folder:SetAttribute("RouteId", route.id)
		folder:SetAttribute("Code", route.code)
		folder:SetAttribute("LongName", route.name)
		folder:SetAttribute("FeedDate", route.feedDate)
		folder:SetAttribute("Color", route.color)
		folder.Parent = project.routes
	end
	local color = hexColor(route.color, Color3.fromRGB(215, 38, 61))
	local parts = 0
	for _, chunk in ipairs(route.chunks) do
		local old = folder:FindFirstChild("Tramo_" .. chunk.key)
		if old and options.rebuild then
			old:Destroy()
			old = nil
		end
		if not old then
			parts = parts + buildThread(project, folder, chunk, color)
			options.tick(parts)
		end
	end
	return parts
end

local function buildStop(project, stop, options)
	local existing = nil
	for _, candidate in ipairs(project.stops:GetChildren()) do
		if candidate:GetAttribute("StopId") == stop.id then
			existing = candidate
		end
	end
	if existing and not options.rebuild then
		-- El paradero ya existe: solo se le suman las rutas nuevas.
		local routes = existing:GetAttribute("Routes") or ""
		for _, code in ipairs(stop.routes) do
			if not string.find("," .. routes .. ",", "," .. code .. ",", 1, true) then
				if routes == "" then
					routes = code
				else
					routes = routes .. "," .. code
				end
			end
		end
		existing:SetAttribute("Routes", routes)
		return 0
	end
	if existing then
		existing:Destroy()
	end
	local m = 1 / project.mps
	local base = Vector3.new(stop.position[1] - project.offsetX, stop.position[2], stop.position[3] - project.offsetZ)
	local forward = Vector3.new(stop.forward[1], 0, stop.forward[2])
	local facing = CFrame.lookAt(base, base + forward)
	local model = Instance.new("Model")
	model.Name = safeName(stop.name .. " [" .. stop.id .. "]")
	model:SetAttribute("StopId", stop.id)
	model:SetAttribute("StopCode", stop.code)
	model:SetAttribute("Routes", table.concat(stop.routes, ","))
	local pole = newPart(model, "Poste", Vector3.new(0.12 * m, 2.8 * m, 0.12 * m), facing * CFrame.new(0, 1.4 * m, 0), Color3.fromRGB(70, 76, 84), Enum.Material.Metal)
	local sign = newPart(model, "Senal", Vector3.new(0.08 * m, 0.55 * m, 0.7 * m), facing * CFrame.new(0, 2.8 * m, 0), Color3.fromRGB(200, 32, 47), Enum.Material.SmoothPlastic)
	pole.CanCollide = false
	sign.CanCollide = false
	local billboard = Instance.new("BillboardGui")
	billboard.Name = "Nombre"
	billboard.Size = UDim2.fromOffset(180, 36)
	billboard.StudsOffsetWorldSpace = Vector3.new(0, 1 * m, 0)
	billboard.MaxDistance = 40 * m
	billboard.Parent = sign
	local text = Instance.new("TextLabel")
	text.Size = UDim2.fromScale(1, 1)
	text.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
	text.TextColor3 = Color3.fromRGB(23, 32, 43)
	text.Font = Enum.Font.GothamBold
	text.TextScaled = true
	text.Text = stop.name
	text.Parent = billboard
	model.PrimaryPart = pole
	model.Parent = project.stops
	return 2
end

------------------------------------------------------------------ importación

local function importPackage(pkg, options)
	local project = openProject(pkg)
	local result = { built = 0, skipped = 0, parts = 0, cancelled = false }
	local total = #pkg.cells + #pkg.routes + 1
	for index, cell in ipairs(pkg.cells) do
		if options.cancelled() then
			result.cancelled = true
			return result
		end
		options.progress("Celda " .. cell.key, index, total)
		local made, parts = buildCell(project, pkg, cell, options)
		if made then
			result.built = result.built + 1
			result.parts = result.parts + parts
		else
			result.skipped = result.skipped + 1
		end
		options.pause()
	end
	if options.thread then
		for index, route in ipairs(pkg.routes) do
			options.progress("Hilo de la ruta " .. route.code, #pkg.cells + index, total)
			result.parts = result.parts + buildRoute(project, route, options)
			options.pause()
		end
	end
	if options.stops then
		options.progress("Paraderos", total, total)
		for _, stop in ipairs(pkg.stops) do
			result.parts = result.parts + buildStop(project, stop, options)
			options.tick(result.parts)
		end
	end
	return result
end

if _G.TRASTO_TEST then
	_G.TrastoCore = { importPackage = importPackage, base64Decode = base64Decode, simplify = simplify }
	return
end

------------------------------------------------------------------ interfaz

local toolbar = plugin:CreateToolbar("Trasto")
local openButton = toolbar:CreateButton("TrastoImporter", "Constructor geográfico de Bogotá", "")
openButton.ClickableWhenViewportHidden = true
local widget = plugin:CreateDockWidgetPluginGuiAsync("TrastoBuilderV2", DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Right, false, false, 340, 520, 300, 420))
widget.Title = "Trasto · Bogotá"

local studio = settings().Studio
local function themeColor(name)
	return studio.Theme:GetColor(Enum.StudioStyleGuideColor[name])
end

local frame = Instance.new("ScrollingFrame")
frame.Size = UDim2.fromScale(1, 1)
frame.CanvasSize = UDim2.new()
frame.AutomaticCanvasSize = Enum.AutomaticSize.Y
frame.ScrollBarThickness = 6
frame.BorderSizePixel = 0
frame.Parent = widget
local padding = Instance.new("UIPadding")
padding.PaddingTop = UDim.new(0, 12)
padding.PaddingBottom = UDim.new(0, 12)
padding.PaddingLeft = UDim.new(0, 12)
padding.PaddingRight = UDim.new(0, 14)
padding.Parent = frame
local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 8)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = frame

local themed = {}
local order = 0
local function element(className, height, text)
	order = order + 1
	local item = Instance.new(className)
	item.LayoutOrder = order
	item.Size = UDim2.new(1, 0, 0, height)
	item.BorderSizePixel = 0
	item.Font = Enum.Font.Gotham
	item.TextSize = 13
	item.TextWrapped = true
	item.Text = text
	item.Parent = frame
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 7)
	corner.Parent = item
	return item
end
local function label(height, text)
	local item = element("TextLabel", height, text)
	item.BackgroundTransparency = 1
	item.TextXAlignment = Enum.TextXAlignment.Left
	table.insert(themed, { item, "MainBackground", "MainText" })
	return item
end
local function button(height, text, primary)
	local item = element("TextButton", height, text)
	if primary then
		item.BackgroundColor3 = Color3.fromRGB(200, 32, 47)
		item.TextColor3 = Color3.fromRGB(255, 255, 255)
		item.Font = Enum.Font.GothamBold
	else
		table.insert(themed, { item, "Button", "ButtonText" })
	end
	return item
end

local title = label(22, "Constructor geográfico")
title.Font = Enum.Font.GothamBold
title.TextSize = 16
local chooseButton = button(36, "Elegir archivo de Trasto (.json)", false)
local summary = label(64, "Exporta el sector desde la web y elige aquí el archivo.")

local toggles = {}
local function toggle(key, text, value)
	toggles[key] = value
	local item = button(28, "", false)
	item.TextXAlignment = Enum.TextXAlignment.Left
	local function render()
		local mark = "☐  "
		if toggles[key] then
			mark = "☑  "
		end
		item.Text = "  " .. mark .. text
	end
	item.Activated:Connect(function()
		toggles[key] = not toggles[key]
		render()
	end)
	render()
end
toggle("buildings", "Edificios", true)
toggle("markings", "Líneas de carril", true)
toggle("thread", "Hilo de las rutas", true)
toggle("stops", "Paraderos", true)
toggle("rebuild", "Reconstruir lo que ya existe", false)

local buildButton = button(40, "Construir", true)
local cancelButton = button(28, "Cancelar", false)
cancelButton.Visible = false
local status = label(62, "")
local focusButton = button(30, "Ir a la zona construida", false)
local threadButton = button(30, "Mostrar u ocultar hilos", false)

local function applyTheme()
	frame.BackgroundColor3 = themeColor("MainBackground")
	for _, entry in ipairs(themed) do
		entry[1].BackgroundColor3 = themeColor(entry[2])
		entry[1].TextColor3 = themeColor(entry[3])
	end
end
applyTheme()
studio.ThemeChanged:Connect(applyTheme)

local loaded = nil
local busy = false
local cancelRequested = false

chooseButton.Activated:Connect(function()
	if busy then
		return
	end
	local ok, message = pcall(function()
		local file = StudioService:PromptImportFile({ "json" })
		if not file then
			return nil
		end
		status.Text = "Leyendo " .. file.Name .. "…"
		local pkg = HttpService:JSONDecode(file:GetBinaryContents())
		assert(pkg.format == "trasto-roblox" and pkg.version == 2, "No es un paquete Trasto v2.")
		loaded = pkg
		summary.Text = string.format("%s\n%d celdas · %d rutas · %d paraderos\nEscala: %s m por stud", file.Name, #pkg.cells, #pkg.routes, #pkg.stops, tostring(pkg.grid.metersPerStud))
		return "Archivo listo."
	end)
	if ok then
		status.Text = message or ""
	else
		status.Text = "No se pudo leer: " .. tostring(message)
	end
end)

buildButton.Activated:Connect(function()
	if busy then
		return
	end
	if not loaded then
		status.Text = "Primero elige un archivo."
		return
	end
	busy, cancelRequested = true, false
	cancelButton.Visible = true
	local recording = ChangeHistoryService:TryBeginRecording("Trasto", "Construir sector Trasto")
	local lastParts = 0
	local ok, result = pcall(importPackage, loaded, {
		rebuild = toggles.rebuild,
		buildings = toggles.buildings,
		markings = toggles.markings,
		thread = toggles.thread,
		stops = toggles.stops,
		cancelled = function()
			return cancelRequested
		end,
		progress = function(text, done, total)
			status.Text = string.format("%s (%d/%d)", text, done, total)
		end,
		pause = function()
			task.wait()
		end,
		tick = function(parts)
			if parts < lastParts or parts - lastParts > 600 then
				lastParts = parts
				task.wait()
			end
		end,
	})
	if recording then
		ChangeHistoryService:FinishRecording(recording, Enum.FinishRecordingOperation.Commit)
	end
	if not ok then
		status.Text = "Error: " .. tostring(result) .. "\nLas celdas incompletas se rehacen al volver a construir."
	else
		local prefix = "Listo"
		if result.cancelled then
			prefix = "Cancelado"
		end
		status.Text = string.format("%s: %d celdas nuevas, %d ya existían, %d piezas.", prefix, result.built, result.skipped, result.parts)
	end
	cancelButton.Visible = false
	busy = false
end)

cancelButton.Activated:Connect(function()
	cancelRequested = true
end)

focusButton.Activated:Connect(function()
	local root = workspace:FindFirstChild(ROOT_NAME)
	local sectors = root and root:FindFirstChild("Sectores")
	if not sectors then
		status.Text = "Todavía no hay sectores construidos."
		return
	end
	for _, folder in ipairs(sectors:GetChildren()) do
		if folder:GetAttribute("Detail") == "full" then
			local cx, cz = string.match(folder.Name, "^Celda_(%-?%d+)_(%-?%d+)$")
			local x = tonumber(cx) * CELL - root:GetAttribute("OffsetX") + CELL / 2
			local z = tonumber(cz) * CELL - root:GetAttribute("OffsetZ") + CELL / 2
			local y = folder:GetAttribute("TerrainTop")
			workspace.CurrentCamera.CFrame = CFrame.lookAt(Vector3.new(x + 200, y + 220, z + 200), Vector3.new(x, y, z))
			return
		end
	end
end)

local threadsHidden = false
threadButton.Activated:Connect(function()
	local root = workspace:FindFirstChild(ROOT_NAME)
	if not root then
		return
	end
	threadsHidden = not threadsHidden
	for _, item in ipairs(root:GetDescendants()) do
		if item:IsA("BasePart") and item.Name == "Hilo" then
			item.Transparency = threadsHidden and 1 or 0
		end
	end
end)

openButton.Click:Connect(function()
	widget.Enabled = not widget.Enabled
end)
