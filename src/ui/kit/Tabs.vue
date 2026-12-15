<script setup lang="ts">
/** 見出しだけのタブ（中身は親が v-show で出し分ける）。矢印キーで隣へ移れる */
const props = defineProps<{ items: { id: string; label: string; badge?: number }[] }>();
const model = defineModel<string>({ required: true });

function onKey(e: KeyboardEvent, i: number) {
  const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!d) return;
  e.preventDefault();
  const next = props.items[(i + d + props.items.length) % props.items.length];
  model.value = next.id;
  (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
}
</script>

<template>
  <div class="k-tabs" role="tablist">
    <button
      v-for="(t, i) in items"
      :key="t.id"
      type="button"
      role="tab"
      class="k-tab"
      :data-tab="t.id"
      :aria-selected="model === t.id"
      :tabindex="model === t.id ? 0 : -1"
      @click="model = t.id"
      @keydown="onKey($event, i)"
    >
      {{ t.label }}<span v-if="t.badge" class="k-badge">{{ t.badge }}</span>
    </button>
  </div>
</template>
