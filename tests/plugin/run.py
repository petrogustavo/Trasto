"""Ejecuta el núcleo del plugin con la biblioteca de Lua 5.4 del sistema (sin Roblox Studio)."""
import ctypes, ctypes.util, json, subprocess, sys, base64
from pathlib import Path

root = Path(__file__).resolve().parents[2]
data = json.loads(subprocess.check_output(["node", "--experimental-strip-types", str(root / "tests/plugin/packages.ts")]))

def lua(value):
    if value is None: return "nil"
    if isinstance(value, bool): return "true" if value else "false"
    if isinstance(value, (int, float)): return repr(value)
    if isinstance(value, str): return json.dumps(value, ensure_ascii=False)
    if isinstance(value, list): return "{" + ",".join(map(lua, value)) + "}"
    return "{" + ",".join(f"[{lua(k)}]={lua(v)}" for k, v in value.items()) + "}"

first = data["a"]["cells"][0]
raw = base64.b64decode(first["heights"])
expected = [first["minY"] + (raw[2 * i] + 256 * raw[2 * i + 1]) * 0.1 for i in range(4096)]

name = ctypes.util.find_library("lua5.4") or "liblua5.4.so.0"
L_ = ctypes.CDLL(name)
L_.luaL_newstate.restype = ctypes.c_void_p
L_.luaL_openlibs.argtypes = [ctypes.c_void_p]
L_.luaL_loadbufferx.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t, ctypes.c_char_p, ctypes.c_char_p]
L_.lua_pcallk.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ssize_t, ctypes.c_void_p]
L_.lua_tolstring.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
L_.lua_tolstring.restype = ctypes.c_char_p
state = L_.luaL_newstate(); L_.luaL_openlibs(state)

def run(code, label):
    blob = code.encode()
    if L_.luaL_loadbufferx(state, blob, len(blob), label.encode(), None) or L_.lua_pcallk(state, 0, 0, 0, 0, None):
        sys.exit(L_.lua_tolstring(state, -1, None).decode())

run("io.stdout:setvbuf('no')", "init")
run((root / "tests/plugin/mock.lua").read_text(), "mock")
run((root / "roblox/Trasto/Trasto.plugin.lua").read_text(), "plugin")
# Cada paquete se carga en su propio bloque: Lua limita las constantes por función.
for key, value in [("PACKAGE_A", data["a"]), ("PACKAGE_B", data["b"]), ("PACKAGE_SCALE", data["scale"]), ("EXPECTED", expected)]:
    run(f"{key} = {lua(value)}", key)
run((root / "tests/plugin/spec.lua").read_text(), "spec")
