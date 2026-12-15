<script setup lang="ts">
/** 排他的に 1 つ選ぶ短い選択肢（系統の切り替えなど） */
defineProps<{ items: { value: string; label: string }[]; label?: string }>();
const model = defineModel<string>();
</script>

<template>
  <div class="k-seg" role="radiogroup" :aria-label="label">
    <button
      v-for="i in items"
      :key="i.value"
      type="button"
      role="radio"
      class="k-seg__item"
      :class="{ 'k-seg__item--on': model === i.value }"
      :aria-checked="model === i.value"
      @click="model = i.value"
    >
      {{ i.label }}
    </button>
  </div>
</template>
