-- Simulación mínima de la API de Roblox para ejecutar el núcleo del plugin con Lua 5.4.
local V = {}
local function vec(x, y, z) return setmetatable({ X = x, Y = y, Z = z }, V) end
V.__add = function(a, b) return vec(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
V.__sub = function(a, b) return vec(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
V.__mul = function(a, s) return vec(a.X * s, a.Y * s, a.Z * s) end
V.__div = function(a, s) return vec(a.X / s, a.Y / s, a.Z / s) end
V.__index = function(a, k)
	if k == "Magnitude" then return math.sqrt(a.X ^ 2 + a.Y ^ 2 + a.Z ^ 2) end
	if k == "Dot" then return function(s, o) return s.X * o.X + s.Y * o.Y + s.Z * o.Z end end
end
Vector3 = { new = vec }
local C = {}
local function cf(p, look, yaw) return setmetatable({ Position = p, Look = look, Yaw = yaw }, C) end
C.__mul = function(a, b) return cf(a.Position + b.Position, a.Look or b.Look, b.Yaw or a.Yaw) end
CFrame = {
	new = function(x, y, z) return cf(vec(x, y, z)) end,
	lookAt = function(a, b) return cf(a, b - a) end,
	Angles = function(_, y) return cf(vec(0, 0, 0), nil, y) end,
}
Color3 = { fromRGB = function(r, g, b) return { r, g, b } end }
UDim2 = { fromScale = function() return {} end, fromOffset = function() return {} end, new = function() return {} end }
Region3 = { new = function(a, b) return { Min = a, Max = b } end }
local enumMeta
enumMeta = { __index = function(t, k) local v = setmetatable({ Name = k }, enumMeta); rawset(t, k, v); return v end }
Enum = setmetatable({}, enumMeta)

local methods = {}
local meta = {
	__index = function(t, k)
		if methods[k] then return methods[k] end
		return rawget(t, "_p")[k]
	end,
	__newindex = function(t, k, v)
		local p = rawget(t, "_p")
		if k == "Parent" then
			if p.Parent then
				for i, c in ipairs(rawget(p.Parent, "_c")) do if c == t then table.remove(rawget(p.Parent, "_c"), i) break end end
			end
			if v then table.insert(rawget(v, "_c"), t) end
		end
		p[k] = v
	end,
}
Instance = { new = function(class) return setmetatable({ _p = { ClassName = class, Name = class, Anchored = false }, _c = {}, _a = {} }, meta) end }
function methods.FindFirstChild(self, name) for _, c in ipairs(rawget(self, "_c")) do if c.Name == name then return c end end end
function methods.GetChildren(self) local o = {}; for i, c in ipairs(rawget(self, "_c")) do o[i] = c end; return o end
function methods.SetAttribute(self, k, v) rawget(self, "_a")[k] = v end
function methods.GetAttribute(self, k) return rawget(self, "_a")[k] end
function methods.Destroy(self) self.Parent = nil end

workspace = Instance.new("Workspace")
TerrainLog = { writes = {}, clears = 0 }
rawget(workspace, "_p").Terrain = {
	WriteVoxels = function(_, region, resolution, materials, occupancy) table.insert(TerrainLog.writes, { region = region, resolution = resolution, materials = materials, occupancy = occupancy }) end,
	FillBlock = function() TerrainLog.clears = TerrainLog.clears + 1 end,
}
game = { GetService = function() return {} end }
_G.TRASTO_TEST = true
