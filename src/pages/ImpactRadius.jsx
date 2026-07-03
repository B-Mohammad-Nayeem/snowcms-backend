import React, { useState, useMemo } from 'react';
import DependencyTree from '../components/DependencyTree';
import { useScanStore } from '../store/scanStore';
import { Network, ChevronDown } from 'lucide-react';

export default function ImpactRadius() {
  const { data } = useScanStore();
  
  const availableTables = useMemo(() => {
    if (!data) return [];
    const tables = new Set();
    if (data.brByTable) Object.keys(data.brByTable).forEach(t => tables.add(t));
    if (data.csByTable) Object.keys(data.csByTable).forEach(t => tables.add(t));
    if (data.upByTable) Object.keys(data.upByTable).forEach(t => tables.add(t));
    return Array.from(tables).sort();
  }, [data]);

  const [selectedTable, setSelectedTable] = useState(availableTables[0] || 'incident');

  // Update selectedTable if data changes and it's not in the new list
  React.useEffect(() => {
    if (availableTables.length > 0 && !availableTables.includes(selectedTable)) {
      setSelectedTable(availableTables[0]);
    }
  }, [availableTables, selectedTable]);

  return (
    <div className="w-full min-h-[100dvh] p-4 md:p-8 flex flex-col gap-6 animate-fade-in text-text-1">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-glass-surface border border-glass-border rounded-xl">
            <Network className="text-primary" size={24} />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Impact Radius</h1>
            <p className="text-sm text-text-3">Analyze downstream architectural risk and component blast radii.</p>
          </div>
        </div>

        {data && availableTables.length > 0 && (
          <div className="relative shrink-0">
            <select
              value={selectedTable}
              onChange={(e) => setSelectedTable(e.target.value)}
              className="appearance-none w-full md:w-64 bg-glass border border-glass-border text-text-1 text-sm rounded-xl pl-4 pr-10 py-2.5 outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20 transition-all font-mono"
            >
              {availableTables.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <ChevronDown size={14} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-text-3 pointer-events-none" />
          </div>
        )}
      </div>
      
      {data ? (
        <div className="flex-1 rounded-2xl overflow-visible relative">
          <DependencyTree 
            data={data}
            selectedTable={selectedTable}
          />
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-glass-border rounded-2xl bg-black/20 text-text-3">
          <Network size={48} className="mb-4 opacity-50" />
          <p>No instance connected or indexed yet.</p>
          <p className="text-xs mt-2 opacity-50">Connect an instance in the Dashboard to map dependencies.</p>
        </div>
      )}
    </div>
  );
}
