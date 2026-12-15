import { reactive, ref, watch } from 'vue';
import type { CiteRecord } from '@/core/model/record';
import type { Passage } from '@/core/model/passage';
import { DEFAULT_SETTINGS, type Settings } from '@/core/settings';
import { detectStyle, type ArticleStyle } from '@/core/wikitext/refs';
import type { KotobankEntryInfo, WikiStatus } from '@/lib/messages';
import { loadSettings, onSettingsChanged, saveSettings } from '@/lib/settings';
import { wikiGetText, wikiStatus } from '@/lib/wiki-client';

export const settings = ref<Settings>({ ...DEFAULT_SETTINGS });
let loaded = false;

export async function initSettings() {
  settings.value = await loadSettings();
  loaded = true;
  onSettingsChanged((s) => {
    if (JSON.stringify(s) !== JSON.stringify(settings.value)) settings.value = s;
  });
}

watch(
  settings,
  (s) => {
    if (loaded) saveSettings(JSON.parse(JSON.stringify(s)));
  },
  { deep: true },
);

/** 挿入先（アクティブなタブの編集画面）の状態 */
export const article = reactive<{ status?: WikiStatus; style?: ArticleStyle; checkedAt?: number }>({});

export async function refreshArticle(): Promise<void> {
  article.status = await wikiStatus();
  article.style = undefined;
  if (article.status?.editing) {
    try {
      article.style = detectStyle(await wikiGetText());
    } catch {
      /* 読めなくても挿入はできる */
    }
  }
  article.checkedAt = Date.now();
}

/** 作成タブで編集中のもの */
export const current = reactive<{
  record?: CiteRecord;
  passage?: Passage;
  /** 閲覧中のページで選択されていた文。利用者が望めば一節として保存する（自動では保存しない） */
  selection?: { text: string; url: string; recordKey: string };
  /** コトバンクで使った辞書の項目と、切り替え先の候補 */
  entry?: KotobankEntryInfo;
}>({});

/** ウィキテキストを手で書き換えていて、まだ挿入もコピーもしていない（別の出典に切り替えると失われる） */
export const editorDirty = ref(false);

export interface Notice {
  id: number;
  type: 'notice' | 'success' | 'warning' | 'error';
  text: string;
  /** 「元に戻す」など、通知に添える操作 */
  action?: { label: string; run: () => void };
}

export const notices = ref<Notice[]>([]);
let nid = 0;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
/** エラーは読み終えるまで残し、それ以外は自動で消す（ミリ秒） */
const LIFETIME: Record<Notice['type'], number | undefined> = { success: 4000, notice: 6000, warning: 8000, error: undefined };
const MAX_SHOWN = 3;

export function dismiss(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  notices.value = notices.value.filter((n) => n.id !== id);
}

/** 通知を出す。同じ文言がすでに出ていれば重ねず、表示時間を延ばすだけにする */
export function notify(text: string, type: Notice['type'] = 'success', action?: Notice['action']) {
  const same = notices.value.find((n) => n.text === text && n.type === type);
  if (same) dismiss(same.id);
  const id = ++nid;
  notices.value.push({ id, type, text, ...(action ? { action } : {}) });
  while (notices.value.length > MAX_SHOWN) dismiss(notices.value[0].id);
  const ms = LIFETIME[type] ?? (action ? 10000 : undefined);
  if (ms) timers.set(id, setTimeout(() => dismiss(id), ms));
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify('コピーしました');
  } catch (e: any) {
    notify(`コピーできませんでした: ${String(e?.message ?? e)}`, 'error');
  }
}
