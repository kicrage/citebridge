<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { applyOverrides } from '@/core/merge/merge';
import type { Passage, PassageMode } from '@/core/model/passage';
import type { CiteRecord, SourceId } from '@/core/model/record';
import { pick } from '@/core/model/record';
import { generate } from '@/core/templates/generate';
import { listTemplates, type Family } from '@/core/templates/profiles';
import { wrapRef } from '@/core/templates/serialize';
import { validateCall } from '@/core/templates/validate';
import { nameToString } from '@/core/transforms/names';
import { parseTemplateAt } from '@/core/wikitext/template';
import { addClip, db, savePassageText } from '@/db/dexie';
import { wikiInsert } from '@/lib/wiki-client';
import { SOURCE_LABELS, TYPE_LABELS, modeItems } from '../labels';
import { article, copyText, current, editorDirty, notify, settings } from '../store';
import Btn from '../kit/Btn.vue';
import Chip from '../kit/Chip.vue';
import Disclosure from '../kit/Disclosure.vue';
import Field from '../kit/Field.vue';
import Icon from '../kit/Icon.vue';
import Message from '../kit/Message.vue';
import Segmented from '../kit/Segmented.vue';
import Select from '../kit/Select.vue';
import TextArea from '../kit/TextArea.vue';
import TextInput from '../kit/TextInput.vue';
import RecordForm from './RecordForm.vue';

const props = defineProps<{
  record: CiteRecord;
  passage?: Passage;
  /** ポップアップ用の簡易表示 */
  compact?: boolean;
  sourceErrors?: { source: string; message: string }[];
}>();

const overrides = ref<Partial<CiteRecord>>({});
const familyChoice = ref<'auto' | Family>('auto');
const templateChoice = ref<string | null>(null);
const mode = ref<PassageMode>(settings.value.passageMode);
const refName = ref('');
/** 利用者が wikitext を直接書き換えたらその文字列（生成し直すまで保持） */
const manual = ref<string | null>(null);

watch(
  () => props.record.key,
  async (key) => {
    overrides.value = (await db.records.get(key))?.overrides ?? {};
    templateChoice.value = null;
    manual.value = null;
    refName.value = '';
    familyChoice.value = 'auto';
  },
  { immediate: true },
);
watch(() => settings.value.passageMode, (m) => (mode.value = m));

// 手で書き換えた内容は保存されない。切り替え前に確認できるよう、親に知らせる（ポップアップは対象外）
if (!props.compact) {
  watch(() => manual.value !== null, (dirty) => (editorDirty.value = dirty), { immediate: true });
  onBeforeUnmount(() => (editorDirty.value = false));
}

const effective = computed(() => applyOverrides(props.record, overrides.value));

async function patch(p: Partial<CiteRecord>) {
  overrides.value = { ...overrides.value, ...p };
  manual.value = null;
  const key = props.record.key;
  // 取得結果を保存していない（手入力など）場合も含めて保存
  const stored = await db.records.get(key);
  if (stored) await db.records.update(key, { overrides: JSON.parse(JSON.stringify(overrides.value)) });
  else await db.records.put({ key, record: props.record, overrides: JSON.parse(JSON.stringify(overrides.value)), updatedAt: new Date().toISOString() });
}

function resetOverrides() {
  const prev = overrides.value;
  const key = props.record.key;
  overrides.value = {};
  manual.value = null;
  db.records.update(key, { overrides: undefined });
  notify('書誌情報を取得した値に戻しました', 'notice', {
    label: '元に戻す',
    run: () => {
      if (props.record.key === key) overrides.value = prev;
      db.records.update(key, { overrides: JSON.parse(JSON.stringify(prev)) });
    },
  });
}

const family = computed<Family | undefined>(() => (familyChoice.value === 'auto' ? undefined : familyChoice.value));

