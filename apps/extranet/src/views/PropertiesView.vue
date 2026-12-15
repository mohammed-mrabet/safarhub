<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api, ApiError } from '../api/client';
import type { Property } from '../api/types';
import Modal from '../components/Modal.vue';
import { money, POLICY, toCentimes } from '../domain/format';
import { useSession } from '../stores/session';

const session = useSession();
const items = ref<Property[]>([]);
const creating = ref(false);
const roomFor = ref<Property | null>(null);
const error = ref('');
const AMENITIES: Record<string, string> = { wifi: 'Wi-Fi', pool: 'Piscine', spa: 'Spa', hammam: 'Hammam', parking: 'Parking', restaurant: 'Restaurant', breakfast: 'Petit-déjeuner', air_conditioning: 'Climatisation', terrace: 'Terrasse', airport_shuttle: 'Navette aéroport', family_rooms: 'Chambres familiales', accessible: 'Accessible PMR' };
const blank = () => ({ name: '', type: 'riad', city: '', address: '', descFr: '', descEn: '', descAr: '', stars: '', amenities: [] as string[], cancellationPolicy: 'flexible', touristTax: '25', orgId: '' });
const p = ref(blank());
const r = ref({ fr: '', en: '', ar: '', maxGuests: 2, totalUnits: 1, basePrice: '' });

async function load() {
  items.value = (await api.get<{ items: Property[] }>('/api/partner/properties')).items;
}
onMounted(load);

async function create() {
  error.value = '';
  try {
    await api.post('/api/partner/properties', {
      name: p.value.name, type: p.value.type, city: p.value.city, address: p.value.address,
      description: Object.fromEntries(Object.entries({ fr: p.value.descFr, en: p.value.descEn, ar: p.value.descAr }).filter(([, v]) => v.trim())),
      stars: p.value.stars ? Number(p.value.stars) : null, amenities: p.value.amenities, cancellationPolicy: p.value.cancellationPolicy,
      touristTaxPerAdultNight: toCentimes(p.value.touristTax) ?? 0,
      ...(session.isAdmin ? { orgId: p.value.orgId } : {}),
    });
    creating.value = false;
    p.value = blank();
    await load();
  } catch (e) {
    error.value = e instanceof ApiError ? `${e.message} ${Object.entries(e.errors).map(([k, v]) => `${k} : ${v.join(', ')}`).join(' · ')}` : 'Erreur réseau';
  }
}

async function addRoom() {
  error.value = '';
  try {
    await api.post(`/api/partner/properties/${roomFor.value!.id}/room-types`, {
      name: Object.fromEntries(Object.entries({ fr: r.value.fr, en: r.value.en, ar: r.value.ar }).filter(([, v]) => v.trim())),
      maxGuests: Number(r.value.maxGuests), totalUnits: Number(r.value.totalUnits), basePrice: toCentimes(r.value.basePrice) ?? 0,
    });
    roomFor.value = null;
    r.value = { fr: '', en: '', ar: '', maxGuests: 2, totalUnits: 1, basePrice: '' };
    await load();
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  }
}

