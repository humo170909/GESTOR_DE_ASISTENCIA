"use client";

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

export type SerieDia = { dia: number; ingresos: number; gastos: number; saldo: number; acumulado: number; anterior: number };
export type SerieMes = { mes: string; ingresos: number; gastos: number; saldo: number };
export type Medio = { medio: string; clave: string; actual: number; anterior: number };

const C = { primary: "var(--primary)", accent: "var(--accent)", ok: "var(--ok)", bad: "var(--bad)", grid: "var(--line)", axis: "var(--muted)" };
const PALETA = ["#9575ff", "#3db4ff", "#e879f9", "#f59e0b", "#3ecf8e"];
const fmt = (v: unknown) => `S/ ${Number(v ?? 0).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const corto = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v));
const tip = {
  formatter: (v: unknown) => fmt(v),
  contentStyle: { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12, color: "var(--fg)" },
  labelStyle: { color: "var(--muted)" },
  cursor: { fill: "var(--primary-soft)" },
} as const;
const ejes = { stroke: C.axis, fontSize: 11, tickLine: false, axisLine: false } as const;
const margen = { top: 8, right: 8, left: -8, bottom: 0 };

function Marco({ titulo, desc, children }: { titulo: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="card card-pad min-h-[350px]">
      <h3 className="text-base font-bold">{titulo}</h3>
      {desc && <p className="mb-3 text-[12px] text-muted">{desc}</p>}
      <div style={{ height: 250 }} role="img" aria-label={titulo}>{children}</div>
    </section>
  );
}

export function DashboardCharts({ dias, meses, medios }: { dias: SerieDia[]; meses: SerieMes[]; medios: Medio[] }) {
  const hayMedios = medios.some((m) => m.actual > 0);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Marco titulo="Ingresos y gastos diarios" desc="Mes seleccionado">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={dias} margin={margen}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="dia" {...ejes} />
            <YAxis {...ejes} tickFormatter={corto} />
            <Tooltip {...tip} labelFormatter={(d) => `Día ${d}`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="ingresos" name="Ingresos" fill={C.primary} radius={[3, 3, 0, 0]} />
            <Bar dataKey="gastos" name="Gastos" fill={C.bad} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Marco>

      <Marco titulo="Ingresos diarios vs. mes anterior" desc="Comparación día a día">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={dias} margin={margen}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="dia" {...ejes} />
            <YAxis {...ejes} tickFormatter={corto} />
            <Tooltip {...tip} labelFormatter={(d) => `Día ${d}`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Line type="monotone" dataKey="ingresos" name="Este mes" stroke={C.primary} strokeWidth={2.5} dot={false} />
            <Line type="monotone" dataKey="anterior" name="Mes anterior" stroke={C.accent} strokeWidth={2} strokeDasharray="4 4" dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </Marco>

      <Marco titulo="Ingresos, gastos y saldo mensual" desc="Comparación entre los meses del año">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={meses} margin={margen}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="mes" {...ejes} />
            <YAxis {...ejes} tickFormatter={corto} />
            <Tooltip {...tip} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="ingresos" name="Ingresos" fill={C.primary} radius={[4, 4, 0, 0]} />
            <Bar dataKey="gastos" name="Gastos" fill={C.bad} radius={[4, 4, 0, 0]} />
            <Line type="monotone" dataKey="saldo" name="Saldo" stroke={C.ok} strokeWidth={2.5} dot={{ r: 3 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </Marco>

      <Marco titulo="Evolución del saldo" desc="Saldo acumulado del mes (ingresos − gastos)">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={dias} margin={margen}>
            <defs>
              <linearGradient id="saldoGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--ok)" stopOpacity={0.35} />
                <stop offset="100%" stopColor="var(--ok)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="dia" {...ejes} />
            <YAxis {...ejes} tickFormatter={corto} />
            <Tooltip {...tip} labelFormatter={(d) => `Día ${d}`} />
            <Area type="monotone" dataKey="acumulado" name="Saldo acumulado" stroke={C.ok} strokeWidth={2.5} fill="url(#saldoGrad)" />
          </AreaChart>
        </ResponsiveContainer>
      </Marco>

      <Marco titulo="Distribución por medios de pago" desc="Mes seleccionado">
        {hayMedios ? (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={medios} dataKey="actual" nameKey="medio" innerRadius={55} outerRadius={90} paddingAngle={2} stroke="var(--surface)">
                {medios.map((m, i) => <Cell key={m.clave} fill={PALETA[i % PALETA.length]} />)}
              </Pie>
              <Tooltip {...tip} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        ) : <p className="flex h-full items-center justify-center text-muted">Sin ingresos en el mes.</p>}
      </Marco>

      <Marco titulo="Comparación entre medios de pago" desc="Mes seleccionado vs. mes anterior">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={medios} margin={margen}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="medio" {...ejes} />
            <YAxis {...ejes} tickFormatter={corto} />
            <Tooltip {...tip} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="actual" name="Este mes" fill={C.primary} radius={[4, 4, 0, 0]} />
            <Bar dataKey="anterior" name="Mes anterior" fill={C.accent} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Marco>
    </div>
  );
}
