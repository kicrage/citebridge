<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import type { Passage } from '@/core/model/passage';
import { emptyRecord, type CiteRecord } from '@/core/model/record';
import { db, type StoredRecord } from '@/db/dexie';
import { sendToBackground } from '@/lib/messages';
import { activeTab, isOwnWindow, pinToOwnWindow } from '@/lib/wiki-client';
import ArticleRefs from '@/ui/components/ArticleRefs.vue';
import CitationEditor from '@/ui/components/CitationEditor.vue';
import ClipboardList from '@/ui/components/ClipboardList.vue';
import IdInput from '@/ui/components/IdInput.vue';
import KotobankEntryPicker from '@/ui/components/KotobankEntryPicker.vue';
import RecentList from '@/ui/components/RecentList.vue';
import SettingsForm from '@/ui/components/SettingsForm.vue';
import Btn from '@/ui/kit/Btn.vue';
import Chip from '@/ui/kit/Chip.vue';
import Icon from '@/ui/kit/Icon.vue';
import Tabs from '@/ui/kit/Tabs.vue';
import Toasts from '@/ui/kit/Toasts.vue';
import { article, current, editorDirty, notify, refreshArticle } from '@/ui/store';

const tab = ref('work');
const showSettings = ref(false);
const tabItems = [
  { id: 'work', label: '作業' },
  { id: 'box', label: '資料箱' },
  { id: 'article', label: '記事の点検' },
];
const errors = ref<{ source: string; message: string }[]>([]);
const focus = ref<{ recordKey: string; passageId?: string }>();

/** 手で書き換えたウィキテキストが残っているとき、別の出典に切り替えてよいか確かめる */
function confirmReplace(): boolean {
  if (!editorDirty.value) return true;
  if (confirm('ウィキテキストを手で書き換えた内容があります。別の出典に切り替えると、その内容は失われます。\n切り替えますか？')) return true;
  notify('手で編集中のため、切り替えませんでした', 'notice');
  return false;
}

function onResolved(record: CiteRecord, errs: { source: string; message: string }[]) {
  if (!confirmReplace()) return false;
  current.record = record;
  current.passage = undefined;
  current.selection = undefined;
  current.entry = undefined;
  errors.value = errs;
  return true;
}

function useStored(stored: StoredRecord, passage?: Passage) {
  if (!confirmReplace()) return false;
  // 「最近使った資料」の並びに反映する
  db.records.update(stored.key, { updatedAt: new Date().toISOString() }).catch(() => undefined);
  // overrides は CitationEditor が DB から読み直すので、元のレコードを渡す
  current.record = stored.record;
  current.passage = passage;
  current.selection = undefined;
  current.entry = undefined;
  errors.value = stored.errors ?? [];
  tab.value = 'work';
  showSettings.value = false;
  return true;
}

/** コトバンクで、使う辞書の項目を選び直した */
function onPickEntry(record: CiteRecord, errs: { source: string; message: string }[], wid: string) {
  const entry = current.entry && { ...current.entry, wid, from: 'manual' as const };
  const selection = current.selection && { ...current.selection, recordKey: record.key };
  if (!onResolved(record, errs)) return;
  current.entry = entry;
  current.selection = selection;
}

const capturing = ref(false);
/** 直近のアクティブなタブの URL。許可ダイアログはクリック直後に出す必要があるので、await を挟まず使えるよう覚えておく */
let lastActiveUrl: string | undefined;
const rememberActive = () => activeTab().then((t) => { lastActiveUrl = t?.url; }).catch(() => undefined);

const originPattern = (url: string | undefined) => (url && /^https?:/.test(url) ? `${new URL(url).origin}/*` : undefined);

async function captureActive() {
  // サイドパネルのボタンでは activeTab が付かないので、そのサイトの読み取りを許可してもらう。
  // ユーザー操作の直後に同期的に求める（先に await するとダイアログが出ずに拒否扱いになることがある）
  const cachedOrigin = originPattern(lastActiveUrl);
  const asked = cachedOrigin ? browser.permissions.request({ origins: [cachedOrigin] }).catch(() => false) : undefined;
  const t = await activeTab();
  if (!t?.id || !t.url) return;
  capturing.value = true;
  try {
    const origin = originPattern(t.url);
    if (asked) await asked;
    // キャッシュと実際のタブが違っていたときは、改めて求める
    if (origin && origin !== cachedOrigin) await browser.permissions.request({ origins: [origin] }).catch(() => false);
    // 出典を作るためだけに読む。資料箱には入れない（保存は「資料箱に保存」を押したときだけ）
    const r = await sendToBackground({ type: 'capture-tab', tabId: t.id, mode: 'use' });
    if (!r.ok) throw new Error(r.error);
    const stored = await db.records.get(r.recordKey);
    if (stored && useStored(stored)) {
      if (r.selection) current.selection = { ...r.selection, recordKey: r.recordKey };
      current.entry = r.entry;
      notify('閲覧中のページから出典を作りました');
    }
  } catch (e: any) {
    notify(String(e?.message ?? e), 'error');
  } finally {
    capturing.value = false;
  }
}

