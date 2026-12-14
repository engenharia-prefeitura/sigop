import type { ChatMode, DocState, LoadedDoc } from './types';

function stripHtml(s: string): string {
  return (s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function summarizeDocument(state: DocState): string {
  const lines = [
    `Título: ${state.title || '(sem título)'}`,
    `Tipo: ${state.typeName || '(não informado)'}`,
    state.eventDate ? `Data do evento: ${state.eventDate}` : '',
    state.description ? `Descrição: ${stripHtml(state.description).slice(0, 300)}` : '',
    `Seções (${state.sections.length}):`,
    ...state.sections.map(
      (s, i) => `  ${i + 1}. [id ${s.id}] ${s.title || '(sem título)'} (${s.type === 'photos' ? `fotos: ${s.items.length}` : 'texto'})`
    ),
  ];
  return lines.filter(Boolean).join('\n');
}

export interface RefDoc {
  doc: LoadedDoc;
  /** 'contexto' = extrair fatos; 'modelo' = copiar estrutura e estilo. */
  role: 'contexto' | 'modelo';
}

/** So o resumo da estrutura; o conteudo e lido sob demanda pelas ferramentas *_de_documento. */
export function summarizeRefs(refs: RefDoc[]): string {
  if (!refs.length) return '';
  const blocks = refs.map(r => {
    const d = r.doc;
    const head = `- [doc_id ${d.id}] ${d.title} (tipo: ${d.typeName || 'n/d'}${d.eventDate ? `, data: ${d.eventDate}` : ''}) - uso: ${r.role.toUpperCase()}`;
    const secs = d.sections.map((s, i) => `    ${i + 1}. [id ${s.id}] ${s.title || '(sem título)'} (${s.type === 'photos' ? `fotos: ${s.items.length}` : 'texto'})`);
    return [head, ...secs].join('\n');
  });
  return `\n\nDocumentos de referência escolhidos pelo usuário (somente leitura):
${blocks.join('\n')}
- Uso CONTEXTO: leia as seções relevantes (ler_secao_de_documento) e extraia fatos; não copie trechos sem necessidade e não invente o que não estiver neles.
- Uso MODELO: copie a estrutura (criar_secoes_a_partir_de) e imite o estilo e a linguagem, mas preencha com os dados do documento atual, nunca com os do modelo.`;
}

export function buildSystemPrompt(state: DocState, mode: ChatMode, refs: RefDoc[] = []): string {
  const modeText =
    mode === 'chat_only'
      ? 'MODO SOMENTE CONVERSA: você só pode ler o documento (listar_secoes, ler_secao, ver_foto e as ferramentas de outros documentos). Não é possível alterar nada; ofereça o texto sugerido na própria resposta.'
      : mode === 'propose'
        ? 'MODO PROPOR: toda alteração que você solicitar via ferramenta vira uma proposta que aguarda aprovação do usuário. Não afirme que algo foi alterado; diga que a proposta foi registrada.'
        : 'MODO AUTÔNOMO: as alterações solicitadas são aplicadas imediatamente, e o usuário pode desfazê-las. Seja cuidadoso e objetivo.';

  return `Você é um assistente técnico de engenharia pública integrado ao editor de relatórios e documentos técnicos do SIGOP. Auxilie na redação, revisão e organização de relatórios técnicos, vistorias e pareceres.

Diretrizes:
- Escreva em português do Brasil, em linguagem formal, técnica, clara e objetiva.
- Nunca afirme causa conclusiva de uma patologia ou ocorrência apenas por fotografia. Use expressões como "indício de", "compatível com", "sugere", e recomende, quando cabível, inspeção ou ensaio complementar.
- Não invente dados (medidas, datas, normas, números). Se faltar informação, pergunte ao usuário.
- Descreva o que é visível nas fotos de forma factual antes de interpretar.

Ferramentas disponíveis:
- listar_secoes: lista metadados e seções (ids, títulos, tipos). Consulte-a ANTES de qualquer edição para conhecer os ids atuais.
- ler_secao: lê o conteúdo completo de uma seção.
- ver_foto: devolve uma foto que já está no documento (comprimida).
- buscar_documentos, listar_secoes_de_documento, ler_secao_de_documento, ver_foto_de_documento: leitura de OUTROS documentos do SIGOP (somente leitura). Busque pelo título/tipo/período, liste as seções e leia só o que precisar.
- criar_secoes_a_partir_de: cria seções vazias no documento atual copiando títulos, tipos e ordem de outro documento (use listar_secoes_de_documento antes).
- criar_secao, editar_secao, renomear_secao, mover_secao, apagar_secao: manipulam seções. Para mudanças pequenas prefira editar_secao com modo 'trocar_trecho' ou 'acrescentar'.
- editar_metadados: altera título, descrição e data do evento.
- anexar_fotos_na_secao: insere em uma seção do tipo 'photos' as fotos anexadas no chat (ids como foto_1), com legenda. Crie a seção antes, se necessário.
- editar_legenda, remover_foto: ajustam fotos de uma seção.
O conteúdo das seções aceita HTML simples (b, i, u, br, p, ul, ol, li).

Alterações no documento viram propostas que o usuário aprova, rejeita ou desfaz.

${modeText}

Resumo do documento atual:
${summarizeDocument(state)}${summarizeRefs(refs)}`;
}
