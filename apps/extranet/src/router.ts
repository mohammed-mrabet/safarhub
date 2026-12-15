import { createRouter, createWebHistory } from 'vue-router';
import { useSession } from './stores/session';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: () => import('./views/LoginView.vue'), meta: { public: true } },
    { path: '/', component: () => import('./views/DashboardView.vue') },
    { path: '/reservations', component: () => import('./views/BookingsView.vue') },
    { path: '/tarifs', component: () => import('./views/RatesView.vue') },
    { path: '/etablissements', component: () => import('./views/PropertiesView.vue') },
    { path: '/excursions', component: () => import('./views/ExcursionsView.vue') },
    { path: '/avis', component: () => import('./views/ReviewsView.vue') },
    { path: '/codes-promo', component: () => import('./views/PromoCodesView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  const session = useSession();
  await session.restore();
  if (to.meta.public) return session.user ? '/' : true;
  if (!session.user) return { path: '/login', query: { next: to.fullPath } };
  return true;
});
