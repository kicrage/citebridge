import Dexie, { type Table } from 'dexie';
import { detectIds } from '@/core/ids/detect';
import type { Clip, Passage } from '@/core/model/passage';
import type { CiteRecord } from '@/core/model/record';

export interface StoredRecord {
  key: string;
  /** ソースから組み立てた値 */
  record: CiteRecord;
  /** 利用者の修正（ソースの再取得で消えないよう別に持つ） */
  overrides?: Partial<CiteRecord>;
  errors?: { source: string; message: string }[];
  updatedAt: string;
}

/** 取得した生レスポンス（同じ URL への再要求を避ける） */
export interface RawEntry {
  url: string;
  body: string;
  fetchedAt: number;
  expiresAt: number;
}

export class CitebridgeDB extends Dexie {
  records!: Table<StoredRecord, string>;
  raw!: Table<RawEntry, string>;
  passages!: Table<Passage, string>;
  clips!: Table<Clip, string>;

  constructor() {
    super('citebridge');
    this.version(1).stores({
      records: 'key, updatedAt',
      raw: 'url, expiresAt',
      passages: 'id, recordKey, capturedAt',
      clips: 'recordKey, addedAt, *tags',
    });
  }
}

export const db = new CitebridgeDB();

export async function saveRecord(record: CiteRecord, errors?: StoredRecord['errors']): Promise<void> {
  const prev = await db.records.get(record.key);
  await db.records.put({ key: record.key, record, overrides: prev?.overrides, errors, updatedAt: new Date().toISOString() });
}

/** 資料箱に入れる（既にあれば何もしない） */
export async function addClip(recordKey: string, memo?: string): Promise<void> {
  if (await db.clips.get(recordKey)) return;
  await db.clips.put({ recordKey, tags: [], memo, addedAt: new Date().toISOString() });
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * 一節を保存する。同じ出典に空白の違いを除いて同じ文があれば、新しく作らずそれを返す
 * （同じ箇所を選んで何度も保存しても溜まらないように）。
 */
export async function savePassageText(recordKey: string, text: string, sourceUrl?: string): Promise<Passage> {
  const body = text.trim();
  const same = (await db.passages.where('recordKey').equals(recordKey).toArray()).find((p) => squash(p.text) === squash(body));
  if (same) return same;
  const koma = sourceUrl ? detectIds(sourceUrl).find((d) => d.type === 'ndldc')?.extra?.koma : undefined;
  const p: Passage = {
    id: crypto.randomUUID(),
    recordKey,
    text: body,
    ...(koma ? { page: String(koma), pageKind: 'koma' as const } : { pageKind: 'p' as const }),
    ...(sourceUrl ? { sourceUrl } : {}),
    capturedAt: new Date().toISOString(),
  };
  await db.passages.put(p);
  return p;
}

/** 一節もメモもタグも無いクリップ（取り込んだだけで溜まったもの）の一覧 */
export async function emptyClips(): Promise<Clip[]> {
  const clips = await db.clips.toArray();
  const withPassage = new Set((await db.passages.orderBy('recordKey').uniqueKeys()) as string[]);
  return clips.filter((c) => !withPassage.has(c.recordKey) && !c.memo?.trim() && !c.tags.length);
}

/** 一節もメモも無いクリップを消す。文献の記録（records）は残るので、あとでまた取得できる。消した件数を返す */
export async function pruneEmptyClips(): Promise<number> {
  const list = await emptyClips();
  await db.clips.bulkDelete(list.map((c) => c.recordKey));
  return list.length;
}

/** クリップとその一節をまとめて消す。取り消せるよう、消したものを返す */
export async function removeClip(recordKey: string): Promise<{ clip?: Clip; passages: Passage[] }> {
  return db.transaction('rw', db.clips, db.passages, async () => {
    const clip = await db.clips.get(recordKey);
    const passages = await db.passages.where('recordKey').equals(recordKey).toArray();
    await db.clips.delete(recordKey);
    await db.passages.where('recordKey').equals(recordKey).delete();
    return { clip, passages };
  });
}

/** removeClip の取り消し */
export async function restoreClip(removed: { clip?: Clip; passages: Passage[] }): Promise<void> {
  await db.transaction('rw', db.clips, db.passages, async () => {
    if (removed.clip) await db.clips.put(removed.clip);
    await db.passages.bulkPut(removed.passages);
  });
}

/** 書き出し（バックアップ・別ブラウザへの移行用）。生レスポンスは含めない */
export async function exportData() {
  return {
    format: 'citebridge-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    records: await db.records.toArray(),
    clips: await db.clips.toArray(),
    passages: await db.passages.toArray(),
  };
}

export async function importData(data: Awaited<ReturnType<typeof exportData>>): Promise<number> {
  if (data?.format !== 'citebridge-export') throw new Error('Citebridge の書き出しファイルではありません');
  await db.transaction('rw', db.records, db.clips, db.passages, async () => {
    await db.records.bulkPut(data.records);
    await db.clips.bulkPut(data.clips);
    await db.passages.bulkPut(data.passages);
  });
  return data.records.length;
}

export async function purgeExpiredRaw(now = Date.now()): Promise<number> {
  return db.raw.where('expiresAt').below(now).delete();
}
