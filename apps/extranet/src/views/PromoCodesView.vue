<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api, ApiError } from '../api/client';
import type { PromoCode } from '../api/types';
import Modal from '../components/Modal.vue';
import { useSession } from '../stores/session';

const session = useSession();
const items = ref<PromoCode[]>([]);
const creating = ref(false);
const today = new Date().toISOString().slice(0, 10);
const blank = () => ({ code: '', percentOff: 10, validFrom: today, validUntil: '', maxRedemptions: 100, minNights: 1 });
const form = ref(blank());
const error = ref('');
const message = ref('');

async function load() {
  items.value = (await api.get<{ items: PromoCode[] }>('/api/partner/promo-codes')).items;
}

async function create() {
  error.value = '';
  try {
    const rest = form.value;
    const created = await api.post<PromoCode>('/api/partner/promo-codes', {
      ...rest,
      code: rest.code.trim().toUpperCase(),
      percentOff: Number(rest.percentOff),
      maxRedemptions: Number(rest.maxRedemptions),
      minNights: Number(rest.minNights),
    });
    message.value = `Code ${created.code} créé : -${created.percentOff} % sur l’hébergement.`;
    creating.value = false;
    form.value = blank();
    await load();
  } catch (e) {
    error.value = e instanceof ApiError ? [e.message, ...Object.values(e.errors).flat()].join(' ') : 'Erreur réseau';
  }
}

async function deactivate(c: PromoCode) {
  if (!window.confirm(`Désactiver ${c.code} ? Les réservations déjà faites gardent leur réduction.`)) return;
  await api.post(`/api/partner/promo-codes/${c.id}/deactivate`);
  await load();
}

onMounted(load);
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Codes promo</h1>
        <p class="muted">Réductions en pourcentage sur l’hébergement (jamais sur la taxe de séjour). Un code par voyageur.</p>
      </div>
      <button class="btn primary" @click="creating = true">Nouveau code</button>
    </div>
    <p v-if="message" class="ok">{{ message }}</p>
    <p v-if="!items.length" class="empty card">Aucun code promo.</p>
    <div v-else class="card">
      <table class="table">
        <thead><tr><th>Code</th><th class="num">Réduction</th><th>Validité</th><th class="num">Utilisations</th><th>Conditions</th><th>Statut</th><th /></tr></thead>
        <tbody>
          <tr v-for="c in items" :key="c.id">
            <td><code>{{ c.code }}</code><div v-if="!c.orgId" class="muted small">Plateforme</div></td>
            <td class="num">-{{ c.percentOff }} %</td>
            <td>{{ c.validFrom }} → {{ c.validUntil }}</td>
            <td class="num">{{ c.redemptions }} / {{ c.maxRedemptions }}</td>
            <td>{{ c.minNights > 1 ? `${c.minNights} nuits min.` : '—' }}</td>
            <td><span class="badge" :class="c.active ? 'on' : 'off'">{{ c.active ? 'Actif' : 'Désactivé' }}</span></td>
            <td class="num"><button v-if="c.active" class="btn sm danger" @click="deactivate(c)">Désactiver</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <Modal v-if="creating" title="Nouveau code promo" @close="creating = false">
      <form class="stack" @submit.prevent="create">
        <div class="field"><label for="code">Code (4 à 32 lettres ou chiffres)</label><input id="code" v-model="form.code" class="input" required pattern="[A-Za-z0-9]{4,32}" /></div>
        <div class="row">
          <div class="field"><label for="pct">Réduction (%)</label><input id="pct" v-model="form.percentOff" class="input" type="number" min="1" max="50" required /></div>
          <div class="field"><label for="max">Utilisations max.</label><input id="max" v-model="form.maxRedemptions" class="input" type="number" min="1" required /></div>
          <div class="field"><label for="nights">Nuits min.</label><input id="nights" v-model="form.minNights" class="input" type="number" min="1" max="30" required /></div>
        </div>
        <div class="row">
          <div class="field"><label for="from">Du</label><input id="from" v-model="form.validFrom" class="input" type="date" required /></div>
          <div class="field"><label for="until">Au</label><input id="until" v-model="form.validUntil" class="input" type="date" required /></div>
        </div>
        <p v-if="session.isAdmin" class="muted small">Créé par l’équipe SafarHub : code plateforme, valable chez tous les partenaires.</p>
        <p v-if="error" class="alert" role="alert">{{ error }}</p>
        <div class="row"><span class="spacer" /><button class="btn" type="button" @click="creating = false">Annuler</button><button class="btn primary" type="submit">Créer</button></div>
      </form>
    </Modal>
  </div>
</template>

<style scoped>
.on { background: #e1f2e8; color: #1f6b45; }
.off { background: var(--line); color: var(--muted); }
.ok { color: var(--s-checked_in); font-weight: 600; }
</style>
