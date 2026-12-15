<script setup lang="ts">
import { dismiss, notices } from '../store';
import Icon from './Icon.vue';
</script>

<template>
  <div class="k-toasts" aria-live="polite">
    <div v-for="n in notices" :key="n.id" class="k-toast" :class="`k-toast--${n.type}`" :role="n.type === 'error' ? 'alert' : 'status'">
      <span class="k-toast__text">{{ n.text }}</span>
      <button v-if="n.action" type="button" class="k-toast__act" @click="n.action.run(); dismiss(n.id)">{{ n.action.label }}</button>
      <button type="button" class="k-toast__x" aria-label="通知を閉じる" @click="dismiss(n.id)"><Icon name="x" :size="14" /></button>
    </div>
  </div>
</template>
