<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { api } from '../api/client';
import type { Booking, BookingStatus, Page, Property } from '../api/types';
import BookingPanel from '../components/BookingPanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import { money, STATUS, when } from '../domain/format';
import { useLive } from '../stores/live';

const live = useLive();
const page = ref<Page<Booking> | null>(null);
const properties = ref<Property[]>([]);
const filters = ref({ status: '', q: '', from: '', to: '', propertyId: '' });
const pageNo = ref(1);
const open = ref<Booking | null>(null);
const error = ref('');

async function load() {
  const q = new URLSearchParams({ page: String(pageNo.value), size: '25' });
  for (const [k, v] of Object.entries(filters.value)) if (v) q.set(k, v);
  try {
    page.value = await api.get<Page<Booking>>(`/api/partner/bookings?${q}`);
    error.value = '';
  } catch {
    error.value = 'Impossible de charger les réservations.';
  }
}

function search() {
  pageNo.value = 1;
  void load();
}

let stop: (() => void) | undefined;
onMounted(async () => {
  void load();
  properties.value = (await api.get<{ items: Property[] }>('/api/partner/properties')).items;
  stop = live.onNotification(() => void load());
});
onUnmounted(() => stop?.());

const statuses = Object.keys(STATUS).filter((s) => s !== 'expired') as BookingStatus[];
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Réservations</h1>
        <p class="muted">Séjours et excursions, par date de début.</p>
      </div>
    </div>
    <form class="filters" @submit.prevent="search">
      <div class="field"><label for="q">Client ou référence</label><input id="q" v-model="filters.q" class="input" placeholder="SH-… ou nom" /></div>
      <div class="field">
        <label for="status">Statut</label>
        <select id="status" v-model="filters.status" class="input"><option value="">Tous</option><option v-for="s in statuses" :key="s" :value="s">{{ STATUS[s] }}</option></select>
      </div>
      <div class="field">
        <label for="prop">Établissement</label>
        <select id="prop" v-model="filters.propertyId" class="input"><option value="">Tous</option><option v-for="p in properties" :key="p.id" :value="p.id">{{ p.name }}</option></select>
      </div>
      <div class="field"><label for="from">Du</label><input id="from" v-model="filters.from" class="input" type="date" /></div>
      <div class="field"><label for="to">Au</label><input id="to" v-model="filters.to" class="input" type="date" /></div>
      <button class="btn primary">Filtrer</button>
    </form>
    <p v-if="error" class="alert">{{ error }}</p>
    <div class="card">
      <p v-if="page && !page.items.length" class="empty">Aucune réservation pour ces critères.</p>
      <table v-else class="table">
        <thead><tr><th>Référence</th><th>Client</th><th>Prestation</th><th>Dates</th><th>Statut</th><th class="num">Montant</th></tr></thead>
        <tbody>
          <tr v-for="b in page?.items ?? []" :key="b.id" class="clickable" @click="open = b">
            <td><strong>{{ b.reference }}</strong></td>
            <td>{{ b.guest.name }}<div class="muted small">{{ b.adults + b.children }} pers.</div></td>
            <td>{{ b.title }}</td>
            <td>{{ when(b) }}</td>
            <td><StatusBadge :status="b.status" /></td>
            <td class="num">{{ money(b.total) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="page && page.total > page.size" class="row pager">
      <button class="btn sm" :disabled="pageNo === 1" @click="pageNo--; load()">Précédent</button>
      <span class="muted small">Page {{ pageNo }} / {{ Math.ceil(page.total / page.size) }}</span>
      <button class="btn sm" :disabled="pageNo * page.size >= page.total" @click="pageNo++; load()">Suivant</button>
    </div>
    <BookingPanel v-if="open" :booking="open" @close="open = null" @changed="load" />
  </div>
</template>

<style scoped>
.clickable { cursor: pointer; }
.pager { margin-top: 12px; justify-content: center; }
</style>
