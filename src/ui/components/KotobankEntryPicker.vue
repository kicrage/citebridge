<script setup lang="ts">
import { computed, ref } from 'vue';
import { CdxAccordion, CdxButton, CdxMessage } from '@wikimedia/codex';
import type { DetectedId } from '@/core/ids/types';
import type { CiteRecord } from '@/core/model/record';
import { sendToBackground, type KotobankEntryInfo } from '@/lib/messages';

/**
 * コトバンクは 1 ページに複数の辞書の項目が並ぶ。ページから取り込んだときにどの項目を使ったかを示し、
 * 違っていたら同じページの別の項目に切り替えられるようにする。
 */
const props = defineProps<{ entry: KotobankEntryInfo }>();
const emit = defineEmits<{ picked: [record: CiteRecord, errors: { source: string; message: string }[], wid: string] }>();

const busy = ref(false);
const error = ref('');

const FROM_TEXT: Record<KotobankEntryInfo['from'], string> = {
  selection: '選択していた文のある項目',
  url: 'URL の #w- で指定された項目',
  viewport: '画面に見えていた項目',
  manual: '選び直した項目',
};

const label = computed(() => props.entry.candidates.find((c) => c.extra?.wid === props.entry.wid)?.label ?? '');
const others = computed(() => props.entry.candidates.filter((c) => c.extra?.wid !== props.entry.wid));

async function pick(id: DetectedId) {
  busy.value = true;
  error.value = '';
  try {
    const res = await sendToBackground({ type: 'resolve', input: id.value, id });
    if (!res.ok) error.value = res.error;
    else if ('record' in res) emit('picked', res.record, res.errors, id.extra?.wid ?? '');
  } catch (e: any) {
    error.value = String(e?.message ?? e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="cb-stack">
    <cdx-message type="notice" inline>
      コトバンクの項目: {{ label || entry.wid }}
      <span class="cb-subtle">（{{ entry.from === 'manual' ? FROM_TEXT.manual : `${FROM_TEXT[entry.from]}を使いました` }}）</span>
    </cdx-message>
    <cdx-accordion v-if="others.length">
      <template #title>別の項目にする（このページに {{ entry.candidates.length }} 件）</template>
      <div class="cb-choices">
        <cdx-button v-for="c in others" :key="c.extra?.wid" :disabled="busy" @click="pick(c)">{{ c.label }}</cdx-button>
      </div>
    </cdx-accordion>
    <cdx-message v-if="error" type="error" inline>{{ error }}</cdx-message>
  </div>
</template>
