<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { CiteRecord } from '@/core/model/record';
import CitationEditor from '@/ui/components/CitationEditor.vue';
import IdInput from '@/ui/components/IdInput.vue';
import Btn from '@/ui/kit/Btn.vue';
import Icon from '@/ui/kit/Icon.vue';
import Toasts from '@/ui/kit/Toasts.vue';
import { refreshArticle } from '@/ui/store';

const record = ref<CiteRecord>();
const errors = ref<{ source: string; message: string }[]>([]);

function onResolved(r: CiteRecord, e: { source: string; message: string }[]) {
  record.value = r;
  errors.value = e;
}

async function openPanel() {
  const w = await browser.windows.getCurrent();
  if (w.id !== undefined) await browser.sidePanel.open({ windowId: w.id });
  window.close();
}

onMounted(refreshArticle);
</script>

<template>
  <div class="cb-popup cb-stack">
    <div class="cb-row">
      <strong class="cb-grow">Citebridge</strong>
      <Btn variant="quiet" small @click="openPanel"><Icon name="panel" />サイドパネルで開く</Btn>
    </div>
    <id-input @resolved="onResolved" />
    <citation-editor v-if="record" :key="record.key" :record="record" :source-errors="errors" compact />
    <Toasts />
  </div>
</template>

<style scoped>
.cb-popup {
  width: 420px;
  padding: 12px;
}
</style>
