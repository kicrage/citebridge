<script setup lang="ts">
import { computed } from 'vue';

/** ラジオ・チェック・スイッチ。ラジオは value と modelValue が一致すると選択される */
const props = defineProps<{ type: 'radio' | 'checkbox' | 'switch'; value?: string; name?: string; modelValue?: unknown }>();
const emit = defineEmits<{ 'update:modelValue': [value: any] }>();
const checked = computed(() => (props.type === 'radio' ? props.modelValue === props.value : !!props.modelValue));
function onChange(e: Event) {
  emit('update:modelValue', props.type === 'radio' ? props.value : (e.target as HTMLInputElement).checked);
}
</script>

<template>
  <label class="k-choice" :class="`k-choice--${type}`">
    <input :type="type === 'switch' ? 'checkbox' : type" :role="type === 'switch' ? 'switch' : undefined" :name="name" :checked="checked" @change="onChange" />
    <span class="k-choice__text">
      <slot />
      <small v-if="$slots.description" class="k-sub"><slot name="description" /></small>
    </span>
  </label>
</template>
