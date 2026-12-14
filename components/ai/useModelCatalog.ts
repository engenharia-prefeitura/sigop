import { useCallback, useEffect, useRef, useState } from 'react';
import { keyStatus, listModels } from '../../lib/ai/client';
import type { KeyStatus, ModelChoice, ModelInfo, ProviderId } from '../../lib/ai/types';

/**
 * Catalogo de modelos para o seletor do chat: provedores com chave configurada
 * e lista de modelos de cada um (carregada sob demanda e guardada em cache).
 */
export function useModelCatalog(enabled: boolean) {
  const [statuses, setStatuses] = useState<KeyStatus[]>([]);
  const [models, setModels] = useState<Partial<Record<ProviderId, ModelInfo[]>>>({});
  const [loading, setLoading] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [errors, setErrors] = useState<Partial<Record<ProviderId, string>>>({});
  const requested = useRef<Set<ProviderId>>(new Set());
  const statusesRef = useRef<KeyStatus[]>([]);
  statusesRef.current = statuses;

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    keyStatus()
      .then(s => alive && setStatuses(s))
      .catch(() => {
        /* o seletor continua funcionando so com o modelo atual */
      });
    return () => {
      alive = false;
    };
  }, [enabled]);

  const configured = statuses.filter(s => s.configured).map(s => s.provider);

  const load = useCallback(async (provider: ProviderId, baseUrl?: string, force = false) => {
    if (!force && requested.current.has(provider)) return;
    requested.current.add(provider);
    const base = baseUrl ?? (provider === 'custom' ? statusesRef.current.find(s => s.provider === 'custom')?.baseUrl : undefined);
    setLoading(m => ({ ...m, [provider]: true }));
    setErrors(m => ({ ...m, [provider]: undefined }));
    try {
      const list = await listModels(provider, base);
      list.sort((a, b) => a.id.localeCompare(b.id));
      setModels(m => ({ ...m, [provider]: list }));
    } catch (e: any) {
      requested.current.delete(provider);
      setErrors(m => ({ ...m, [provider]: e?.message || 'Falha ao buscar modelos.' }));
    } finally {
      setLoading(m => ({ ...m, [provider]: false }));
    }
  }, []);

  /** true/false se a lista do provedor diz; undefined se ainda nao se sabe. */
  const visionOf = useCallback(
    (choice?: ModelChoice | null): boolean | undefined => {
      if (!choice) return undefined;
      return models[choice.provider]?.find(m => m.id === choice.model)?.vision;
    },
    [models]
  );

  return { configured, models, loading, errors, load, visionOf };
}

export type ModelCatalog = ReturnType<typeof useModelCatalog>;
