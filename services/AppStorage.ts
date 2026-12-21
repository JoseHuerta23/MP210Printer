import { File, Paths } from 'expo-file-system';

export type PrintHistoryEntry = {
  id: string;
  filename: string;
  date: string;
  pages: number;
  success: boolean;
  uri?: string;
};

export type AppSettings = {
  defaultQuality: 'ask' | 'fast' | 'quality';
  bleDelayMs: number | null;
  autoConnect: boolean;
  paperFeed: 2 | 4 | 6 | 8;
  printerName: string;
  headerText: string;
  footerText: string;
  historyLimit: 25 | 50 | 100;
  theme: 'system' | 'light' | 'dark';
  savedDeviceId: string | null;
};

export const DEFAULT_SETTINGS: AppSettings = {
  defaultQuality: 'ask',
  bleDelayMs: null,
  autoConnect: false,
  paperFeed: 4,
  printerName: 'MP210',
  headerText: '',
  footerText: '',
  historyLimit: 50,
  theme: 'system',
  savedDeviceId: null,
};

function docFile(name: string): File {
  return new File(Paths.document, name);
}

async function readJSON<T>(name: string, fallback: T): Promise<T> {
  try {
    const f = docFile(name);
    if (!f.exists) return fallback;
    const text = await f.text();
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function writeJSON(name: string, data: unknown): void {
  docFile(name).write(JSON.stringify(data));
}

export async function loadSettings(): Promise<AppSettings> {
  const saved = await readJSON<Partial<AppSettings>>('settings.json', {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

export function saveSettings(s: AppSettings): void {
  writeJSON('settings.json', s);
}

export async function loadHistory(): Promise<PrintHistoryEntry[]> {
  return readJSON<PrintHistoryEntry[]>('print_history.json', []);
}

function entryPDFFile(entryId: string): File {
  return new File(Paths.document, `history_${entryId}.pdf`);
}

export async function savePDFForEntry(entryId: string, sourceUri: string): Promise<void> {
  try {
    const dest = entryPDFFile(entryId);
    if (dest.exists) dest.delete();
    await new File(sourceUri).copy(dest);
  } catch { /* no crítico */ }
}

export function getPDFForEntry(entryId: string): string | null {
  try {
    const f = entryPDFFile(entryId);
    return f.exists ? f.uri : null;
  } catch {
    return null;
  }
}

export function deletePDFForEntry(entryId: string): void {
  try {
    const f = entryPDFFile(entryId);
    if (f.exists) f.delete();
  } catch { /* no crítico */ }
}

export async function addHistoryEntry(entry: PrintHistoryEntry, limit = 50): Promise<void> {
  const prev = await loadHistory();
  const removed = prev.slice(limit - 1);
  for (const old of removed) deletePDFForEntry(old.id);
  writeJSON('print_history.json', [entry, ...prev].slice(0, limit));
}

export async function clearHistory(): Promise<void> {
  const prev = await loadHistory();
  for (const e of prev) deletePDFForEntry(e.id);
  writeJSON('print_history.json', []);
}

export async function saveLastPDF(sourceUri: string): Promise<void> {
  try {
    const dest = docFile('last_print.pdf');
    if (dest.exists) dest.delete();
    await new File(sourceUri).copy(dest);
  } catch { /* no crítico */ }
}

export function getLastPDF(): string | null {
  try {
    const f = docFile('last_print.pdf');
    return f.exists ? f.uri : null;
  } catch {
    return null;
  }
}

export function clearLastPDF(): void {
  try {
    const f = docFile('last_print.pdf');
    if (f.exists) f.delete();
  } catch { /* no crítico */ }
}
