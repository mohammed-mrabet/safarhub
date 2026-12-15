<script setup lang="ts">
defineProps<{ title: string; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <div class="overlay" @mousedown.self="emit('close')" @keydown.esc="emit('close')">
    <div class="card modal" :class="{ wide }" role="dialog" aria-modal="true" :aria-label="title">
      <header class="row">
        <h2>{{ title }}</h2>
        <span class="spacer" />
        <button class="btn ghost sm" aria-label="Fermer" @click="emit('close')">✕</button>
      </header>
      <div class="body"><slot /></div>
      <footer v-if="$slots.footer" class="row"><span class="spacer" /><slot name="footer" /></footer>
    </div>
  </div>
</template>

<style scoped>
.overlay { position: fixed; inset: 0; background: rgba(24, 24, 22, 0.32); display: grid; place-items: center; z-index: 40; padding: 20px; }
.modal { width: 480px; max-height: 90vh; display: flex; flex-direction: column; }
.modal.wide { width: 720px; }
header { padding: 16px 20px; border-bottom: 1px solid var(--line); }
.body { padding: 18px 20px; overflow: auto; }
footer { padding: 14px 20px; border-top: 1px solid var(--line); gap: 8px; }
</style>
