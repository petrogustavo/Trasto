import type { EngineJob, EngineResponse } from "../workers/protocol.ts";

type Progress = (stage: string, done: number, total: number) => void;
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; progress?: Progress }>();

function start() {
  const created = new Worker(new URL("../workers/engine.worker.ts", import.meta.url), { type: "module" });
  created.onmessage = (event: MessageEvent<EngineResponse>) => {
    const message = event.data;
    const job = pending.get(message.id);
    if (!job) return;
    if (message.type === "progress") { job.progress?.(message.stage, message.done, message.total); return; }
    pending.delete(message.id);
    if (message.type === "done") job.resolve(message.result); else job.reject(new Error(message.message));
  };
  created.onerror = (event) => {
    for (const job of pending.values()) job.reject(new Error(event.message || "El motor se detuvo (posible falta de memoria)."));
    pending.clear();
    created.terminate();
    worker = null;
  };
  return created;
}

/** Ejecuta el motor geográfico fuera del hilo de la interfaz. */
export function runEngine<T>(job: EngineJob, progress?: Progress): Promise<T> {
  const id = nextId++;
  // Si el navegador no puede crear el Worker, se rechaza la tarea en vez de tumbar la interfaz.
  return new Promise<T>((resolve, reject) => {
    worker ??= start();
    pending.set(id, { resolve, reject, progress });
    worker!.postMessage({ ...job, id }, job.type === "gtfs" ? [job.buffer] : []);
  });
}
