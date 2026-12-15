<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api, ApiError } from '../api/client';
import type { PartnerReview, ReviewInsights, Sentiment } from '../api/types';
import { ASPECTS, formatDateTime, priorities, SENTIMENT } from '../domain/format';
import { useSession } from '../stores/session';

const session = useSession();
const reviews = ref<PartnerReview[]>([]);
const insights = ref<ReviewInsights | null>(null);
const sentiment = ref<'' | Sentiment>('');
const drafts = ref<Record<string, string>>({});
const error = ref('');
const message = ref('');

const aspects = computed(() => Object.entries(insights.value?.aspects ?? {}).filter(([, a]) => a.positive + a.negative > 0));
const toFix = computed(() => priorities(insights.value?.aspects ?? {}).slice(0, 3));

async function load() {
  error.value = '';
  try {
    const q = sentiment.value ? `?sentiment=${sentiment.value}` : '';
    const [list, summary] = await Promise.all([
      api.get<{ items: PartnerReview[] }>(`/api/partner/reviews${q}`),
      api.get<ReviewInsights>('/api/partner/reviews/insights'),
    ]);
    reviews.value = list.items;
    insights.value = summary;
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  }
}

async function reply(r: PartnerReview) {
  error.value = '';
  try {
    const updated = await api.post<PartnerReview>(`/api/partner/reviews/${r.id}/reply`, { reply: drafts.value[r.id] ?? '' });
    reviews.value = reviews.value.map((x) => (x.id === r.id ? updated : x));
    delete drafts.value[r.id];
    message.value = `Réponse publiée sous l’avis de ${r.author}.`;
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  }
}

async function moderate(r: PartnerReview) {
  const status = r.status === 'published' ? 'hidden' : 'published';
  try {
    const updated = await api.post<PartnerReview>(`/api/partner/reviews/${r.id}/status`, { status });
    reviews.value = reviews.value.map((x) => (x.id === r.id ? updated : x));
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur réseau';
  }
}

const pct = (n: number, total: number) => `${total ? (n / total) * 100 : 0}%`;

