local function check(ok, message) if not ok then error("FALLO: " .. message, 2) end print("ok - " .. message) end
local function count(node, predicate)
	local n = predicate(node) and 1 or 0
	for _, c in ipairs(node:GetChildren()) do n = n + count(c, predicate) end
	return n
end
local function options(extra)
	local o = { rebuild = false, buildings = true, markings = true, thread = true, stops = true,
		cancelled = function() return false end, progress = function() end, pause = function() end, tick = function() end }
	for k, v in pairs(extra or {}) do o[k] = v end
	return o
end
local core = _G.TrastoCore

local first = core.importPackage(PACKAGE_A, options())
check(first.built == #PACKAGE_A.cells and first.skipped == 0, "primera importación construye todas las celdas")
local write = TerrainLog.writes[1]
local r = write.region
local ny = (r.Max.Y - r.Min.Y) / 4
check(r.Min.X % 4 == 0 and r.Min.Y % 4 == 0 and r.Min.Z % 4 == 0 and write.resolution == 4, "región alineada a vóxeles")
check(#write.materials == 64 and #write.materials[1] == ny and #write.materials[1][1] == 64, "matriz [x][y][z] del tamaño de la región")
local worst = 0
for k = 1, 64 do for i = 1, 64 do
	local h = r.Min.Y
	for j = 1, ny do h = h + write.occupancy[i][j][k] * 4 end
	local expected = EXPECTED[(k - 1) * 64 + i]
	worst = math.max(worst, math.abs(h - expected))
end end
check(worst < 0.051, "la ocupación reproduce cada altura del paquete (error " .. worst .. ")")

local root = workspace:FindFirstChild("Trasto")
local isThread = function(n) return n.Name == "Hilo" end
local threads = count(root, isThread)
check(threads > 0, "hay hilo de ruta")
check(count(root, function(n) return n.ClassName == "WeldConstraint" end) == threads - count(root, function(n) return n.Name:match("^Tramo_") ~= nil end), "cada tramo es una cadena soldada")
check(count(root, function(n) return n.Name == "Hilo" and n.Anchored end) == count(root, function(n) return n.Name:match("^Tramo_") ~= nil end), "solo una pieza anclada por tramo")
check(count(root, function(n) return n.Name == "Muro" end) >= 6, "muros del edificio")
check(count(root, function(n) return n.Name == "Muro" and math.abs(n.CFrame.Look.Y) > 1e-9 end) == 0, "ningún muro está inclinado")

local writes, parts = #TerrainLog.writes, count(root, function() return true end)
local again = core.importPackage(PACKAGE_A, options())
check(again.built == 0 and #TerrainLog.writes == writes and count(root, function() return true end) == parts, "reimportar no duplica nada")

local second = core.importPackage(PACKAGE_B, options())
check(second.built == 1 and second.skipped == #PACKAGE_B.cells - 1, "la segunda zona solo genera lo que falta")
local stops = root:FindFirstChild("Transporte"):FindFirstChild("Paraderos"):GetChildren()
check(#stops == 2 and stops[1]:GetAttribute("Routes") == "T1,T2", "paraderos únicos con las dos rutas")
check(#root:FindFirstChild("Transporte"):FindFirstChild("Rutas"):GetChildren() == 2, "una carpeta por ruta")

local ok, message = pcall(core.importPackage, PACKAGE_SCALE, options())
check(not ok and tostring(message):find("escalas") ~= nil, "no permite mezclar escalas")

local clears = TerrainLog.clears
core.importPackage(PACKAGE_A, options({ rebuild = true }))
check(TerrainLog.clears > clears and count(root, function(n) return n.Name:match("^Celda_") ~= nil end) == 2, "reconstruir reemplaza en su sitio")
