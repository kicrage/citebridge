<script setup lang="ts">
/** ラベル・補足・入力欄の 1 組。入力欄をラベルの中に入れるので、ラベルを押すと入力欄に移る */
defineProps<{ label: string; description?: string; optional?: boolean; group?: boolean }>();
</script>

<template>
  <fieldset v-if="group" class="k-field k-field--group">
    <legend class="k-label">{{ label }}<span v-if="optional" class="k-opt">（任意）</span></legend>
    <span v-if="description" class="k-sub">{{ description }}</span>
    <slot />
  </fieldset>
  <label v-else class="k-field">
    <span class="k-label">{{ label }}<span v-if="optional" class="k-opt">（任意）</span></span>
    <span v-if="description" class="k-sub">{{ description }}</span>
    <slot />
  </label>
</template>