const gen = computed(() =>
  generate(effective.value, {
    settings: settings.value,
    passage: props.passage,
    passageMode: mode.value,
    article: article.style,
    family: family.value,
    template: templateChoice.value ?? undefined,
    refName: refName.value.trim() || undefined,
  }),
);

/** 手で直した場合はそれを解析し直して検証する */
const out = computed(() => {
  const g = gen.value;
  if (manual.value === null) return { wikitext: g.wikitext, inline: g.inline, bibliography: g.bibliography, issues: g.issues };
  const text = manual.value.trim(); // 検証と挿入には前後の空白を除いたものを使う（欄の表示は打った通りに残す）
  const name = refName.value.trim() || undefined;
  const base = { wikitext: text, inline: g.sfn ?? wrapRef(text, name), bibliography: g.sfn ? `* ${text}` : undefined };
  const t = parseTemplateAt(text, 0);
  if (!t || t.end !== text.length) return { ...base, issues: [{ level: 'error' as const, message: 'テンプレートの {{ }} が対応していません' }] };
  const call = { template: t.name, params: t.params.filter((p) => p.named).map((p) => ({ name: p.name, value: p.value })) };
  return { ...base, issues: validateCall(call) };
});

/** 「自動」の中身は、設定で系統を固定しているときはその系統、そうでなければ記事に合わせる */
const familyButtons = computed(() => {
  const fixed = settings.value.family !== 'auto' ? settings.value.family : undefined;
  const autoFamily = fixed ?? article.style?.family;
  return [
    { value: 'auto', label: autoFamily ? `自動（${autoFamily === 'ja' ? 'ja' : '2'}）` : '自動' },
    { value: 'ja', label: 'Cite ○○ ja' },
    { value: '2', label: 'Cite ○○2' },
  ];
});

const templateItems = computed(() =>
  listTemplates(gen.value.family)
    .map((t) => ({ value: t.name, label: t.name }))
    .sort((a, b) => a.label.localeCompare(b.label)),
);

function onTemplate(v: string | null | undefined) {
  templateChoice.value = v === gen.value.call.template && !templateChoice.value ? null : (v ?? null);
  manual.value = null;
}

function onFamily(v: string | undefined) {
  familyChoice.value = (v ?? 'auto') as 'auto' | Family;
  templateChoice.value = null;
  manual.value = null;
}

const sources = computed(() => {
  const set = new Set<SourceId>(Object.values(effective.value.provenance) as SourceId[]);
  return [...set].map((s) => SOURCE_LABELS[s]).join('・');
});

/** 複数ソースで値が食い違った項目（クリックでその値を採用） */
const conflicts = computed(() =>
  (props.record.conflicts ?? []).filter((c) => !(c.field in overrides.value)).map((c) => ({
    field: c.field,
    options: c.values.map((v) => ({ source: SOURCE_LABELS[v.source], value: v.value, text: describe(v.value) })),
  })),
);

function describe(v: unknown): string {
  if (Array.isArray(v)) return v.map((n) => nameToString(n)).join('、');
  if (v && typeof v === 'object' && 'raw' in (v as object)) return (v as { raw: string }).raw;
  if (v && typeof v === 'object') return pick(v as Record<string, string>) ?? '';
  return String(v ?? '');
}

const FIELD_LABELS: Record<string, string> = {
  title: '題名',
  authors: '著者',
  publisher: '出版者',
  issued: '発行日',
  volume: '巻',
  issue: '号',
  pages: 'ページ',
  container: '収録誌',
  place: '出版地',
  edition: '版',
  series: 'シリーズ',
};

const canInsert = computed(() => !!article.status?.editing);
const errorCount = computed(() => out.value.issues.filter((i) => i.level === 'error').length);

