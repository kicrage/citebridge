<script setup lang="ts">
/** 折りたたみ（標準の details なので、開閉の状態は支援技術にも伝わる） */
defineProps<{ title: string }>();
</script>

<template>
  <details class="k-details">
    <summary>{{ title }}</summary>
    <div class="k-details__body"><slot /></div>
  </details>
</template>
