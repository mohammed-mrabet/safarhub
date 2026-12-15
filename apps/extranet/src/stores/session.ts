import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api, ApiError } from '../api/client';
import type { Role, User } from '../api/types';

export const useSession = defineStore('session', () => {
  const user = ref<User | null>(null);
  const ready = ref(false);

  api.onSessionChange = (s) => {
    user.value = s?.user ?? null;
  };

  const has = (role: Role) => user.value?.roles.includes(role) ?? false;
  const isAdmin = computed(() => has('ADMIN'));
  const isPartner = computed(() => has('PARTNER') || has('ADMIN'));

  async function restore() {
    if (!ready.value) {
      await api.restore().catch(() => null);
      if (user.value && !isPartner.value) await api.logout();
      ready.value = true;
    }
  }

  /** The extranet is for partners and the platform team: a traveller account is refused. */
  async function login(email: string, password: string) {
    await api.login(email, password);
    if (!isPartner.value) {
      await api.logout();
      throw new ApiError(403, 'Cet espace est réservé aux établissements partenaires.');
    }
  }

  async function logout() {
    await api.logout();
  }

  return { user, ready, isAdmin, isPartner, has, restore, login, logout };
});
