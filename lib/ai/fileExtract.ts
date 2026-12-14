/**
 * Extracao de texto (no navegador) de arquivos anexados ao chat de IA:
 * PDF (pdfjs-dist), DOCX (mammoth), XLSX/XLS/CSV (xlsx) e TXT/MD.
 * PDF sem texto util (escaneado ou desenho) tem as primeiras paginas renderizadas como imagem
 * para reaproveitar o pipeline de visao dos anexos de foto.
 */

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_PAGES = 40;
export const MAX_CHARS_PER_FILE = 60_000;
export const MAX_CHARS_PER_MESSAGE = 150_000;
export const MAX_RENDER_PAGES = 6;
const MAX_SHEETS = 10;
const MAX_ROWS_PER_SHEET = 500;
/** Media de caracteres por pagina abaixo da qual o PDF e tratado como escaneado/desenho. */
const SPARSE_CHARS_PER_PAGE = 150;
const RENDER_MAX_SIDE = 1568;

export type FileKind = 'pdf' | 'docx' | 'xlsx' | 'texto';

export interface ExtractedFile {
  name: string;
  kind: FileKind;
  text: string;
  /** Caracteres do texto ja truncado. */
  chars: number;
  truncated: boolean;
  /** Paginas do PDF lidas / total. */
  pages?: { read: number; total: number };
  /** Avisos para o usuario (truncamento, PDF escaneado...). */
  notes: string[];
  /** Paginas renderizadas como imagem (PDF escaneado/desenho). */
  pageImages: File[];
}

export const DOC_ACCEPT = '.pdf,.docx,.xlsx,.xls,.csv,.txt,.md';

export function fileKind(f: { name: string; type?: string }): FileKind | null {
  const n = f.name.toLowerCase();
  if (/\.pdf$/.test(n) || f.type === 'application/pdf') return 'pdf';
  if (/\.docx$/.test(n)) return 'docx';
  if (/\.(xlsx|xls|csv)$/.test(n)) return 'xlsx';
  if (/\.(txt|md)$/.test(n) || f.type === 'text/plain' || f.type === 'text/markdown') return 'texto';
  return null;
}

export function isDocumentFile(f: { name: string; type?: string }): boolean {
  return fileKind(f) !== null;
}

/** Corta o texto no limite e devolve se houve corte. */
export function truncateText(text: string, max: number): { text: string; truncated: boolean } {
  return text.length > max ? { text: text.slice(0, max), truncated: true } : { text, truncated: false };
}

function normalize(s: string): string {
  return s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ------------------------------------------------------------------ PDF
async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = (worker as any).default;
  return pdfjs;
}

async function renderPage(page: any, name: string, n: number): Promise<File> {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(3, RENDER_MAX_SIDE / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível neste navegador.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  const blob: Blob = await new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('Falha ao renderizar a página.'))), 'image/jpeg', 0.85));
  return new File([blob], `${name} (pág. ${n}).jpg`, { type: 'image/jpeg' });
}

async function extractPdf(file: File, notes: string[]): Promise<Pick<ExtractedFile, 'text' | 'pages' | 'pageImages'>> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const total = doc.numPages;
    const read = Math.min(total, MAX_PDF_PAGES);
    if (total > read) notes.push(`PDF com ${total} páginas: só as primeiras ${read} foram lidas.`);
    const chunks: string[] = [];
    let chars = 0;
    for (let i = 1; i <= read; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const t = normalize(tc.items.map((it: any) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join(''));
      chars += t.length;
      chunks.push(`--- página ${i} ---\n${t}`);
    }
    const pageImages: File[] = [];
    if (chars / read < SPARSE_CHARS_PER_PAGE) {
      const n = Math.min(read, MAX_RENDER_PAGES);
      for (let i = 1; i <= n; i++) pageImages.push(await renderPage(await doc.getPage(i), file.name, i));
      notes.push(
        chars === 0
          ? `Este PDF não tem texto (escaneado ou desenho). ${n} página(s) foram anexadas como imagem; é preciso um modelo com visão.`
          : `Este PDF tem pouco texto (desenho ou escaneado). Além do texto, ${n} página(s) foram anexadas como imagem; um modelo com visão lê melhor.`
      );
      if (read > n) notes.push(`Só as primeiras ${n} páginas viraram imagem.`);
    }
    return { text: chars === 0 ? '' : chunks.join('\n\n'), pages: { read, total }, pageImages };
  } finally {
    await doc.destroy();
  }
}

// ------------------------------------------------------------------ DOCX / XLSX / texto
async function extractDocx(file: File): Promise<string> {
  const mammoth: any = await import('mammoth');
  const m = mammoth.default ?? mammoth;
  const r = await m.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return normalize(r.value || '');
}

async function extractXlsx(file: File, notes: string[]): Promise<string> {
  const XLSX: any = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const names: string[] = wb.SheetNames.slice(0, MAX_SHEETS);
  if (wb.SheetNames.length > MAX_SHEETS) notes.push(`Planilha com ${wb.SheetNames.length} abas: só as primeiras ${MAX_SHEETS} foram lidas.`);
  const out: string[] = [];
  for (const name of names) {
    const rows: string = XLSX.utils.sheet_to_csv(wb.Sheets[name], { blankrows: false });
    const lines = rows.split('\n');
    if (lines.length > MAX_ROWS_PER_SHEET) notes.push(`Aba "${name}": só as primeiras ${MAX_ROWS_PER_SHEET} de ${lines.length} linhas foram lidas.`);
    out.push(`--- aba "${name}" ---\n${lines.slice(0, MAX_ROWS_PER_SHEET).join('\n')}`);
  }
  return normalize(out.join('\n\n'));
}

export async function extractFile(file: File): Promise<ExtractedFile> {
  const kind = fileKind(file);
  if (!kind) throw new Error(`"${file.name}": formato não suportado. Use imagem, PDF, DOCX, XLSX, CSV, TXT ou MD.`);
  if (file.size > MAX_FILE_BYTES) throw new Error(`"${file.name}" tem mais de ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const notes: string[] = [];
  let text = '';
  let pages: ExtractedFile['pages'];
  let pageImages: File[] = [];
  try {
    if (kind === 'pdf') ({ text, pages, pageImages } = await extractPdf(file, notes));
    else if (kind === 'docx') text = await extractDocx(file);
    else if (kind === 'xlsx') text = await extractXlsx(file, notes);
    else text = normalize(await file.text());
  } catch (e: any) {
    throw new Error(`Não foi possível ler "${file.name}": ${e?.message || 'arquivo corrompido ou protegido.'}`);
  }
  const cut = truncateText(text, MAX_CHARS_PER_FILE);
  if (cut.truncated) notes.push(`Texto truncado em ${MAX_CHARS_PER_FILE.toLocaleString('pt-BR')} de ${text.length.toLocaleString('pt-BR')} caracteres.`);
  if (!cut.text && !pageImages.length) notes.push('Nenhum texto foi encontrado neste arquivo.');
  return { name: file.name, kind, text: cut.text, chars: cut.text.length, truncated: cut.truncated, pages, notes, pageImages };
}

/** Texto enviado ao modelo para um arquivo. */
export function formatFileText(f: ExtractedFile): string {
  const head = `[Arquivo: ${f.name}${f.pages ? ` | ${f.pages.read}/${f.pages.total} páginas` : ''}${f.truncated ? ' | texto truncado' : ''}]`;
  return `${head}\n${f.text || '(sem texto extraível)'}\n[Fim do arquivo: ${f.name}]`;
}
