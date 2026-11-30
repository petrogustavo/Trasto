import { useState } from "react";

type Point = { km: number; meters: number };

/** Perfil altimétrico del recorrido seleccionado. */
export default function Profile({ data, color, onHover }: { data: Point[]; color: string; onHover: (fraction: number | null) => void }) {
  const [index, setIndex] = useState<number | null>(null);
  const W = 600, H = 90;
  const heights = data.map((d) => d.meters);
  const low = Math.min(...heights), high = Math.max(...heights), span = Math.max(high - low, 20);
  const total = data[data.length - 1].km || 1;
  const x = (km: number) => (km / total) * W;
  const y = (m: number) => H - 6 - ((m - low) / span) * (H - 14);
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(d.km).toFixed(1)},${y(d.meters).toFixed(1)}`).join("");
  let climb = 0;
  for (let i = 1; i < data.length; i++) climb += Math.max(0, heights[i] - heights[i - 1]);
  const current = index === null ? null : data[index];
  return (
    <section className="profile" aria-label="Perfil de elevación de la ruta">
      <header>
        <strong>Relieve del recorrido</strong>
        <span>{current ? `km ${current.km.toFixed(2)} · ${Math.round(current.meters)} m s. n. m.` : `${total.toFixed(1)} km · ${Math.round(low)}–${Math.round(high)} m · ↑ ${Math.round(climb)} m aprox.`}</span>
      </header>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const fraction = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
          setIndex(Math.round(fraction * (data.length - 1)));
          onHover(fraction);
        }}
        onPointerLeave={() => { setIndex(null); onHover(null); }}>
        <path d={`${line}L${W},${H}L0,${H}Z`} fill={color} opacity="0.12" />
        <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {current && <line x1={x(current.km)} x2={x(current.km)} y1="0" y2={H} stroke="#111827" vectorEffect="non-scaling-stroke" />}
      </svg>
    </section>
  );
}
