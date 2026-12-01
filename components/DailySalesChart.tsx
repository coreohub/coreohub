import React from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import type { DailySalesRow } from '../utils/dailySales';

const brl = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;

const dayDate = (day: string) => new Date(`${day}T12:00:00`);
const shortDay = (day: string) => dayDate(day).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const longDay = (day: string) => dayDate(day).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });

const DayTooltip = ({ active, payload }: any) => {
  const row: DailySalesRow | undefined = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 px-3 py-2 shadow-lg">
      <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">{longDay(row.day)}</p>
      <p className="text-sm font-black text-slate-900 dark:text-white">{brl(row.receita)}</p>
      <p className="text-[11px] text-slate-500">{row.vendidos} {row.vendidos === 1 ? 'ingresso' : 'ingressos'}</p>
    </div>
  );
};

const DailySalesChart: React.FC<{ rows: DailySalesRow[] }> = ({ rows }) => {
  if (rows.length === 0) {
    return <p className="text-center py-10 text-[10px] text-slate-400 uppercase font-black">Sem ingressos pagos ainda</p>;
  }
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 12, right: 16, bottom: 0, left: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.2} />
          <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={16} interval="preserveStartEnd" tickLine={false} tick={{ fontSize: 10, fontWeight: 900, fill: '#94a3b8' }} />
          <YAxis width={72} axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 900, fill: '#94a3b8' }} tickFormatter={(v) => `R$ ${Number(v).toLocaleString('pt-BR')}`} />
          <Tooltip content={<DayTooltip />} cursor={{ fill: '#94a3b8', fillOpacity: 0.12 }} />
          <Bar dataKey="receita" name="Receita" fill="#ff0068" radius={[4, 4, 0, 0]} maxBarSize={32} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export default DailySalesChart;
