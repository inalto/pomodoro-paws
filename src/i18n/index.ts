// All UI copy is Italian and lives under src/i18n/it/. One file per area, each owned by one feature.
// Usage: `import { t } from '@/i18n'` then `t.timer.start`.
import { common } from './it/common';
import { timer } from './it/timer';
import { history } from './it/history';
import { stats } from './it/stats';
import { settings } from './it/settings';
import { customize } from './it/customize';
import { about } from './it/about';
import { mini } from './it/mini';
import { updates } from './it/updates';

export const t = { common, timer, history, stats, settings, customize, about, mini, updates };
