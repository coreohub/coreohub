import React from 'react';
import { Ticket } from 'lucide-react';
import { totalSessionSales, type SessionSalesRow } from '../utils/sessionSales';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Ingressos vendidos por sessão + total do espetáculo. */
const SessionSalesTable: React.FC<{ rows: SessionSalesRow[] }> = ({ rows }) => {
  const total = totalSessionSales(rows);
  const th = 'px-3 sm:px-6 py-3 text-[9px] font-black uppercase tracking-widest text-slate-400';
  const td = 'px-3 sm:px-6 py-3 text-xs tabular-nums text-right text-slate-900 dark:text-white';

  return (
    <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/5 rounded-3xl overflow-hidden">
      <div className="p-6 border-b border-slate-200 dark:border-white/5 flex items-center gap-3">
        <div className="p-2 bg-[#ff0068]/10 text-[#ff0068] rounded-xl border border-[#ff0068]/20">
          <Ticket size={16} />
        </div>
        <div>
          <h2 className="text-sm font-black uppercase text-slate-900 dark:text-white tracking-tight italic">Ingressos por sessão</h2>
          <p className="text-[10px] text-slate-500">Ingressos pagos e não estornados</p>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="text-center py-10 text-[10px] text-slate-400 uppercase font-black">Sem dados de venda ainda</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-100 dark:border-white/5">
                <th className={`${th} text-left`}>Sessão</th>
                <th className={`${th} text-right`}>Vendidos</th>
                <th className={`${th} text-right hidden sm:table-cell`}>Receita</th>
                <th className={`${th} text-right`}>Você recebe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="px-3 sm:px-6 py-3 text-xs font-black text-slate-900 dark:text-white">{r.label}</td>
                  <td className={td}>{r.vendidos}</td>
                  <td className={`${td} hidden sm:table-cell`}>{brl(r.receita)}</td>
                  <td className={td}>{brl(r.liquido)}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 dark:bg-white/5">
                <td className="px-3 sm:px-6 py-3 text-[10px] font-black uppercase tracking-widest text-slate-500">Total</td>
                <td className={`${td} font-black`}>{total.vendidos}</td>
                <td className={`${td} font-black hidden sm:table-cell`}>{brl(total.receita)}</td>
                <td className={`${td} font-black`}>{brl(total.liquido)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default SessionSalesTable;
