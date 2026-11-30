--!strict
-- Trasto for Roblox Studio
-- Importa paquetes JSON exportados desde la aplicación web de Trasto.

local HttpService = game:GetService("HttpService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")

local toolbar = plugin:CreateToolbar("Trasto")
local openButton = toolbar:CreateButton(
	"TrastoImporter",
	"Abrir importador de proyectos Trasto",
	""
)
openButton.ClickableWhenViewportHidden = true

local widgetInfo = DockWidgetPluginGuiInfo.new(
	Enum.InitialDockState.Right,
	false,
	false,
	390,
	520,
	320,
	360
)
local widget = plugin:CreateDockWidgetPluginGuiAsync("TrastoImporterWidget", widgetInfo)
widget.Title = "Trasto · Importar ciudad"

local root = Instance.new("Frame")
root.Name = "Root"
root.Size = UDim2.fromScale(1, 1)
root.BackgroundColor3 = Color3.fromRGB(17, 24, 31)
root.BorderSizePixel = 0
root.Parent = widget

local padding = Instance.new("UIPadding")
padding.PaddingTop = UDim.new(0, 14)
padding.PaddingBottom = UDim.new(0, 14)
padding.PaddingLeft = UDim.new(0, 14)
padding.PaddingRight = UDim.new(0, 14)
padding.Parent = root

local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 9)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = root

local function label(text: string, order: number, height: number, color: Color3, font: Enum.Font, size: number): TextLabel
	local item = Instance.new("TextLabel")
	item.LayoutOrder = order
	item.Size = UDim2.new(1, 0, 0, height)
	item.BackgroundTransparency = 1
	item.Text = text
	item.TextColor3 = color
	item.Font = font
	item.TextSize = size
	item.TextXAlignment = Enum.TextXAlignment.Left
	item.TextWrapped = true
	item.Parent = root
	return item
end

label("TRASTO  /  CITY BUILDER", 1, 20, Color3.fromRGB(184, 237, 104), Enum.Font.GothamBold, 11)
label("Importa polígonos, recorridos y paraderos desde un paquete exportado por la web.", 2, 42, Color3.fromRGB(207, 218, 226), Enum.Font.Gotham, 12)

local input = Instance.new("TextBox")
input.Name = "PackageJson"
input.LayoutOrder = 3
input.Size = UDim2.new(1, 0, 1, -190)
input.BackgroundColor3 = Color3.fromRGB(10, 16, 22)
input.BorderColor3 = Color3.fromRGB(54, 72, 84)
input.TextColor3 = Color3.fromRGB(229, 237, 242)
input.PlaceholderColor3 = Color3.fromRGB(126, 143, 155)
input.PlaceholderText = "Pega aquí el contenido del archivo trasto-bogota.roblox.json"
input.Text = ""
input.ClearTextOnFocus = false
input.MultiLine = true
input.TextWrapped = false
input.TextXAlignment = Enum.TextXAlignment.Left
input.TextYAlignment = Enum.TextYAlignment.Top
input.Font = Enum.Font.Code
input.TextSize = 11
input.Parent = root

local importButton = Instance.new("TextButton")
importButton.Name = "ImportButton"
importButton.LayoutOrder = 4
importButton.Size = UDim2.new(1, 0, 0, 38)
importButton.BackgroundColor3 = Color3.fromRGB(184, 237, 104)
importButton.TextColor3 = Color3.fromRGB(21, 31, 18)
importButton.Font = Enum.Font.GothamBold
importButton.TextSize = 12
importButton.Text = "IMPORTAR EN WORKSPACE"
importButton.Parent = root

local status = label("Esperando un paquete Trasto.", 5, 44, Color3.fromRGB(153, 169, 180), Enum.Font.Gotham, 11)
status.Name = "Status"

local function safeName(value: string): string
	local cleaned = string.gsub(value, "[^%w_%- ]", "")
	cleaned = string.gsub(cleaned, "%s+", "_")
	if cleaned == "" then
		return "Elemento"
	end
	return string.sub(cleaned, 1, 70)
end

local function colorFromHex(value: any): Color3
	if typeof(value) ~= "string" then
		return Color3.fromRGB(184, 237, 104)
	end
	local hex = string.gsub(value, "#", "")
	if #hex ~= 6 or not string.match(hex, "^[%x]+$") then
		return Color3.fromRGB(184, 237, 104)
	end
	local r = tonumber(string.sub(hex, 1, 2), 16) or 184
	local g = tonumber(string.sub(hex, 3, 4), 16) or 237
	local b = tonumber(string.sub(hex, 5, 6), 16) or 104
	return Color3.fromRGB(r, g, b)
end

local function toWorld(coordinate: any, origin: any, metersPerStud: number): Vector3?
	if typeof(coordinate) ~= "table" or typeof(origin) ~= "table" then
		return nil
	end
	local longitude = tonumber(coordinate[1])
	local latitude = tonumber(coordinate[2])
	local originLongitude = tonumber(origin[1])
	local originLatitude = tonumber(origin[2])
	if not longitude or not latitude or not originLongitude or not originLatitude then
		return nil
	end
	local latRadians = math.rad(originLatitude)
	local eastMeters = (longitude - originLongitude) * 111320 * math.cos(latRadians)
	local northMeters = (latitude - originLatitude) * 110540
	return Vector3.new(eastMeters / metersPerStud, 0, -northMeters / metersPerStud)
end

