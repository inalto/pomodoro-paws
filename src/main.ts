import { createApp } from 'vue';
import App from './App.vue';
import { installDropGuard } from './dropGuard';
import { router } from './router';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

// The mini window is transparent from its very first frame (App.vue keeps the attribute in sync later).
if (window.location.hash.startsWith('#/mini')) document.documentElement.dataset.bare = 'true';

installDropGuard();
createApp(App).use(router).mount('#app');
