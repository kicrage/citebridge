<script setup lang="ts">
import { onUnmounted, ref } from 'vue';
import { liveQuery } from 'dexie';
import { applyOverrides } from '@/core/merge/merge';
import { pick } from '@/core/model/record';
import { nameToString } from '@/core/transforms/names';
import { db, type StoredRecord } from '@/db/dexie';
import { TYPE_LABELS } from '../labels';
import Btn from '../kit/Btn.vue';
import Chip from '../kit/Chip.vue';

/** 最近使った資料。資料箱に保存していなくても、直前に作った出典へすぐ戻れるようにする */
const emit = defineEmits<{ use: [stored: StoredRecord] }>();
const props = defineProps<{ /** いま作業欄に開いている資料（一覧から除く） */ currentKey?: string }>();

const LIMIT = 6;
interface Row {
  stored: StoredRecord;
  saved: boolean;
}
const rows = ref<Row[]>([]);
const sub = liveQuery(async () => {
  // 開いているものを除いても LIMIT 件になるよう、1 件多く取る
  const list = await db.records.orderBy('updatedAt').reverse().limit(LIMIT + 1).toArray();
  const saved = new Set((await db.clips.bulkGet(list.map((s) => s.key))).filter(Boolean).map((c) => c!.recordKey));
  return list.map((stored) => ({ stored, saved: saved.has(stored.key) }));
}).subscribe((v) => (rows.value = v));
onUnmounted(() => sub.unsubscribe());

const shown = () => rows.value.filter((r) => r.stored.key !== props.currentKey).slice(0, LIMIT);

function summary(s: StoredRecord) {
  const rec = applyOverrides(s.record, s.overrides);
  return {
    title: pick(rec.title) ?? s.key,
    detail: [TYPE_LABELS[rec.type], rec.authors.slice(0, 2).map(nameToString).join('、'), rec.issued?.y ? String(rec.issued.y) : ''].filter(Boolean).join(' / '),
  };
}
</script>

<template>
  <section v-if="shown().length" class="cb-stack" aria-labelledby="cb-recent-h">
    <h2 id="cb-recent-h" class="cb-subtle cb-recent-h">最近使った資料</h2>
    <ul class="cb-list">
      <li v-for="r in shown()" :key="r.stored.key" class="cb-item cb-recent">
        <div class="cb-grow cb-recent__text">
          <strong class="cb-recent__title">{{ summary(r.stored).title }}</strong>
          <div class="cb-subtle">{{ summary(r.stored).detail }}</div>
        </div>
        <Chip v-if="r.saved" kind="ok">資料箱</Chip>
        <Btn small :aria-label="`「${summary(r.stored).title}」で出典を作る`" @click="emit('use', r.stored)">開く</Btn>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.cb-recent-h {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
}
.cb-recent {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cb-recent__text {
  min-width: 0;
}
.cb-recent__title {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
