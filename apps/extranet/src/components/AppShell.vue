<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import { useLive } from '../stores/live';
import { useSession } from '../stores/session';

const session = useSession();
const live = useLive();
const router = useRouter();

onMounted(() => live.connect());
onUnmounted(() => live.disconnect());

async function logout() {
  live.disconnect();
  await session.logout();
  await router.push('/login');
}
</script>

<template>
  <div class="shell">
    <aside class="side">
      <div class="brand">
        <span class="mark" aria-hidden="true" />
        <div>
          <strong>SafarHub</strong>
          <div class="muted small">Extranet partenaires</div>
        </div>
      </div>
      <nav aria-label="Navigation">
        <RouterLink to="/" class="nav">Tableau de bord</RouterLink>
        <RouterLink to="/reservations" class="nav">Réservations</RouterLink>
        <RouterLink to="/tarifs" class="nav">Tarifs &amp; disponibilités</RouterLink>
        <RouterLink to="/etablissements" class="nav">Établissements</RouterLink>
        <RouterLink to="/excursions" class="nav">Excursions</RouterLink>
        <RouterLink to="/avis" class="nav">Avis clients</RouterLink>
        <RouterLink to="/codes-promo" class="nav">Codes promo</RouterLink>
      </nav>
      <div class="spacer" />
      <div class="me">
        <div class="row">
          <span class="dot" :style="{ background: live.connected ? 'var(--s-checked_in)' : 'var(--line-strong)' }" :title="live.connected ? 'Temps réel connecté' : 'Temps réel déconnecté'" />
          <strong class="name">{{ session.user?.fullName }}</strong>
        </div>
        <div class="muted small">{{ session.isAdmin ? 'Administrateur plateforme' : `Partenaire · ${session.user?.orgId}` }}</div>
        <button class="btn sm ghost logout" @click="logout">Se déconnecter</button>
      </div>
    </aside>
    <main class="main"><slot /></main>

    <div class="toasts" aria-live="polite">
      <div v-for="t in live.toasts" :key="t.key" class="toast card" @click="live.dismiss(t.key)">
        <strong>{{ t.message }}</strong>
        <span class="muted small">à l'instant</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.shell { display: grid; grid-template-columns: 240px 1fr; min-height: 100vh; }
.side { background: #fbfaf7; border-right: 1px solid var(--line); padding: 20px 14px; display: flex; flex-direction: column; gap: 22px; position: sticky; top: 0; height: 100vh; }
.brand { display: flex; align-items: center; gap: 10px; padding: 0 6px; }
.mark {
  width: 32px; height: 32px; border-radius: 8px; background-color: var(--accent);
  background-image: repeating-conic-gradient(from 45deg, rgba(255,255,255,0.2) 0 25%, transparent 0 50%); background-size: 12px 12px;
}
nav { display: flex; flex-direction: column; gap: 2px; }
.nav { padding: 8px 10px; border-radius: 7px; color: var(--ink-2); text-decoration: none; font-weight: 550; }
.nav:hover { background: #f0eee9; }
.nav.router-link-exact-active { background: var(--surface); color: var(--ink); box-shadow: inset 0 0 0 1px var(--line); }
.me { padding: 10px; border-top: 1px solid var(--line); }
.name { font-size: 13px; }
.logout { margin-top: 6px; padding-left: 0; color: var(--muted); }
.main { min-width: 0; }
.toasts { position: fixed; right: 20px; bottom: 20px; display: flex; flex-direction: column; gap: 8px; z-index: 50; }
.toast { padding: 12px 14px; width: 340px; display: flex; flex-direction: column; gap: 2px; border-left: 3px solid var(--accent); cursor: pointer; animation: in 0.18s ease-out; }
@keyframes in { from { transform: translateY(6px); opacity: 0; } }
</style>
