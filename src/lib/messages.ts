import type { DetectedId } from '@/core/ids/types';
import type { CiteRecord } from '@/core/model/record';

/** サイドパネル・ポップアップ → background */
export type BgRequest =
  | { type: 'resolve'; input: string; id?: DetectedId; bypassCache?: boolean }
  | { type: 'capture-tab'; tabId: number; mode: CaptureMode };

/**
 * ページの取り込み方。
 * - use: 出典を作るためだけに読む。クリップボードにも一節にも保存しない（サイドパネルのボタン）
 * - save: クリップボードに保存する（右クリック「このページを取り込む」）
 * - passage: クリップボードに保存し、選択範囲を一節としても保存する（右クリック「選択範囲を一節として保存」・ショートカット）
 */
export type CaptureMode = 'use' | 'save' | 'passage';

export type ResolveResponse =
  | { ok: true; record: CiteRecord; errors: { source: string; message: string }[] }
  | { ok: true; candidates: DetectedId[] }
  | { ok: false; error: string };

/** コトバンクで、どの辞書の項目を使ったか */
export interface KotobankEntryInfo {
  wid: string;
  /** 決め手: 選択範囲 / URL の #w- / 画面に見えている位置 / 利用者が選び直した */
  from: 'selection' | 'url' | 'viewport' | 'manual';
  /** そのページの全項目（2 つ以上あるときだけ入る） */
  candidates: DetectedId[];
}

export type CaptureResponse =
  | {
      ok: true;
      recordKey: string;
      passageId?: string;
      /** use のとき、ページで選択されていた文（利用者が望めば一節として保存できる） */
      selection?: { text: string; url: string };
      entry?: KotobankEntryInfo;
    }
  | { ok: false; error: string };

export function sendToBackground(req: Extract<BgRequest, { type: 'resolve' }>): Promise<ResolveResponse>;
export function sendToBackground(req: Extract<BgRequest, { type: 'capture-tab' }>): Promise<CaptureResponse>;
export function sendToBackground(req: BgRequest): Promise<unknown> {
  return browser.runtime.sendMessage(req);
}

/** 編集画面（コンテンツスクリプト）への要求 */
export type WikiRequest =
  | { type: 'wiki:status' }
  | { type: 'wiki:getText' }
  | { type: 'wiki:insert'; text: string; bibliography?: { line: string; dedupe: string[] } }
  | { type: 'wiki:setText'; text: string; selectStart?: number; selectEnd?: number }
  | { type: 'wiki:select'; start: number; end: number };

export interface WikiStatus {
  /** ソースエディタ（#wpTextbox1）が開いているか */
  editing: boolean;
  /** VisualEditor が有効か（未対応） */
  visualEditor: boolean;
  pageName?: string;
  host: string;
}

export type WikiResponse<T = unknown> = { ok: true; result: T } | { ok: false; error: string };

/** MAIN world とのやり取りで使う window.postMessage の印 */
export const BRIDGE_TO_MAIN = 'citebridge:to-main';
export const BRIDGE_FROM_MAIN = 'citebridge:from-main';
