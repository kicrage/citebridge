<script setup lang="ts">
withDefaults(defineProps<{ kind?: 'info' | 'ok' | 'warn' | 'error' }>(), { kind: 'info' });
</script>

<template>
  <div class="k-msg" :class="`k-msg--${kind}`" :role="kind === 'error' ? 'alert' : 'status'"><slot /></div>
</template>
