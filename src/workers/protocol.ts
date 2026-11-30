import type { BuildOptions, LonLat, RouteInput } from "../geo/types.ts";

export type BuildRequest = { cells: [number, number][]; context: [number, number][]; builtCells: string[]; routes: RouteInput[]; options: BuildOptions };
export type BuildResult = { json: string; stats: Record<string, number>; fullKeys: string[]; contextKeys: string[]; selected: number };
export type EngineJob =
  | { type: "gtfs"; buffer: ArrayBuffer }
  | { type: "profile"; shape: LonLat[] }
  | { type: "build"; request: BuildRequest };
export type EngineRequest = EngineJob & { id: number };
export type EngineResponse =
  | { id: number; type: "progress"; stage: string; done: number; total: number }
  | { id: number; type: "done"; result: unknown }
  | { id: number; type: "error"; message: string };