/** 右クリックやショートカットで保存したら、資料箱を開いてページ番号の入力を促す */
const onStorage = (changes: Record<string, { newValue?: any }>, area: string) => {
  if (area !== 'local' || !changes.focus?.newValue) return;
  focus.value = changes.focus.newValue;
  tab.value = 'box';
  showSettings.value = false;
  if (changes.focus.newValue.passageId) notify('一節を保存しました。ページ番号を入力してください', 'notice');
  else notify('資料箱に保存しました', 'success');
};

// このパネルのウィンドウ以外で切り替えたタブは、対象に関係しない
const onTabChange = (info: { windowId?: number }) => {
  if (!isOwnWindow(info.windowId)) return;
  refreshArticle();
  rememberActive();
};
const onTabUpdated = (_id: number, info: { status?: string }, tab?: { windowId?: number }) => {
  if (!isOwnWindow(tab?.windowId)) return;
  if (info.status === 'complete') {
    refreshArticle();
    rememberActive();
  }
};

/** 識別子が無い資料を、白紙から手で作る */
function startManual() {
  const r = emptyRecord(`manual:${crypto.randomUUID()}`);
  r.type = 'webpage';
  void onResolved(r, []);
}

onMounted(async () => {
  browser.storage.onChanged.addListener(onStorage);
  browser.tabs.onActivated.addListener(onTabChange);
  browser.tabs.onUpdated.addListener(onTabUpdated);
  // 先にウィンドウを固定してから、挿入先の状態を調べる
  await pinToOwnWindow();
  refreshArticle();
  rememberActive();
});
onUnmounted(() => {
  browser.storage.onChanged.removeListener(onStorage);
  browser.tabs.onActivated.removeListener(onTabChange);
  browser.tabs.onUpdated.removeListener(onTabUpdated);
});
</script>

<template>
  <div class="cb-app">
    <header class="cb-header">
      <div class="cb-row">
        <strong class="cb-grow">Citebridge</strong>
        <Btn small variant="quiet" :aria-pressed="showSettings" @click="showSettings = !showSettings"><Icon name="sliders" />設定</Btn>
      </div>
      <div class="cb-row">
        <Chip v-if="article.status?.editing" kind="ok">編集中: {{ article.status.pageName }}</Chip>
        <Chip v-else-if="article.status?.visualEditor" kind="warn">ビジュアルエディター（未対応）</Chip>
        <Chip v-else>挿入先の編集画面なし</Chip>
        <Btn small variant="quiet" aria-label="編集画面の状態を更新" @click="refreshArticle"><Icon name="reload" /></Btn>
      </div>
    </header>

    <template v-if="showSettings">
      <div class="cb-pane cb-stack">
        <div class="cb-row">
          <Btn small @click="showSettings = false">← 戻る</Btn>
          <h1 class="cb-h1">設定</h1>
        </div>
        <settings-form />
      </div>
    </template>
    <template v-else>
      <Tabs v-model="tab" :items="tabItems" />

      <div v-show="tab === 'work'" class="cb-pane cb-stack" role="tabpanel">
        <id-input @resolved="onResolved" />
        <div class="cb-row">
          <Btn :disabled="capturing" @click="captureActive"><Icon name="download" />{{ capturing ? '読み取り中…' : '閲覧中のページから出典を作る' }}</Btn>
          <Btn variant="quiet" @click="startManual"><Icon name="plus" />手入力で作る</Btn>
        </div>
        <kotobank-entry-picker v-if="current.entry" :entry="current.entry" @picked="onPickEntry" />
        <citation-editor v-if="current.record" :key="current.record.key" :record="current.record" :passage="current.passage" :source-errors="errors" />
        <recent-list :current-key="current.record?.key" @use="useStored($event)" />
      </div>
      <div v-show="tab === 'box'" class="cb-pane" role="tabpanel">
        <clipboard-list :focus="focus" @use="useStored" />
      </div>
      <div v-show="tab === 'article'" class="cb-pane" role="tabpanel">
        <article-refs />
      </div>
    </template>

    <Toasts />
  </div>
</template>

<style scoped>
.cb-app {
  min-height: 100vh;
}
.cb-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 12px 6px;
}
.cb-pane {
  padding: 12px;
}
.cb-h1 {
  margin: 0;
  font-size: 16px;
}
</style>
