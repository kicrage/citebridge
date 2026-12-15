<script setup lang="ts">
import { ref } from 'vue';
import type { DetectedId } from '@/core/ids/types';
import { ID_LABELS } from '@/core/ids/types';
import type { CiteRecord } from '@/core/model/record';
import { sendToBackground } from '@/lib/messages';
import Btn from '../kit/Btn.vue';
import Field from '../kit/Field.vue';
import Icon from '../kit/Icon.vue';
import Message from '../kit/Message.vue';
import TextInput from '../kit/TextInput.vue';

const emit = defineEmits<{ resolved: [record: CiteRecord, errors: { source: string; message: string }[]] }>();

const input = ref('');
const busy = ref(false);
const error = ref('');
const candidates = ref<DetectedId[]>([]);
/** 最新の要求の結果だけを反映する（遅れて返った古い結果で上書きしない） */
let latest = 0;

async function run(id?: DetectedId, bypassCache = false) {
  if (!input.value.trim() || (busy.value && !id)) return;
  const mine = ++latest;
  busy.value = true;
  error.value = '';
  if (!id) candidates.value = [];
  try {
    const res = await sendToBackground({ type: 'resolve', input: input.value, id, bypassCache });
    if (mine !== latest) return;
    if (!res.ok) error.value = res.error;
    else if ('candidates' in res) candidates.value = res.candidates;
    else {
      candidates.value = [];
      emit('resolved', res.record, res.errors);
    }
  } catch (e: any) {
    if (mine === latest) error.value = String(e?.message ?? e);
  } finally {
    if (mine === latest) busy.value = false;
  }
}

defineExpose({ run, input });
</script>

<template>
  <form class="cb-stack" @submit.prevent="run()">
    <Field label="識別子または URL" description="DOI・CRID・NAID・NCID・NDL書誌ID・全国書誌番号・ISBN・NDLデジタルコレクション・新聞記事文庫・コトバンク・URL">
      <div class="cb-row">
        <TextInput v-model="input" class="cb-grow" placeholder="例: 10.20645/00000025" :disabled="busy" />
        <Btn variant="primary" type="submit" :disabled="busy || !input.trim()"><Icon name="search" />{{ busy ? '取得中…' : '取得' }}</Btn>
      </div>
    </Field>
    <Message v-if="error" kind="error">{{ error }}</Message>
    <div v-if="candidates.length" class="cb-stack">
      <Message>{{ candidates.some((c) => c.label) ? 'どれを出典にしますか？' : 'どの識別子として調べますか？' }}</Message>
      <div class="cb-choices">
        <Btn v-for="c in candidates" :key="`${c.type}${c.extra?.wid ?? ''}`" @click="run(c)">{{ c.label ?? ID_LABELS[c.type] }}</Btn>
      </div>
    </div>
  </form>
</template>
