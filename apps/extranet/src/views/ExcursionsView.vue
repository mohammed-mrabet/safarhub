<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api, ApiError } from '../api/client';
import type { Departure, Excursion } from '../api/types';
import Modal from '../components/Modal.vue';
import { WEEKDAYS } from '../domain/calendar';
import { formatDateTime, money } from '../domain/format';

const items = ref<Excursion[]>([]);
const selected = ref<Excursion | null>(null);
const departures = ref<Departure[]>([]);
const adding = ref(false);
const form = ref({ from: '', to: '', weekdays: [1, 2, 3, 4, 5, 6, 7], time: '09:00', capacity: 12 });
const error = ref('');
const message = ref('');

async function load() {
  items.value = (await api.get<{ items: Excursion[] }>('/api/partner/excursions')).items;
  if (!selected.value && items.value.length) await select(items.value[0]);
}

async function select(e: Excursion) {
  selected.value = e;
  departures.value = (await api.get<{ items: Departure[] }>(`/api/partner/excursions/${e.id}/departures`)).items;
}

async function addDepartures() {
  error.value = '';
  try {
    const res = await api.post<{ created: number }>(`/api/partner/excursions/${selected.value!.id}/departures`, { ...form.value, capacity: Number(form.value.capacity) });
    message.value = `${res.created} départ(s) créé(s).`;
    adding.value = false;
    await select(selected.value!);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  }
}

async function cancel(d: Departure) {
  const reason = window.prompt('Motif de l’annulation (envoyé aux voyageurs, tous remboursés intégralement) :');
  if (!reason) return;
  try {
    const res = await api.post<{ cancelledBookings: number }>(`/api/partner/departures/${d.id}/cancel`, { reason });
    message.value = `Départ annulé : ${res.cancelledBookings} réservation(s) annulée(s) et remboursée(s).`;
    await select(selected.value!);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  }
}

onMounted(load);
</script>

<template>
  <div class="page">
    <div class="page-head"><div><h1>Excursions</h1><p class="muted">Départs, places vendues et annulations.</p></div></div>
    <p v-if="message" class="ok">{{ message }}</p>
    <p v-if="error && !adding" class="alert">{{ error }}</p>
    <p v-if="!items.length" class="empty card">Aucune excursion pour votre organisation.</p>
    <div v-else class="layout">
      <nav class="card list" aria-label="Excursions">
        <button v-for="e in items" :key="e.id" class="pick" :class="{ on: selected?.id === e.id }" @click="select(e)">
          <strong>{{ e.titles.fr }}</strong>
          <span class="muted small">{{ e.city }} · {{ money(e.priceAdult) }} / adulte</span>
        </button>
      </nav>
      <section v-if="selected" class="card">
        <div class="row head">
          <h2>{{ selected.titles.fr }}</h2>
          <span class="spacer" />
          <button class="btn primary sm" @click="adding = true">Programmer des départs</button>
        </div>
        <table class="table">
          <thead><tr><th>Départ</th><th>Remplissage</th><th>Statut</th><th /></tr></thead>
          <tbody>
            <tr v-for="d in departures" :key="d.id">
              <td>{{ formatDateTime(d.startsAt) }}</td>
              <td>
                <div class="bar"><div :style="{ width: `${(d.sold / d.capacity) * 100}%` }" /></div>
                <span class="small muted">{{ d.sold }} / {{ d.capacity }} places</span>
              </td>
              <td><span class="badge">{{ d.status === 'open' ? 'Ouvert' : 'Annulé' }}</span></td>
              <td class="num"><button v-if="d.status === 'open'" class="btn sm danger" @click="cancel(d)">Annuler le départ</button></td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>

    <Modal v-if="adding" title="Programmer des départs" @close="adding = false">
      <form id="deps" class="stack" @submit.prevent="addDepartures">
        <div class="grid-2">
          <div class="field"><label for="df">Du</label><input id="df" v-model="form.from" class="input" type="date" required /></div>
          <div class="field"><label for="dt">Au (inclus)</label><input id="dt" v-model="form.to" class="input" type="date" required /></div>
          <div class="field"><label for="dh">Heure (Maroc)</label><input id="dh" v-model="form.time" class="input" type="time" required /></div>
          <div class="field"><label for="dc">Places</label><input id="dc" v-model="form.capacity" class="input" type="number" min="1" max="200" /></div>
        </div>
        <fieldset class="days">
          <legend class="small">Jours</legend>
          <label v-for="w in WEEKDAYS" :key="w.n"><input v-model="form.weekdays" type="checkbox" :value="w.n" /> {{ w.label }}</label>
        </fieldset>
        <p v-if="error" class="alert" role="alert">{{ error }}</p>
      </form>
      <template #footer><button class="btn" @click="adding = false">Annuler</button><button class="btn primary" form="deps">Créer</button></template>
    </Modal>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: 300px 1fr; gap: 16px; align-items: start; }
.list { display: flex; flex-direction: column; padding: 6px; }
.pick { text-align: left; border: none; background: none; padding: 10px; border-radius: 8px; display: flex; flex-direction: column; gap: 2px; font: inherit; cursor: pointer; }
.pick.on, .pick:hover { background: var(--accent-soft); }
.head { padding: 14px 16px; }
.bar { height: 6px; width: 140px; background: #eeeae2; border-radius: 4px; overflow: hidden; margin-bottom: 2px; }
.bar div { height: 100%; background: var(--accent); }
.days { border: 1px solid var(--line); border-radius: 8px; display: flex; flex-wrap: wrap; gap: 10px; padding: 8px 10px; }
.days label { display: flex; gap: 4px; align-items: center; font-size: 12.5px; }
.ok { color: var(--s-checked_in); font-weight: 600; }
</style>
