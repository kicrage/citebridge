<script setup lang="ts">
/** 自前の線画アイコン（外部のアイコンライブラリに依存しない）。装飾なので、意味は隣の文字で伝える */
const PATHS = {
  download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14',
  upload: 'M12 16V5 M7 9l5-5 5 5 M5 20h14',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6',
  copy: 'M9 9h11v11H9z M5 15V4h11',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  quotes: 'M7 7h4v5c0 3-1 4-4 5 M15 7h4v5c0 3-1 4-4 5',
  insert: 'M5 3h10l4 4v14H5z M14 3v5h5 M9 14h6 M12 11v6',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4',
  reload: 'M20 12a8 8 0 1 1-2.5-5.8 M20 4v5h-5',
  sliders: 'M4 7h10 M18 7h2 M4 17h2 M10 17h10 M14 5v4 M6 15v4',
  alert: 'M12 4l9 16H3z M12 10v4 M12 17v.5',
  next: 'M5 12h14 M13 6l6 6-6 6',
  plus: 'M12 5v14 M5 12h14',
  panel: 'M3 5h18v14H3z M15 5v14',
  x: 'M6 6l12 12 M18 6L6 18',
} as const;

export type IconName = keyof typeof PATHS;
defineProps<{ name: IconName; size?: number }>();
defineExpose({ PATHS });
</script>

<template>
  <svg class="k-icon" :width="size ?? 16" :height="size ?? 16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="PATHS[name]" />
  </svg>
</template>