async function insert() {
  try {
    if (mode.value === 'sfn' && out.value.bibliography) {
      const dedupe = [gen.value.call.params.find((p) => p.name === 'ref')?.value, effective.value.ids.doi, effective.value.ids.isbn, out.value.wikitext].filter(
        (x): x is string => !!x,
      );
      const r = await wikiInsert(out.value.inline, { line: out.value.bibliography, dedupe });
      if (r.bibliography === 'inserted') notify('Sfn を挿入し、参考文献節に追記しました');
      else if (r.bibliography === 'exists') notify('Sfn を挿入しました（参考文献節には既にあります）');
      else notify('Sfn を挿入しました。参考文献節が見つからないので、本体は「本体をコピー」で貼り付けてください', 'warning');
    } else {
      await wikiInsert(out.value.inline);
      notify('編集画面に挿入しました（保存はご自身で行ってください）');
    }
  } catch (e: any) {
    notify(String(e?.message ?? e), 'error');
  }
}

/** ページで選択されていた文があり、まだ一節にしていないとき、その文（取り込んだ出典に対するものだけ） */
const pendingSelection = computed(() => (current.selection?.recordKey === props.record.key ? current.selection : undefined));

/** 選択されていた文を一節として保存する（自動では保存しない）。保存すると資料箱にも入る */
async function saveSelection() {
  const s = pendingSelection.value;
  if (!s) return;
  await patch({});
  const p = await savePassageText(props.record.key, s.text, s.url);
  await addClip(props.record.key);
  current.passage = p;
  current.selection = undefined;
  notify('一節を保存しました。ページ番号は資料箱のタブで入力できます');
}

async function clip() {
  // 手入力などでまだ保存されていない文献も、ここで保存する（手で直したウィキテキストには触れない）
  if (!(await db.records.get(props.record.key)))
    await db.records.put({ key: props.record.key, record: props.record, updatedAt: new Date().toISOString() });
  await addClip(props.record.key);
  notify('資料箱に保存しました');
}

/** 取得元のエラー表示（内部の ID ではなく、ソース名と原因を出す） */
const errorText = computed(() =>
  (props.sourceErrors ?? []).map((e) => `${SOURCE_LABELS[e.source as SourceId] ?? e.source}: ${e.message}`),
);
</script>