local function makeSegment(parent: Instance, startPoint: Vector3, endPoint: Vector3, color: Color3, width: number, name: string)
	local delta = endPoint - startPoint
	local length = delta.Magnitude
	if length < 0.05 then
		return
	end
	local part = Instance.new("Part")
	part.Name = name
	part.Anchored = true
	part.CanCollide = true
	part.Material = Enum.Material.SmoothPlastic
	part.Color = color
	part.Size = Vector3.new(width, 0.35, length)
	part.CFrame = CFrame.lookAt((startPoint + endPoint) / 2, endPoint)
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	part.Parent = parent
end

local function makePoint(parent: Instance, position: Vector3, color: Color3, name: string, diameter: number)
	local part = Instance.new("Part")
	part.Name = name
	part.Shape = Enum.PartType.Ball
	part.Anchored = true
	part.CanCollide = false
	part.Material = Enum.Material.Neon
	part.Color = color
	part.Size = Vector3.new(diameter, diameter, diameter)
	part.Position = position + Vector3.new(0, diameter / 2, 0)
	part.Parent = parent
end

local function importPackage(packageData: any): (number, number)
	assert(typeof(packageData) == "table", "El JSON no contiene un objeto.")
	assert(packageData.format == "trasto-roblox", "Formato no reconocido. Exporta el proyecto desde Trasto.")
	assert(packageData.version == 1, "Versión de paquete no compatible.")
	assert(typeof(packageData.features) == "table", "El paquete no contiene elementos.")
	local origin = packageData.origin
	assert(typeof(origin) == "table", "El paquete no define el origen geográfico.")
	local metersPerStud = 1
	if typeof(packageData.scale) == "table" then
		metersPerStud = tonumber(packageData.scale.metersPerStud) or 1
	end
	assert(metersPerStud > 0 and metersPerStud <= 1000, "Escala inválida.")

	local rootFolder = workspace:FindFirstChild("Trasto_Import")
	if not rootFolder then
		rootFolder = Instance.new("Folder")
		rootFolder.Name = "Trasto_Import"
		rootFolder.Parent = workspace
	end

	local imported = 0
	local skipped = 0
	ChangeHistoryService:SetWaypoint("Antes de importar Trasto")

	for index, feature in ipairs(packageData.features) do
		if typeof(feature) ~= "table" or typeof(feature.id) ~= "string" then
			skipped += 1
			continue
		end
		local featureType = feature.type
		local featureName = safeName(tostring(feature.name or ("Elemento_" .. index)))
		local stableName = safeName(feature.id)
		local existing = rootFolder:FindFirstChild(stableName)
		if existing then
			existing:Destroy()
		end
		local folder = Instance.new("Folder")
		folder.Name = stableName
		folder:SetAttribute("TrastoId", feature.id)
		folder:SetAttribute("TrastoType", tostring(featureType))
		folder:SetAttribute("DisplayName", featureName)
		folder.Parent = rootFolder

		local color = colorFromHex(feature.color)
		local made = false

		if featureType == "route" and typeof(feature.coordinates) == "table" then
			local previous: Vector3? = nil
			local segmentIndex = 0
			for _, coordinate in ipairs(feature.coordinates) do
				local point = toWorld(coordinate, origin, metersPerStud)
				if point then
					if previous then
						segmentIndex += 1
						makeSegment(folder, previous, point, color, 2.2, string.format("Tramo_%04d", segmentIndex))
					end
					previous = point
				end
			end
			made = segmentIndex > 0
		elseif featureType == "stop" then
			local point = toWorld(feature.coordinates, origin, metersPerStud)
			if point then
				makePoint(folder, point, color, featureName, 2.5)
				made = true
			end
		elseif featureType == "polygon" and typeof(feature.coordinates) == "table" then
			local rings = feature.coordinates
			local ring = rings[1]
			if typeof(ring) == "table" and #ring >= 2 then
				local previous = toWorld(ring[1], origin, metersPerStud)
				for pointIndex = 2, #ring do
					local current = toWorld(ring[pointIndex], origin, metersPerStud)
					if previous and current then
						makeSegment(folder, previous, current, color, 1.4, string.format("Borde_%04d", pointIndex - 1))
						made = true
					end
					previous = current
				end
			end
		end

		if made then
			imported += 1
		else
			folder:Destroy()
			skipped += 1
		end
	end

	ChangeHistoryService:SetWaypoint("Importar Trasto en Workspace")
	return imported, skipped
end

importButton.Activated:Connect(function()
	if input.Text == "" then
		status.Text = "Pega primero el contenido del archivo JSON exportado desde Trasto."
		status.TextColor3 = Color3.fromRGB(255, 190, 115)
		return
	end
	importButton.Active = false
	importButton.Text = "IMPORTANDO..."
	local ok, resultOrError = pcall(function()
		local decoded = HttpService:JSONDecode(input.Text)
		return importPackage(decoded)
	end)
	if ok then
		local imported, skipped = resultOrError
		status.Text = string.format("Importación completada · %d elementos · %d omitidos. Carpeta: Workspace/Trasto_Import", imported, skipped)
		status.TextColor3 = Color3.fromRGB(184, 237, 104)
	else
		status.Text = "No se pudo importar: " .. tostring(resultOrError)
		status.TextColor3 = Color3.fromRGB(255, 150, 150)
	end
	importButton.Active = true
	importButton.Text = "IMPORTAR EN WORKSPACE"
end)

openButton.Click:Connect(function()
	widget.Enabled = not widget.Enabled
end)
