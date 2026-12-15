<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import { useSession } from '../stores/session';

const session = useSession();
const router = useRouter();
const route = useRoute();
const email = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  busy.value = true;
  error.value = '';
  try {
    await session.login(email.value, password.value);
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') && !route.query.next.startsWith('//') ? route.query.next : '/';
    await router.push(next);
  } catch (e) {
    error.value = e instanceof ApiError && e.status === 429 ? 'Trop de tentatives. Réessayez dans une minute.'
      : e instanceof ApiError && e.status === 403 ? e.message
      : 'Identifiants incorrects.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="login">
    <form class="card box stack" @submit.prevent="submit">
      <div class="head">
        <span class="mark" aria-hidden="true" />
        <h1>Extranet SafarHub</h1>
        <p class="muted">Espace des hôtels, riads et organisateurs d'excursions partenaires.</p>
      </div>
      <div class="field">
        <label for="email">E-mail professionnel</label>
        <input id="email" v-model="email" class="input" type="email" autocomplete="username" required />
      </div>
      <div class="field">
        <label for="password">Mot de passe</label>
        <input id="password" v-model="password" class="input" type="password" autocomplete="current-password" required />
      </div>
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
      <button class="btn primary" :disabled="busy">Se connecter</button>
    </form>
  </div>
</template>

<style scoped>
.login { min-height: 100vh; display: grid; place-items: center; padding: 20px; background: linear-gradient(135deg, #f5f4f0, #eae4d8); }
.box { width: 380px; padding: 28px; }
.head { display: flex; flex-direction: column; gap: 6px; }
.head p { margin: 0; }
.mark {
  width: 40px; height: 40px; border-radius: 10px; background-color: var(--accent);
  background-image: repeating-conic-gradient(from 45deg, rgba(255,255,255,0.2) 0 25%, transparent 0 50%); background-size: 14px 14px;
}
</style>
