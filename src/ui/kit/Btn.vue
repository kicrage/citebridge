<script setup lang="ts">
withDefaults(defineProps<{ variant?: 'default' | 'primary' | 'quiet' | 'danger'; small?: boolean; type?: 'button' | 'submit' }>(), {
  variant: 'default',
  type: 'button',
});
</script>

<template>
  <button class="k-btn" :class="[`k-btn--${variant}`, { 'k-btn--sm': small }]" :type="type"><slot /></button>
</template>
