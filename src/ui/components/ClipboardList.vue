<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { liveQuery } from 'dexie';
import { applyOverrides } from '@/core/merge/merge';
import { inferPageKind, type Clip, type PageKind, type Passage } from '@/core/model/passage';
import { pick } from '@/core/model/record';
import { nameToString } from '@/core/transforms/names';
import { db, pruneEmptyClips, removeClip, restoreClip, type StoredRecord } from '@/db/dexie';
import { TYPE_LABELS } from '../labels';
import { notify } from '../store';
import Btn from '../kit/Btn.vue';
import Field from '../kit/Field.vue';
import Icon from '../kit/Icon.vue';
import Message from '../kit/Message.vue';
import Segmented from '../kit/Segmented.vue';
import TextArea from '../kit/TextArea.vue';
import TextInput from '../kit/TextInput.vue';

/** 資料箱: 残しておきたい文献と、その一節（引用文＋ページ）を並べる */
const props = defineProps<{ focus?: { recordKey: string; passageId?: string } }>();
const emit = defineEmits<{ use: [stored: StoredRecord, passage?: Passage] }>();

interface Row {
  clip: Clip;
  stored?: StoredRecord;
  passages: Passage[];
}

const rows = ref<Row[]>([]);
const sub = liveQuery(async () => {
  const clips = await db.clips.orderBy('addedAt').reverse().toArray();
  const stored = await db.records.bulkGet(clips.map((c) => c.recordKey));
  const passages = await db.passages.toArray();
  return clips.map((clip, i) => ({
    clip,
    stored: stored[i],
    passages: passages.filter((p) => p.recordKey === clip.recordKey).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
  }));
}).subscribe((v) => (rows.value = v));
defineExpose({ unsubscribe: () => sub.unsubscribe() });

const query = ref('');
const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return rows.value;
  return rows.value.filter((r) => [summary(r).title, summary(r).people, r.clip.memo, ...r.passages.map((p) => p.text)].join(' ').toLowerCase().includes(q));
});

/** 一節もメモもタグも無い項目（取り込んだだけで溜まったもの） */
const isEmpty = (r: Row) => !r.passages.length && !r.clip.memo?.trim() && !r.clip.tags.length;
const emptyCount = computed(() => rows.value.filter(isEmpty).length);

async function prune() {
  if (!confirm(`一節もメモも無い ${emptyCount.value} 件を資料箱から外します。\n文献の記録は残るので、識別子や URL を入れればまた出典を作れます。`)) return;
  await pruneEmptyClips();
}

function summary(r: Row) {
  if (!r.stored) return { title: r.clip.recordKey, people: '', year: '', type: '' };
  const rec = applyOverrides(r.stored.record, r.stored.overrides);
  return {
    title: pick(rec.title) ?? r.clip.recordKey,
    people: rec.authors.slice(0, 3).map(nameToString).join('、') + (rec.authors.length > 3 ? ' ほか' : ''),
    year: rec.issued?.y ? String(rec.issued.y) : '',
    type: TYPE_LABELS[rec.type],
  };
}

/** 開いている文献（一節を追加・編集する対象） */
const open = ref<string | null>(null);
watch(
  () => props.focus,
  (f) => {
    if (f) open.value = f.recordKey;
  },
  { immediate: true },
);

const kindButtons = [
  { value: 'p', label: 'ページ' },
  { value: 'loc', label: '章・節など' },
  { value: 'koma', label: 'コマ' },
];

async function savePassage(p: Passage, patch: Partial<Passage>) {
  const next = { ...p, ...patch };
  if (patch.page !== undefined && next.pageKind !== 'koma' && next.pageKind !== 'loc') next.pageKind = next.page ? inferPageKind(next.page) : 'p';
  await db.passages.put(JSON.parse(JSON.stringify(next)));
}

/** 一節の追加欄の下書きは、文献ごとに持つ（別の文献を開いても混ざらない） */
const drafts = reactive<Record<string, { text: string; page: string }>>({});
const draftOf = (key: string) => (drafts[key] ??= { text: '', page: '' });

async function addPassage(recordKey: string) {
  const d = draftOf(recordKey);
  if (!d.text.trim()) return;
  await db.passages.put({
    id: crypto.randomUUID(),
    recordKey,
    text: d.text.trim(),
    page: d.page.trim() || undefined,
    pageKind: d.page.trim() ? inferPageKind(d.page) : 'p',
    capturedAt: new Date().toISOString(),
  });
  d.text = '';
  d.page = '';
}

async function saveMemo(r: Row, memo: string) {
  await db.clips.update(r.clip.recordKey, { memo: memo.trim() || undefined });
}