onMounted(load);
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Avis clients</h1>
        <p class="muted">Ce que disent vos voyageurs, analysé par thème (français, anglais, arabe).</p>
      </div>
      <div class="field">
        <label for="sentiment">Tonalité</label>
        <select id="sentiment" v-model="sentiment" class="input" @change="load">
          <option value="">Toutes</option>
          <option v-for="(label, key) in SENTIMENT" :key="key" :value="key">{{ label }}</option>
        </select>
      </div>
    </div>
    <p v-if="message" class="ok">{{ message }}</p>
    <p v-if="error" class="alert" role="alert">{{ error }}</p>

    <div v-if="insights" class="kpis">
      <div class="card kpi"><span class="muted small">Note moyenne</span><strong>{{ insights.average ?? '—' }} <small class="muted">/ 5</small></strong></div>
      <div class="card kpi"><span class="muted small">Avis publiés</span><strong>{{ insights.count }}</strong></div>
      <div class="card kpi wide">
        <span class="muted small">À améliorer en priorité</span>
        <strong class="themes">{{ toFix.length ? toFix.map((a) => ASPECTS[a] ?? a).join(' · ') : 'Rien de signalé' }}</strong>
      </div>
    </div>

    <section v-if="aspects.length" class="card pad">
      <h2>Thèmes</h2>
      <table class="table" aria-label="Mentions par thème">
        <thead><tr><th>Thème</th><th>Répartition</th><th class="num">Positives</th><th class="num">Négatives</th></tr></thead>
        <tbody>
          <tr v-for="[name, a] in aspects" :key="name">
            <td>{{ ASPECTS[name] ?? name }}</td>
            <td>
              <div class="split" aria-hidden="true">
                <span class="pos" :style="{ width: pct(a.positive, a.positive + a.negative) }" />
                <span class="neg" :style="{ width: pct(a.negative, a.positive + a.negative) }" />
              </div>
            </td>
            <td class="num">{{ a.positive }}</td>
            <td class="num">{{ a.negative }}</td>
          </tr>
        </tbody>
      </table>
      <p class="muted small">Analyse lexicale automatique (service « reviews ») : utile pour repérer des tendances, pas infaillible. Lisez les avis.</p>
    </section>

    <p v-if="!reviews.length" class="empty card">Aucun avis pour ces critères.</p>
    <ul class="list">
      <li v-for="r in reviews" :key="r.id" class="card pad stack review" :data-review="r.bookingReference">
        <div class="row">
          <strong>{{ r.author }}</strong>
          <span class="stars" :aria-label="`${r.rating} sur 5`">{{ '★'.repeat(r.rating) }}{{ '☆'.repeat(5 - r.rating) }}</span>
          <span v-if="r.analysis" class="badge" :class="`s-${r.analysis.label}`">{{ SENTIMENT[r.analysis.label] }}</span>
          <span v-else class="badge">Analyse en cours</span>
          <span v-if="r.status === 'hidden'" class="badge s-negative">Masqué</span>
          <span class="spacer" />
          <span class="muted small">{{ r.title }} · {{ r.bookingReference }} · {{ formatDateTime(r.createdAt) }}</span>
        </div>
        <p :lang="r.locale" :dir="r.locale === 'ar' ? 'rtl' : 'ltr'" class="comment">{{ r.comment }}</p>
        <div v-if="r.analysis && Object.keys(r.analysis.aspects).length" class="row chips">
          <span
            v-for="(score, aspect) in r.analysis.aspects" :key="aspect"
            class="chip" :class="score > 0 ? 'up' : 'down'"
            :title="(r.analysis.evidence[aspect] ?? []).join(', ')"
          >{{ score > 0 ? '▲' : '▼' }} {{ ASPECTS[aspect] ?? aspect }}</span>
        </div>
        <blockquote v-if="r.reply" class="reply"><strong>Votre réponse</strong><br>{{ r.reply }}</blockquote>
        <div v-else class="row">
          <input v-model="drafts[r.id]" class="input grow" maxlength="1000" :aria-label="`Répondre à ${r.author}`" placeholder="Répondre publiquement…" />
          <button class="btn primary sm" :disabled="!drafts[r.id]?.trim()" @click="reply(r)">Publier</button>
        </div>
        <div v-if="session.isAdmin" class="row">
          <button class="btn sm ghost" @click="moderate(r)">{{ r.status === 'published' ? 'Masquer (modération)' : 'Republier' }}</button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.pad { padding: 18px 20px; margin-bottom: 14px; }
.pad h2 { margin: 0 0 8px; font-size: 16px; }
.kpis { grid-template-columns: 1fr 1fr 2fr; }
.themes { font-size: 17px !important; }
.split { display: flex; height: 8px; width: 220px; border-radius: 4px; overflow: hidden; gap: 2px; background: var(--line); }
.pos { background: var(--s-checked_in); }
.neg { background: var(--danger); }
.list { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
.comment { margin: 0; white-space: pre-line; }
.stars { color: #b7791f; letter-spacing: 1px; }
.chips { flex-wrap: wrap; }
.chip { font-size: 12px; padding: 2px 8px; border-radius: 999px; }
.chip.up { background: #e1f2e8; color: #1f6b45; }
.chip.down { background: var(--danger-soft); color: var(--danger); }
.s-positive { background: #e1f2e8; color: #1f6b45; }
.s-negative { background: var(--danger-soft); color: var(--danger); }
.s-mixed { background: #fbefd9; color: #8a5a12; }
.reply { margin: 0; padding: 8px 12px; border-left: 3px solid var(--accent); background: #f1f4fb; border-radius: 6px; }
.grow { flex: 1; }
.ok { color: var(--s-checked_in); font-weight: 600; }
</style>
