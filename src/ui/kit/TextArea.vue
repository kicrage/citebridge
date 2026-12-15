<script setup lang="ts">
/** 内容に合わせて高さが伸びる（Chromium の field-sizing） */
defineOptions({ inheritAttrs: false });
const model = defineModel<string>({ default: '' });
</script>

<template>
  <textarea class="k-input k-textarea" v-bind="$attrs" :value="model" @input="model = ($event.target as HTMLTextAreaElement).value" />
</template>