async function setStatus(property: Property, status: Property['status']) {
  error.value = '';
  try {
    await api.post(`/api/partner/properties/${property.id}/status`, { status });
    await load();
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>Établissements</h1><p class="muted">Fiches visibles sur le site, en français, anglais et arabe.</p></div>
      <button class="btn primary" @click="creating = true">Ajouter un établissement</button>
    </div>
    <p v-if="error && !creating && !roomFor" class="alert">{{ error }}</p>
    <div class="stack">
      <section v-for="prop in items" :key="prop.id" class="card item">
        <div class="row">
          <h2>{{ prop.name }}</h2>
          <span class="badge">{{ prop.city }}</span>
          <span class="badge" :class="prop.status">{{ { draft: 'Brouillon', published: 'En ligne', archived: 'Archivé' }[prop.status] }}</span>
          <span v-if="session.isAdmin" class="muted small">{{ prop.orgId }}</span>
          <span class="spacer" />
          <button v-if="prop.status !== 'published'" class="btn sm primary" @click="setStatus(prop, 'published')">Mettre en ligne</button>
          <button v-else class="btn sm" @click="setStatus(prop, 'draft')">Retirer du site</button>
          <button class="btn sm" @click="roomFor = prop">Ajouter une chambre</button>
        </div>
        <p class="muted small">{{ POLICY[prop.cancellationPolicy] }} · taxe de séjour {{ money(prop.touristTaxPerAdultNight) }} / adulte / nuit</p>
        <table v-if="prop.roomTypes.length" class="table">
          <thead><tr><th>Chambre</th><th>Capacité</th><th>Unités</th><th class="num">Prix de base</th></tr></thead>
          <tbody>
            <tr v-for="rt in prop.roomTypes" :key="rt.id">
              <td>{{ rt.name.fr }}<span v-if="!rt.active" class="muted"> (inactive)</span></td>
              <td>{{ rt.maxGuests }} pers.</td>
              <td>{{ rt.totalUnits }}</td>
              <td class="num">{{ money(rt.basePrice) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted small">Aucune chambre : ajoutez-en une avant de mettre en ligne.</p>
      </section>
    </div>

    <Modal v-if="creating" title="Nouvel établissement" wide @close="creating = false">
      <form id="create" class="stack" @submit.prevent="create">
        <div class="grid-2">
          <div class="field"><label for="n">Nom</label><input id="n" v-model="p.name" class="input" required /></div>
          <div class="field"><label for="ty">Type</label><select id="ty" v-model="p.type" class="input"><option value="riad">Riad</option><option value="hotel">Hôtel</option><option value="guesthouse">Maison d'hôtes</option><option value="kasbah">Kasbah</option></select></div>
          <div class="field"><label for="ci">Ville</label><input id="ci" v-model="p.city" class="input" required /></div>
          <div class="field"><label for="ad">Adresse</label><input id="ad" v-model="p.address" class="input" required /></div>
          <div class="field"><label for="st">Étoiles (hôtels)</label><input id="st" v-model="p.stars" class="input" type="number" min="1" max="5" /></div>
          <div class="field"><label for="tx">Taxe de séjour (MAD / adulte / nuit)</label><input id="tx" v-model="p.touristTax" class="input" inputmode="decimal" /></div>
          <div class="field"><label for="po">Annulation</label><select id="po" v-model="p.cancellationPolicy" class="input"><option v-for="(l, k) in POLICY" :key="k" :value="k">{{ l }}</option></select></div>
          <div v-if="session.isAdmin" class="field"><label for="org">Organisation partenaire</label><input id="org" v-model="p.orgId" class="input" required pattern="[A-Za-z0-9-]{1,64}" /></div>
        </div>
        <div class="field"><label for="df">Description (français, 20 caractères min.)</label><textarea id="df" v-model="p.descFr" class="input" required minlength="20" /></div>
        <div class="grid-2">
          <div class="field"><label for="de">Description (anglais)</label><textarea id="de" v-model="p.descEn" class="input" /></div>
          <div class="field"><label for="da">Description (arabe)</label><textarea id="da" v-model="p.descAr" class="input" dir="rtl" lang="ar" /></div>
        </div>
        <fieldset class="amen">
          <legend class="small">Équipements</legend>
          <label v-for="(l, k) in AMENITIES" :key="k"><input v-model="p.amenities" type="checkbox" :value="k" /> {{ l }}</label>
        </fieldset>
        <p v-if="error" class="alert" role="alert">{{ error }}</p>
      </form>
      <template #footer><button class="btn" @click="creating = false">Annuler</button><button class="btn primary" form="create">Créer (brouillon)</button></template>
    </Modal>

    <Modal v-if="roomFor" :title="`Nouvelle chambre — ${roomFor.name}`" @close="roomFor = null">
      <form id="room" class="stack" @submit.prevent="addRoom">
        <div class="field"><label for="rf">Nom (français)</label><input id="rf" v-model="r.fr" class="input" required /></div>
        <div class="grid-2">
          <div class="field"><label for="re">Nom (anglais)</label><input id="re" v-model="r.en" class="input" /></div>
          <div class="field"><label for="ra">Nom (arabe)</label><input id="ra" v-model="r.ar" class="input" dir="rtl" lang="ar" /></div>
          <div class="field"><label for="rg">Personnes max.</label><input id="rg" v-model="r.maxGuests" class="input" type="number" min="1" max="12" /></div>
          <div class="field"><label for="ru">Nombre de chambres</label><input id="ru" v-model="r.totalUnits" class="input" type="number" min="1" /></div>
        </div>
        <div class="field"><label for="rp">Prix de base par nuit (MAD)</label><input id="rp" v-model="r.basePrice" class="input" inputmode="decimal" required /></div>
        <p class="muted small">Un an de calendrier est ouvert à la vente avec ces valeurs ; ajustez ensuite dans « Tarifs ».</p>
        <p v-if="error" class="alert" role="alert">{{ error }}</p>
      </form>
      <template #footer><button class="btn" @click="roomFor = null">Annuler</button><button class="btn primary" form="room">Ajouter</button></template>
    </Modal>
  </div>
</template>

<style scoped>
.item { padding: 16px; display: flex; flex-direction: column; gap: 8px; }
.badge.published { background: #e3f3ea; color: var(--s-checked_in); }
.badge.draft { background: #fff3df; color: var(--s-held); }
.amen { border: 1px solid var(--line); border-radius: 8px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding: 10px; }
.amen label { display: flex; gap: 6px; align-items: center; font-size: 13px; }
</style>
