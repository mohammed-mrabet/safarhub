<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { api } from '../api/client';
import type { Booking, Dashboard } from '../api/types';
import BookingPanel from '../components/BookingPanel.vue';
import StatusBadge from '../components/StatusBadge.vue';
import { money, STATUS } from '../domain/format';
import { useLive } from '../stores/live';
import { useSession } from '../stores/session';

const session = useSession();
const live = useLive();
const data = ref<Dashboard | null>(null);
const error = ref('');
const open = ref<Booking | null>(null);

async function load() {
  try {
    data.value = await api.get<Dashboard>('/api/partner/dashboard');
  } catch {
    error.value = 'Impossible de charger le tableau de bord.';
  }
}

let stop: (() => void) | undefined;
onMounted(() => {
  void load();
  stop = live.onNotification(() => void load());
});
onUnmounted(() => stop?.());

const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 100)} %`);
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Bonjour {{ session.user?.fullName.split(' ')[0] }}</h1>
        <p class="muted">{{ data ? `Aujourd'hui, ${new Date(`${data.today}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}` : '' }}</p>
      </div>
    </div>
    <p v-if="error" class="alert">{{ error }}</p>
    <template v-if="data">
      <section class="kpis">
        <div class="card kpi"><span class="muted small">Arrivées du jour</span><strong>{{ data.arrivals.length }}</strong></div>
        <div class="card kpi"><span class="muted small">Départs du jour</span><strong>{{ data.departures.length }}</strong></div>
        <div class="card kpi"><span class="muted small">Taux d'occupation (30 prochaines nuits)</span><strong>{{ pct(data.occupancyNext30Days) }}</strong></div>
        <div class="card kpi"><span class="muted small">Chiffre d'affaires du mois</span><strong>{{ money(data.revenueThisMonth) }}</strong></div>
      </section>
      <div class="grid-2">
        <section class="card">
          <h2 class="title">Arrivées du jour</h2>
          <p v-if="!data.arrivals.length" class="empty">Aucune arrivée aujourd'hui.</p>
          <table v-else class="table">
            <tbody>
              <tr v-for="b in data.arrivals" :key="b.id" class="clickable" @click="open = b">
                <td><strong>{{ b.guest.name }}</strong><div class="muted small">{{ b.reference }} · {{ b.title }}</div></td>
                <td class="num"><StatusBadge :status="b.status" /></td>
              </tr>
            </tbody>
          </table>
        </section>
        <section class="card">
          <h2 class="title">Réservations (30 derniers jours)</h2>
          <table class="table">
            <tbody>
              <tr v-for="(n, s) in data.bookingsLast30DaysByStatus" :key="s">
                <td>{{ STATUS[s] }}</td>
                <td class="num"><strong>{{ n }}</strong></td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
    </template>
    <BookingPanel v-if="open" :booking="open" @close="open = null" @changed="load" />
  </div>
</template>

<style scoped>
.title { padding: 16px 16px 4px; }
.clickable { cursor: pointer; }
</style>
