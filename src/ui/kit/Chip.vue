<script setup lang="ts">
withDefaults(defineProps<{ kind?: 'neutral' | 'ok' | 'warn' | 'error' }>(), { kind: 'neutral' });
</script>

<template>
  <span class="k-chip" :class="`k-chip--${kind}`"><slot /></span>
</template>
