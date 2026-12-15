<script setup lang="ts">
import type { BookingStatus } from '../api/types';
import { STATUS } from '../domain/format';

defineProps<{ status: BookingStatus }>();
</script>

<template>
  <span class="badge"><span class="dot" :style="{ background: `var(--s-${status})` }" />{{ STATUS[status] }}</span>
</template>
