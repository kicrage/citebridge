<script setup lang="ts">
defineOptions({ inheritAttrs: false });
defineProps<{ items: { value: string; label: string }[] }>();
const model = defineModel<string | null>();
</script>

<template>
  <select class="k-input k-select" v-bind="$attrs" :value="model ?? ''" @change="model = ($event.target as HTMLSelectElement).value">
    <option v-for="i in items" :key="i.value" :value="i.value">{{ i.label }}</option>
  </select>
</template>
