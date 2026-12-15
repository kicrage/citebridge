<script setup lang="ts">
defineOptions({ inheritAttrs: false });
const model = defineModel<string>({ default: '' });
</script>

<template>
  <input class="k-input" v-bind="$attrs" :value="model" @input="model = ($event.target as HTMLInputElement).value" />
</template>
