import { supabase } from '../supabase';
import type { DocReader, DocSearchQuery, DocSummary, LoadedDoc, DocSection } from './types';

/**
 * Leitura de outros documentos do SIGOP para a IA.
 * Usa o cliente Supabase AUTENTICADO do usuario (as politicas RLS valem) e nunca a service role.
 * Somente leitura.
 */

const clean = (s: string) => s.replace(/[%_,()]/g, ' ').trim();

let typesCache: { id: string; name: string }[] | null = null;
async function documentTypes(): Promise<{ id: string; name: string }[]> {
  if (typesCache) return typesCache;
  const { data, error } = await supabase.from('document_types').select('id, name');
  if (error) throw new Error(error.message);
  typesCache = (data || []) as { id: string; name: string }[];
  return typesCache;
}

function toSummary(row: any, types: { id: string; name: string }[]): DocSummary {
  const t = types.find(x => x.id === row.document_type_id);
  return {
    id: String(row.id),
    title: row.title || '(sem título)',
    typeName: t?.name || row.type || '',
    eventDate: row.event_date ? String(row.event_date).slice(0, 10) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at).slice(0, 10) : undefined,
    status: row.status || undefined,
  };
}

export function createDocReader(): DocReader {
  const cache = new Map<string, LoadedDoc>();

  return {
    async search(q: DocSearchQuery): Promise<DocSummary[]> {
      const types = await documentTypes();
      let query = supabase
        .from('documents')
        .select('id, title, type, document_type_id, event_date, updated_at, status')
        .order('updated_at', { ascending: false })
        .limit(Math.min(Math.max(q.limite ?? 20, 1), 50));
      if (q.texto && clean(q.texto)) query = query.ilike('title', `%${clean(q.texto)}%`);
      if (q.tipo && clean(q.tipo)) {
        const t = clean(q.tipo).toLowerCase();
        const ids = types.filter(x => x.name.toLowerCase().includes(t)).map(x => x.id);
        if (!ids.length) return [];
        query = query.in('document_type_id', ids);
      }
      if (q.de) query = query.gte('event_date', q.de);
      if (q.ate) query = query.lte('event_date', q.ate);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data || []).map(r => toSummary(r, types));
    },

    async load(id: string): Promise<LoadedDoc> {
      const hit = cache.get(id);
      if (hit) return hit;
      const types = await documentTypes();
      const { data, error } = await supabase
        .from('documents')
        .select('id, title, type, document_type_id, event_date, updated_at, status, description, content')
        .eq('id', id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error('Documento não encontrado ou sem permissão de leitura.');
      const raw = Array.isArray((data as any).content?.sections) ? (data as any).content.sections : [];
      const sections: DocSection[] = raw.map((s: any, i: number) => ({
        id: typeof s.id === 'number' ? s.id : i + 1,
        title: String(s.title ?? ''),
        type: s.type === 'photos' ? 'photos' : 'text',
        content: String(s.content ?? ''),
        items: Array.isArray(s.items)
          ? s.items.map((p: any, j: number) => ({ id: typeof p.id === 'number' ? p.id : j + 1, url: String(p.url ?? ''), caption: String(p.caption ?? '') }))
          : [],
      }));
      const doc: LoadedDoc = { ...toSummary(data, types), description: String((data as any).description ?? ''), sections };
      cache.set(id, doc);
      return doc;
    },

    cached: id => cache.get(id),
  };
}
