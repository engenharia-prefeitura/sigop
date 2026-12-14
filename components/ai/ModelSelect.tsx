import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ModelChoice, ProviderId } from '../../lib/ai/types';
import { getPreset } from '../../lib/ai/providers';
import type { ModelCatalog } from './useModelCatalog';

interface Props {
  value: ModelChoice;
  onChange: (choice: ModelChoice) => void;
  catalog: ModelCatalog;
  disabled?: boolean;
  /** Abre o seletor ja filtrando so modelos com visao (usado pelo aviso de imagem). */
  openSignal?: number;
  visionOnlyDefault?: boolean;
}

const ModelSelect: React.FC<Props> = ({ value, onChange, catalog, disabled, openSignal, visionOnlyDefault }) => {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<ProviderId>(value.provider);
  const [q, setQ] = useState('');
  const [visionOnly, setVisionOnly] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const providers = useMemo<ProviderId[]>(() => {
    const ids = [...catalog.configured];
    if (!ids.includes(value.provider)) ids.unshift(value.provider);
    return ids;
  }, [catalog.configured, value.provider]);

  const openPicker = (onlyVision: boolean) => {
    setProvider(value.provider);
    setVisionOnly(onlyVision);
    setQ('');
    setOpen(true);
    catalog.load(value.provider, value.baseUrl);
  };

  // sinal externo (botao "Escolher modelo com visao")
  const lastSignal = useRef(openSignal);
  useEffect(() => {
    if (openSignal !== undefined && openSignal !== lastSignal.current) {
      lastSignal.current = openSignal;
      openPicker(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  const list = catalog.models[provider] ?? [];
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return list
      .filter(m => (!visionOnly || m.vision) && (!t || m.id.toLowerCase().includes(t) || (m.name || '').toLowerCase().includes(t)))
      .slice(0, 200);
  }, [list, q, visionOnly]);

  const currentVision = catalog.visionOf(value);
  const pick = (model: string) => {
    onChange({
      provider,
      model,
      ...(provider === 'custom' ? { baseUrl: provider === value.provider ? value.baseUrl : undefined } : {}),
    });
    setOpen(false);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openPicker(!!visionOnlyDefault))}
        title="Trocar o modelo de IA desta conversa"
        className="flex items-center gap-1 max-w-full rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-60"
      >
        <span className="material-symbols-outlined !text-sm">neurology</span>
        <span className="truncate">{value.model}</span>
        {currentVision === true && <span className="material-symbols-outlined !text-sm text-purple-600" title="Lê imagens">visibility</span>}
        {currentVision === false && (
          <span className="material-symbols-outlined !text-sm text-slate-400" title="Não lê imagens">visibility_off</span>
        )}
        <span className="material-symbols-outlined !text-sm">expand_less</span>
      </button>

      {open && (
        <div className="absolute bottom-full left-0 mb-1 z-30 w-[360px] max-w-[92vw] rounded-lg border border-slate-200 bg-white shadow-xl">
          <div className="p-2 space-y-2 border-b border-slate-200">
            {providers.length > 1 && (
              <select
                value={provider}
                onChange={e => {
                  const p = e.target.value as ProviderId;
                  setProvider(p);
                  catalog.load(p, p === value.provider ? value.baseUrl : undefined);
                }}
                className="w-full text-sm border border-slate-300 rounded px-2 py-1 bg-white"
              >
                {providers.map(p => (
                  <option key={p} value={p}>{getPreset(p).name}</option>
                ))}
              </select>
            )}
            <input
              autoFocus
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Pesquisar modelo..."
              className="w-full text-sm border border-slate-300 rounded px-2 py-1"
            />
            <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input type="checkbox" checked={visionOnly} onChange={e => setVisionOnly(e.target.checked)} />
              Só modelos que leem imagens
            </label>
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {catalog.loading[provider] && <li className="px-3 py-2 text-sm text-slate-500">Carregando modelos...</li>}
            {catalog.errors[provider] && !catalog.loading[provider] && (
              <li className="px-3 py-2 text-sm text-red-600">{catalog.errors[provider]}</li>
            )}
            {!catalog.loading[provider] && !catalog.errors[provider] && filtered.length === 0 && (
              <li className="px-3 py-2 text-sm text-slate-500">Nenhum modelo encontrado.</li>
            )}
            {filtered.map(m => {
              const selected = provider === value.provider && m.id === value.model;
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => pick(m.id)}
                    className={`w-full text-left px-3 py-1.5 text-sm hover:bg-slate-100 flex items-center gap-2 ${
                      selected ? 'font-bold text-primary' : 'text-slate-700'
                    }`}
                  >
                    <span className="truncate flex-1">{m.id}</span>
                    {m.vision && (
                      <span className="flex items-center gap-0.5 text-[10px] font-bold uppercase rounded bg-purple-100 text-purple-700 px-1.5 py-0.5">
                        <span className="material-symbols-outlined !text-xs">visibility</span>visão
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};

export default ModelSelect;
