<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { api, ApiError } from '../api/client';
import type { Night, Property } from '../api/types';
import { addDays, grid, level, WEEKDAYS } from '../domain/calendar';
import { money, toCentimes } from '../domain/format';

const properties = ref<Property[]>([]);
const roomTypeId = ref('');
const from = ref(new Date().toISOString().slice(0, 10));
const nights = ref<Night[]>([]);
const form = ref({ from: '', to: '', weekdays: [1, 2, 3, 4, 5, 6, 7], price: '', allotment: '', closed: '' as '' | 'open' | 'close' });
const message = ref('');
const error = ref('');
const busy = ref(false);

const rooms = computed(() => properties.value.flatMap((p) => p.roomTypes.map((r) => ({ id: r.id, label: `${p.name} — ${r.name.fr}` }))));
const byDate = computed(() => new Map(nights.value.map((n) => [n.date, n])));
const cells = computed(() => grid(from.value, 35));

async function load() {
  if (!roomTypeId.value) return;
  const res = await api.get<{ nights: Night[] }>(`/api/partner/room-types/${roomTypeId.value}/calendar?from=${from.value}&to=${addDays(from.value, 35)}`);
  nights.value = res.nights;
}

onMounted(async () => {
  properties.value = (await api.get<{ items: Property[] }>('/api/partner/properties')).items;
  roomTypeId.value = rooms.value[0]?.id ?? '';
});
watch([roomTypeId, from], () => void load());

/** First click: start of the period; second click: its last night. */
const anchor = ref<string | null>(null);
function pick(date: string) {
  if (anchor.value && date >= anchor.value) {
    form.value.to = addDays(date, 1);
    anchor.value = null;
  } else {
    anchor.value = date;
    form.value.from = date;
    form.value.to = addDays(date, 1);
  }
}

const selected = (date: string) => form.value.from && date >= form.value.from && date < form.value.to;

async function save() {
  message.value = '';
  error.value = '';
  const price = form.value.price ? toCentimes(form.value.price) : null;
  if (form.value.price && price === null) {
    error.value = 'Prix invalide (ex. 850 ou 850,50).';
    return;
  }
  busy.value = true;
  try {
    const res = await api.put<{ updated: number; conflicts: string[] }>(`/api/partner/room-types/${roomTypeId.value}/calendar`, {
      from: form.value.from,
      to: form.value.to,
      weekdays: form.value.weekdays,
      price,
      allotment: form.value.allotment === '' ? null : Number(form.value.allotment),
      closed: form.value.closed === '' ? null : form.value.closed === 'close',
    });
    message.value = `${res.updated} nuit(s) mise(s) à jour.`;
    if (res.conflicts.length) error.value = `Allotement non modifié (déjà vendu) : ${res.conflicts.join(', ')}`;
    await load();
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Tarifs &amp; disponibilités</h1>
        <p class="muted">Cliquez sur une nuit puis sur une autre pour choisir une période, puis appliquez un prix, un nombre de chambres ou une fermeture.</p>
      </div>
      <div class="row toolbar">
        <select v-model="roomTypeId" class="input" aria-label="Type de chambre"><option v-for="r in rooms" :key="r.id" :value="r.id">{{ r.label }}</option></select>
        <button class="btn" @click="from = addDays(from, -28)">←</button>
        <input v-model="from" class="input" type="date" aria-label="Début" />
        <button class="btn" @click="from = addDays(from, 28)">→</button>
      </div>
    </div>
    <div class="layout">
      <div class="card cal" role="grid" aria-label="Calendrier">
        <div v-for="w in WEEKDAYS" :key="w.n" class="head muted small">{{ w.label }}</div>
        <template v-for="(d, i) in cells" :key="d ?? `pad-${i}`">
          <div v-if="!d" />
          <button
            v-else type="button" class="night" :class="[byDate.get(d) ? level(byDate.get(d)!) : '', { selected: selected(d) }]"
            :aria-label="d" @click="pick(d)"
          >
            <span class="date">{{ Number(d.slice(8)) }}</span>
            <template v-if="byDate.get(d)">
              <span class="price">{{ money(byDate.get(d)!.price).replace(/,00/, '') }}</span>
              <span class="small">{{ byDate.get(d)!.closed ? 'Fermé' : `${byDate.get(d)!.available}/${byDate.get(d)!.allotment} dispo` }}</span>
            </template>
          </button>
        </template>
      </div>
      <form class="card editor stack" @submit.prevent="save">
        <h2>Modifier la période</h2>
        <div class="grid-2">
          <div class="field"><label for="f">Du</label><input id="f" v-model="form.from" class="input" type="date" required /></div>
          <div class="field"><label for="t">Au (exclu)</label><input id="t" v-model="form.to" class="input" type="date" required /></div>
        </div>
        <fieldset class="days">
          <legend class="small">Jours concernés</legend>
          <label v-for="w in WEEKDAYS" :key="w.n" class="day"><input v-model="form.weekdays" type="checkbox" :value="w.n" /> {{ w.label }}</label>
        </fieldset>
        <div class="field"><label for="p">Prix par nuit (MAD)</label><input id="p" v-model="form.price" class="input" inputmode="decimal" placeholder="inchangé" /></div>
        <div class="field"><label for="a">Chambres en vente</label><input id="a" v-model="form.allotment" class="input" type="number" min="0" placeholder="inchangé" /></div>
        <div class="field">
          <label for="c">Vente</label>
          <select id="c" v-model="form.closed" class="input"><option value="">inchangée</option><option value="open">Ouverte</option><option value="close">Fermée</option></select>
        </div>
        <p v-if="message" class="ok">{{ message }}</p>
        <p v-if="error" class="alert" role="alert">{{ error }}</p>
        <button class="btn primary" :disabled="busy || !form.from">Appliquer</button>
        <p class="muted small">Le nombre de chambres en vente ne peut jamais descendre sous ce qui est déjà vendu.</p>
      </form>
    </div>
  </div>
</template>

<style scoped>
.toolbar .input { width: auto; }
.layout { display: grid; grid-template-columns: 1fr 300px; gap: 16px; align-items: start; }
.cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; padding: 12px; }
.head { text-align: center; padding: 4px; font-weight: 600; }
.night { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 6px 8px; min-height: 70px; border: 1px solid var(--line); border-radius: 8px; background: #fff; font: inherit; cursor: pointer; text-align: left; }
.night .date { font-weight: 700; }
.night .price { font-size: 12.5px; font-variant-numeric: tabular-nums; }
.night.open { background: #f3f8f4; }
.night.high { background: #fff6e8; }
.night.full { background: #fbeceb; }
.night.closed { background: repeating-linear-gradient(135deg, #f0eee9 0 6px, #e6e2da 6px 12px); color: var(--muted); }
.night.selected { outline: 2px solid var(--accent); outline-offset: -1px; }
.editor { padding: 16px; position: sticky; top: 16px; }
.days { border: 1px solid var(--line); border-radius: 8px; display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 10px; }
.day { display: flex; gap: 4px; align-items: center; font-size: 12.5px; }
.ok { color: var(--s-checked_in); font-weight: 600; }
@media (max-width: 1000px) { .layout { grid-template-columns: 1fr; } }
</style>
