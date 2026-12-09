import { createRouter, createWebHashHistory } from 'vue-router';
import TimerPage from '@/pages/TimerPage.vue';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'timer', component: TimerPage },
    { path: '/history', name: 'history', component: () => import('@/pages/HistoryPage.vue') },
    { path: '/stats', name: 'stats', component: () => import('@/pages/StatsPage.vue') },
    { path: '/customize', name: 'customize', component: () => import('@/pages/CustomizePage.vue') },
    { path: '/settings', name: 'settings', component: () => import('@/pages/SettingsPage.vue') },
    { path: '/about', name: 'about', component: () => import('@/pages/AboutPage.vue') },
    // Rendered alone (no nav, transparent background) inside the always-on-top mini window.
    { path: '/mini', name: 'mini', component: () => import('@/pages/MiniPage.vue'), meta: { bare: true } },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
});
