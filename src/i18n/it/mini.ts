import { APP_NAME } from '@/config';

export const mini = {
  /** Accessible name of the whole mini view. */
  label: `Mini timer di ${APP_NAME}`,
  timeLeft: (clock: string) => `Tempo rimasto: ${clock}`,
  paused: 'In pausa',
  start: 'Avvia',
  pause: 'Metti in pausa',
  resume: 'Riprendi',
  expand: 'Torna alla finestra principale',
  controls: 'Comandi del mini timer',
  errorAction: 'Comando non riuscito',
  errorOpen: 'Non riesco ad aprire la mini finestra. Riprova con un clic sul pulsante.',
  errorClose: 'Non riesco a chiudere la mini finestra.',
  errorUnsupported: 'La mini finestra non è disponibile su questo dispositivo.',
};
