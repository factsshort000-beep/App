import React, { useMemo, useState } from 'react';
import { Check, Search, Zap } from 'lucide-react';
import type { VpnNode, VpnProtocol } from '../types/vpn';

interface ServersViewProps {
  nodes: VpnNode[];
  selectedNode: VpnNode | null;
  onSelectNode: (node: VpnNode, autoConnect?: boolean) => void;
  onConnectFastest: () => void;
}

const PROTOCOL_FILTERS: Array<'All' | VpnProtocol> = ['All', 'WireGuard', 'Xray-VLESS', 'OpenVPN'];

export const ServersView: React.FC<ServersViewProps> = ({
  nodes,
  selectedNode,
  onSelectNode,
  onConnectFastest,
}) => {
  const [query, setQuery] = useState('');
  const [protocolFilter, setProtocolFilter] = useState<'All' | VpnProtocol>('All');

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return nodes.filter((node) => {
      if (protocolFilter !== 'All' && node.protocol !== protocolFilter) return false;
      if (!q) return true;
      return (
        node.city.toLowerCase().includes(q) ||
        node.country.toLowerCase().includes(q) ||
        node.name.toLowerCase().includes(q)
      );
    });
  }, [nodes, query, protocolFilter]);

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Servers</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Select a location by latency, load, or protocol.
          </p>
        </div>
        <button
          type="button"
          onClick={onConnectFastest}
          className="btn-3d-primary h-11 px-4 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Zap className="w-4 h-4" />
          <span>Fastest Server (Auto-Select)</span>
        </button>
      </div>

      {/* Pure White 3D Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search country or city..."
          className="surface-3d w-full h-12 pl-11 pr-4 rounded-2xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
        />
      </div>

      {/* Protocol Filter Bar */}
      <div className="grid grid-cols-4 gap-2">
        {PROTOCOL_FILTERS.map((proto) => {
          const active = protocolFilter === proto;
          return (
            <button
              key={proto}
              type="button"
              onClick={() => setProtocolFilter(proto)}
              className={`h-10 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap px-2 ${
                active ? 'btn-3d-primary' : 'btn-3d-white text-slate-700'
              }`}
            >
              {proto}
            </button>
          );
        })}
      </div>

      {/* Server Nodes 3D Cards */}
      <div className="space-y-3">
        {filteredNodes.length === 0 ? (
          <div className="surface-3d rounded-2xl p-8 text-center">
            <p className="text-sm text-slate-600">No servers match your search.</p>
          </div>
        ) : (
          filteredNodes.map((node) => {
            const isSelected = selectedNode?.id === node.id;
            const isOnline = node.status === 'online';
            const pingColor =
              node.latencyMs < 50
                ? 'text-emerald-600'
                : node.latencyMs < 110
                  ? 'text-amber-600'
                  : 'text-rose-600';

            return (
              <div
                key={node.id}
                className={`surface-3d rounded-2xl p-4 flex items-center justify-between gap-3 ${
                  isSelected ? 'ring-2 ring-sky-500/50' : ''
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center font-mono text-xs font-bold text-slate-800 shrink-0">
                    {node.countryCode}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900 truncate">
                        {node.city}, {node.country}
                      </h2>
                      <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                        {node.protocol}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-3">
                      <span className={`text-xs font-mono tabular-nums font-semibold ${pingColor}`}>
                        {node.latencyMs} ms
                      </span>
                      <div className="flex items-center gap-1.5 flex-1 max-w-[120px]">
                        <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-sky-500"
                            style={{ width: `${Math.min(100, Math.max(8, node.loadPercent))}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500">
                          {node.loadPercent}%
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => onSelectNode(node, true)}
                  className={`min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                    isSelected ? 'btn-3d-primary' : 'btn-3d-white'
                  }`}
                >
                  {isSelected && <Check className="w-3.5 h-3.5" />}
                  <span>{!isOnline ? node.status : isSelected ? 'Selected' : 'Select'}</span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
