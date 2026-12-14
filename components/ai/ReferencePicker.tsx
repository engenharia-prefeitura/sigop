import React, { useEffect, useRef, useState } from 'react';
import type { DocReader, DocSummary } from '../../lib/ai/types';

export interface RefChoice {
  id: string;
  title: string;
  role: 'contexto' | 'modelo';
}

interface Props {
  reader: DocReader;
  value: RefChoice[];
  onChange: (refs: RefChoice[]) => void;
  disabled?: boolean;
  currentDocumentId?: string | null;
}

const MAX_REFS = 5;

/** Escolha de documentos do SIGOP como "contexto" (fatos) ou "modelo" (estrutura e estilo). */
const ReferencePicker: React.FC<Props> = ({ reader, value, onChange, disabled, currentDocumentId }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<DocSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const list = await reader.search({ texto: q, limite: 15 });
        if (alive) setResults(list.filter(d => d.id !== currentDocumentId));
      } catch (e: any) {
        if (alive) setError(e?.message || 'Falha ao buscar documentos.');
      } finally {
        if (alive) setLoading(false);
      }
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [open, q, reader, currentDocumentId]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  const add = async (d: DocSummary) => {
    if (value.some(v => v.id === d.id) || value.length >= MAX_REFS) return;
    setError(null);
    try {
      await reader.load(d.id); // deixa o documento em cache para o resumo do prompt
      onChange([...value, { id: d.id, title: d.title, role: 'contexto' }]);
    } catch (e: any) {
      setError(e?.message || 'Não foi possível abrir o documento.');
    }
  };

  return (
    <div className="relative" ref={ref}>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(o => !o)}
          title="Usar outros documentos do SIGOP como referência"
          className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-60"
        >
          <span className="material-symbols-outlined !text-sm">library_books</span>
          Usar como referência{value.length > 0 && ` (${value.length})`}
        </button>
        {value.map(r => (
          <span key={r.id} className="flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-1 text-[11px] text-slate-700 max-w-[260px]">
            <span className="truncate" title={r.title}>{r.title}</span>
            <select
              value={r.role}
              disabled={disabled}
              onChange={e => onChange(value.map(v => (v.id === r.id ? { ...v, role: e.target.value as RefChoice['role'] } : v)))}
              className="bg-transparent text-[11px] border-0 p-0 focus:ring-0"
              title="Contexto: extrair fatos. Modelo: copiar estrutura e estilo."
            >
              <option value="contexto">contexto</option>
              <option value="modelo">modelo</option>
            </select>
            <button type="button" disabled={disabled} onClick={() => onChange(value.filter(v => v.id !== r.id))} title="Remover referência">
              <span className="material-symbols-outlined !text-sm">close</span>
            </button>
          </span>
        ))}
      </div>

      {open && (
        <div className="absolute bottom-full left-0 mb-1 z-30 w-[360px] max-w-[92vw] rounded-lg border border-slate-200 bg-white shadow-xl">
          <div className="p-2 border-b border-slate-200">
            <input
              autoFocus
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Pesquisar documento pelo título..."
              className="w-full text-sm border border-slate-300 rounded px-2 py-1"
            />
            {value.length >= MAX_REFS && <p className="text-xs text-amber-700 mt-1">Máximo de {MAX_REFS} referências.</p>}
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {loading && <li className="px-3 py-2 text-sm text-slate-500">Buscando...</li>}
            {error && <li className="px-3 py-2 text-sm text-red-600">{error}</li>}
            {!loading && !error && results.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">Nenhum documento encontrado.</li>}
            {results.map(d => {
              const added = value.some(v => v.id === d.id);
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    disabled={added || value.length >= MAX_REFS}
                    onClick={() => add(d)}
                    className="w-full text-left px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-50"
                  >
                    <span className="block truncate text-slate-800">{d.title}</span>
                    <span className="block text-[11px] text-slate-500">
                      {[d.typeName, d.eventDate, added ? 'já adicionado' : ''].filter(Boolean).join(' · ')}
                    </span>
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

export default ReferencePicker;