<template>
  <div class="cb-stack cb-editor">
    <div class="cb-row">
      <Chip>{{ TYPE_LABELS[effective.type] }}</Chip>
      <span class="cb-subtle cb-grow">取得元: {{ sources || '—' }}</span>
    </div>

    <Message v-if="errorText.length && !compact" kind="warn">
      一部のソースから取得できませんでした:
      <ul class="cb-list cb-subtle"><li v-for="t in errorText" :key="t">{{ t }}</li></ul>
    </Message>

    <Message v-if="conflicts.length && !compact" kind="warn">
      <div class="cb-stack">
        <span>ソースによって値が違う項目があります。使う値を選べます。</span>
        <div v-for="c in conflicts" :key="c.field" class="cb-stack">
          <strong>{{ FIELD_LABELS[c.field] ?? c.field }}</strong>
          <div class="cb-choices">
            <Btn v-for="o in c.options" :key="o.source" small @click="patch({ [c.field]: o.value })">{{ o.text }}（{{ o.source }}）</Btn>
          </div>
        </div>
      </div>
    </Message>

    <Message v-if="pendingSelection && !passage && !compact">
      <div class="cb-stack">
        <span>ページで選択していた文: 「{{ pendingSelection.text.length > 40 ? pendingSelection.text.slice(0, 40) + '…' : pendingSelection.text }}」</span>
        <div class="cb-row">
          <Btn small @click="saveSelection"><Icon name="quotes" />一節として保存</Btn>
        </div>
      </div>
    </Message>

    <Message v-if="passage">
      一節: 「{{ passage.text.length > 40 ? passage.text.slice(0, 40) + '…' : passage.text }}」
      {{ passage.page ? `（${passage.pageKind === 'koma' ? 'コマ' : 'p.'} ${passage.page}）` : '（ページ未入力）' }}
    </Message>

    <Field v-if="!compact" label="テンプレートの系統" group>
      <Segmented :model-value="familyChoice" :items="familyButtons" label="テンプレートの系統" @update:model-value="onFamily" />
    </Field>

    <div class="cb-row cb-selects">
      <Field class="cb-grow" label="テンプレート">
        <Select :model-value="gen.call.template" :items="templateItems" @update:model-value="onTemplate" />
      </Field>
      <Field v-if="passage" class="cb-grow" label="一節の使い方">
        <Select v-model="mode" :items="modeItems" />
      </Field>
    </div>

    <Field label="ウィキテキスト" description="直接書き換えることもできます">
      <TextArea class="cb-code" :model-value="manual ?? out.wikitext" rows="5" spellcheck="false" @update:model-value="(v: string) => (manual = v)" />
    </Field>
    <div v-if="manual !== null" class="cb-row">
      <span class="cb-subtle cb-grow">手で編集中です。書誌情報やテンプレートを変えると生成し直します。</span>
      <Btn small variant="quiet" @click="manual = null">生成し直す</Btn>
    </div>

    <Message v-if="gen.dropped.length && manual === null">
      {{ gen.call.template }} で使えないため省いた引数: {{ gen.dropped.map((p) => p.name).join('、') }}
    </Message>
    <ul v-if="out.issues.length" class="cb-list">
      <li v-for="(i, n) in out.issues" :key="n" class="cb-row cb-issue" :class="i.level === 'error' ? 'cb-error' : 'cb-warning'">
        <Icon name="alert" />
        <span class="cb-grow"><strong>{{ i.level === 'error' ? 'エラー' : '注意' }}</strong> {{ i.message }}</span>
      </li>
    </ul>

    <Field v-if="!compact && mode !== 'sfn'" label="ref name" description="同じ出典を何度も使うとき" optional>
      <TextInput v-model="refName" />
    </Field>

    <div v-if="mode === 'sfn' && out.bibliography" class="cb-stack">
      <span class="cb-subtle">本文に入るもの</span>
      <code class="cb-mono">{{ out.inline }}</code>
    </div>

    <Disclosure v-if="!compact" title="書誌情報を直す">
      <div class="cb-stack">
        <RecordForm :record="effective" @patch="patch" />
        <div class="cb-row">
          <Btn variant="quiet" :disabled="!Object.keys(overrides).length" @click="resetOverrides">取得した値に戻す</Btn>
        </div>
      </div>
    </Disclosure>

    <div class="cb-actions">
      <span v-if="!canInsert" class="cb-subtle">
        {{ article.status?.visualEditor ? 'ビジュアルエディターには未対応です。ソース編集に切り替えてください。' : '挿入するには、アクティブなタブでウィキペディアのソース編集画面を開いてください。' }}
      </span>
      <span v-else-if="errorCount" class="cb-subtle cb-error">エラーが {{ errorCount }} 件あります。このまま挿入すると記事にエラー表示が出ます。</span>
      <div class="cb-row">
        <Btn variant="primary" :disabled="!canInsert" @click="insert"><Icon name="insert" />編集画面に挿入</Btn>
        <Btn @click="copyText(out.inline)"><Icon name="copy" />コピー</Btn>
        <Btn v-if="mode === 'sfn'" @click="copyText(out.wikitext)">本体をコピー</Btn>
        <Btn v-if="!compact" variant="quiet" @click="clip"><Icon name="bookmark" />資料箱に保存</Btn>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cb-error {
  color: var(--err);
}
.cb-warning {
  color: var(--warn);
}
.cb-issue {
  flex-wrap: nowrap;
  align-items: flex-start;
}
.cb-selects > * {
  min-width: 9em;
}
/* 操作ボタンは、長い画面でも下に残して、いつでも押せるようにする */
.cb-actions {
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0 -12px;
  padding: 8px 12px;
  background: var(--bg);
  border-top: 1px solid var(--line);
}
</style>
