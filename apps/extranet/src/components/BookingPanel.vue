<script setup lang="ts">
import { ref } from 'vue';
import { api, ApiError } from '../api/client';
import type { Booking, Transition } from '../api/types';
import { money, POLICY, TRANSITION, when } from '../domain/format';
import Modal from './Modal.vue';
import StatusBadge from './StatusBadge.vue';

const props = defineProps<{ booking: Booking }>();
const emit = defineEmits<{ close: []; changed: [b: Booking] }>();

const current = ref<Booking>(props.booking);
const reason = ref('');
const error = ref('');
const busy = ref(false);

async function invoice() {
  error.value = '';
  try {
    const url = URL.createObjectURL(await api.blob(`/api/partner/bookings/${current.value.id}/invoice`));
    const a = Object.assign(document.createElement('a'), { href: url, download: `facture-${current.value.reference}.pdf` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  }
}

async function apply(transition: Transition) {
  if (transition === 'cancel' && !reason.value.trim()) {
    error.value = 'Indiquez un motif : il est envoyé au voyageur.';
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    current.value = await api.post<Booking>(`/api/partner/bookings/${current.value.id}/transitions`, {
      transition,
      expectedVersion: current.value.version,
      reason: reason.value.trim(),
    });
    emit('changed', current.value);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Modal title="Réservation" wide @close="emit('close')">
    <div class="stack">
      <div class="row">
        <h2>{{ current.reference }}</h2>
        <StatusBadge :status="current.status" />
        <span class="spacer" />
        <strong>{{ money(current.total) }}</strong>
        <button v-if="current.paidAt" class="btn sm" @click="invoice">Facture PDF</button>
      </div>
      <div class="grid-2">
        <div class="stack info">
          <div><span class="muted small">Prestation</span><div>{{ current.title }}</div></div>
          <div><span class="muted small">Dates</span><div>{{ when(current) }}</div></div>
          <div><span class="muted small">Voyageurs</span><div>{{ current.adults }} adulte(s){{ current.children ? `, ${current.children} enfant(s)` : '' }}{{ current.kind === 'stay' ? ` · ${current.units} chambre(s)` : '' }}</div></div>
          <div><span class="muted small">Conditions</span><div>{{ POLICY[current.cancellationPolicy] }}</div></div>
        </div>
        <div class="stack info">
          <div><span class="muted small">Client</span><div>{{ current.guest.name }}</div></div>
          <div><span class="muted small">Contact</span><div><a :href="`mailto:${current.guest.email}`">{{ current.guest.email }}</a><span v-if="current.guest.phone"> · {{ current.guest.phone }}</span></div></div>
          <div v-if="current.specialRequests"><span class="muted small">Demandes</span><div class="requests">{{ current.specialRequests }}</div></div>
          <div><span class="muted small">Détail du prix</span><div>{{ money(current.subtotal) }}<span v-if="current.discount"> − {{ money(current.discount) }} ({{ current.promoCode }})</span> + taxe de séjour {{ money(current.touristTax) }}</div></div>
          <div v-if="current.refundAmount !== null"><span class="muted small">Remboursé</span><div>{{ money(current.refundAmount) }}<span v-if="current.cancelReason" class="muted"> — {{ current.cancelReason }}</span></div></div>
        </div>
      </div>
      <div v-if="current.allowedTransitions.length" class="stack actions">
        <div v-if="current.allowedTransitions.includes('cancel')" class="field">
          <label for="reason">Motif (obligatoire pour annuler, envoyé au voyageur)</label>
          <input id="reason" v-model="reason" class="input" maxlength="300" />
        </div>
        <div class="row" style="flex-wrap: wrap">
          <button
            v-for="t in current.allowedTransitions" :key="t"
            class="btn" :class="t === 'cancel' ? 'danger' : 'primary'" :disabled="busy" @click="apply(t)"
          >{{ TRANSITION[t] }}</button>
        </div>
      </div>
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
    </div>
  </Modal>
</template>

<style scoped>
.info > div { display: flex; flex-direction: column; gap: 2px; }
.requests { white-space: pre-wrap; }
.actions { border-top: 1px solid var(--line); padding-top: 14px; }
</style>
