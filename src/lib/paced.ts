// Drawing in turn. A page that draws twenty-odd small characters in one go keeps a slow phone busy
// for a third of a second, and it cannot answer a tap meanwhile. Pictures that are only decoration
// (thumbnails) ask for a turn instead: a couple are drawn per frame, in the order they asked.
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

/** How many pictures are drawn in one frame. */
export const PACED_PER_FRAME = 2;

const queue: Array<() => void> = [];
let scheduled = false;

function pump(): void {
  scheduled = false;
  for (let i = 0; i < PACED_PER_FRAME && queue.length > 0; i += 1) queue.shift()?.();
  schedule();
}

function schedule(): void {
  if (scheduled || queue.length === 0) return;
  scheduled = true;
  requestAnimationFrame(pump);
}

/**
 * False until it is this component's turn to draw, then true for good. `first` skips the queue
 * (the picture the user is looking for, e.g. the selected one). Where frames do not exist the
 * answer is true at once.
 */
export function usePaced(first = false): Readonly<Ref<boolean>> {
  const ready = ref(first || typeof requestAnimationFrame !== 'function');
  let turn: (() => void) | null = null;
  onMounted(() => {
    if (ready.value) return;
    turn = () => {
      turn = null;
      ready.value = true;
    };
    queue.push(turn);
    schedule();
  });
  onBeforeUnmount(() => {
    if (turn === null) return;
    const at = queue.indexOf(turn);
    if (at >= 0) queue.splice(at, 1);
  });
  return ready;
}