async function remove(r: Row) {
  const removed = await removeClip(r.clip.recordKey);
  notify(`「${summary(r).title}」を資料箱から外しました`, 'notice', { label: '元に戻す', run: () => void restoreClip(removed) });
}

async function removePassage(p: Passage) {
  await db.passages.delete(p.id);
  notify('一節を削除しました', 'notice', { label: '元に戻す', run: () => void db.passages.put(p) });
}

const toggle = (key: string) => (open.value = open.value === key ? null : key);
</script>

<template>
  <div class="cb-stack">
    <Field label="資料箱を絞り込む">
      <TextInput v-model="query" type="search" placeholder="題名・著者・メモ・一節で絞り込む" />
    </Field>
    <Message v-if="!rows.length">
      資料箱は空です。残しておきたい文献は、作業タブの「資料箱に保存」を押すか、閲覧中のページで右クリック →「このページを資料箱に保存」「選択範囲を一節として保存」を使ってください。出典を作るだけなら、保存しなくても使えます。
    </Message>
    <div v-if="emptyCount" class="cb-row">
      <span class="cb-subtle cb-grow">一節もメモも無い項目が {{ emptyCount }} 件あります</span>
      <Btn small variant="quiet" @click="prune"><Icon name="trash" />まとめて外す</Btn>
    </div>
    <Message v-if="rows.length && !shown.length">「{{ query }}」に合う項目はありません。</Message>
    <ul class="cb-list">
      <li v-for="r in shown" :key="r.clip.recordKey" class="cb-item" :class="{ 'cb-item--active': open === r.clip.recordKey }">
        <div class="cb-stack">
          <div class="cb-row">
            <div class="cb-grow">
              <strong>{{ summary(r).title }}</strong>
              <div class="cb-subtle">{{ [summary(r).type, summary(r).people, summary(r).year].filter(Boolean).join(' / ') }}</div>
            </div>
            <Btn
              variant="quiet"
              small
              :aria-expanded="open === r.clip.recordKey"
              :aria-label="`一節 ${r.passages.length} 件を${open === r.clip.recordKey ? '閉じる' : '表示'}`"
              @click="toggle(r.clip.recordKey)"
            >
              <Icon name="quotes" /> {{ r.passages.length }}
            </Btn>
          </div>
          <div class="cb-row">
            <Btn v-if="r.stored" small variant="primary" @click="emit('use', r.stored)"><Icon name="insert" />出典を作る</Btn>
            <Btn small variant="quiet" class="k-btn--danger" :aria-label="`「${summary(r).title}」を資料箱から外す`" @click="remove(r)">
              <Icon name="trash" />外す
            </Btn>
          </div>

          <div v-if="open === r.clip.recordKey" class="cb-stack">
            <Field label="メモ" description="使う予定の記事など" optional>
              <TextInput :model-value="r.clip.memo ?? ''" @change="(e: Event) => saveMemo(r, (e.target as HTMLInputElement).value)" />
            </Field>
            <div v-for="p in r.passages" :key="p.id" class="cb-item" :class="{ 'cb-item--active': focus?.passageId === p.id }">
              <div class="cb-stack">
                <blockquote class="cb-quote">{{ p.text }}</blockquote>
                <div class="cb-row">
                  <TextInput
                    class="cb-page"
                    :model-value="p.page ?? ''"
                    placeholder="ページ"
                    aria-label="ページ"
                    @change="(e: Event) => savePassage(p, { page: (e.target as HTMLInputElement).value.trim() || undefined })"
                  />
                  <Segmented
                    class="cb-grow"
                    label="ページの種類"
                    :model-value="p.pageKind === 'pp' ? 'p' : p.pageKind"
                    :items="kindButtons"
                    @update:model-value="(v?: string) => savePassage(p, { pageKind: v as PageKind })"
                  />
                </div>
                <div class="cb-row">
                  <Btn v-if="r.stored" small variant="primary" @click="emit('use', r.stored, p)">この一節で出典を作る</Btn>
                  <Btn small variant="quiet" class="k-btn--danger" aria-label="この一節を削除" @click="removePassage(p)"><Icon name="trash" />削除</Btn>
                </div>
              </div>
            </div>
            <div class="cb-stack">
              <Field label="一節を追加" description="PDF など右クリックで取れない場合は、ここに貼り付けます">
                <TextArea v-model="draftOf(r.clip.recordKey).text" rows="2" />
              </Field>
              <div class="cb-row">
                <TextInput v-model="draftOf(r.clip.recordKey).page" class="cb-page" placeholder="ページ" aria-label="追加する一節のページ" />
                <Btn small :disabled="!draftOf(r.clip.recordKey).text.trim()" @click="addPassage(r.clip.recordKey)"><Icon name="plus" />一節を追加</Btn>
              </div>
            </div>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.cb-page {
  width: 6.5em;
  flex: none;
}
</style>
