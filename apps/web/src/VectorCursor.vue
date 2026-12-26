<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';

const reticle = ref<HTMLElement>();
const finePointer =
  '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)';
const native = 'input, textarea, select, [contenteditable], :disabled, [aria-disabled="true"]';
const action = 'a[href], button, summary, [role="button"], [role="tab"]';
let dispose: () => void;

onMounted(() => {
  const mark = reticle.value!;
  const desktop = window.matchMedia(finePointer);
  let listeners: AbortController | undefined;

  function hide() {
    mark.hidden = true;
    mark.classList.remove('pressed');
  }

  function track(event: PointerEvent) {
    const target = event.target;
    if (event.pointerType !== 'mouse' || !(target instanceof Element) || target.closest(native)) {
      hide();
      return;
    }
    // The native pointer stays pixel-accurate. Only the tiny brackets ease into place.
    mark.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
    mark.classList.toggle('engaged', !!target.closest(action));
    mark.classList.toggle('pressed', !!(event.buttons & 1));
    mark.hidden = false;
  }

  function stop() {
    listeners?.abort();
    document.body.classList.remove('vector-pointer');
    hide();
  }

  function sync() {
    stop();
    if (!desktop.matches) return;
    listeners = new AbortController();
    const { signal } = listeners;
    document.body.classList.add('vector-pointer');
    window.addEventListener('pointermove', track, { signal, passive: true });
    window.addEventListener('pointerdown', track, { signal });
    window.addEventListener('pointerup', track, { signal });
    window.addEventListener('blur', hide, { signal });
    window.addEventListener('keydown', hide, { signal });
    document.documentElement.addEventListener('pointerleave', hide, { signal });
  }

  desktop.addEventListener('change', sync);
  sync();
  dispose = () => {
    desktop.removeEventListener('change', sync);
    stop();
  };
});
onUnmounted(() => dispose?.());
</script>

<template>
  <Teleport to="body">
    <div ref="reticle" class="vector-reticle" hidden aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor">
        <path d="M3 9V3h6m14 0h6v6m0 14v6h-6M9 29H3v-6" />
      </svg>
    </div>
  </Teleport>
</template>

<style>
.vector-pointer {
  --vector-nib: url('./vector.svg?no-inline') 2 2;
  cursor: var(--vector-nib), auto;
}
.vector-pointer :is(a[href], button:enabled, summary, [role='button'], [role='tab']) {
  cursor: var(--vector-nib), pointer;
}
.vector-pointer :is(input, textarea, select, [contenteditable]) {
  cursor: auto;
}
.vector-reticle {
  position: fixed;
  inset: 0 auto auto 0;
  pointer-events: none;
  z-index: 10000;
  transition: transform 90ms ease-out;
}
.vector-reticle svg {
  display: block;
  width: 32px;
  height: 32px;
  margin: -16px;
  color: #ff8064;
  stroke-width: 1.3;
  opacity: 0.52;
  transition:
    transform 180ms ease-out,
    opacity 130ms ease-out;
}
.vector-reticle.engaged svg {
  transform: rotate(45deg) scale(0.8);
  opacity: 1;
}
.vector-reticle.pressed svg {
  transform: rotate(90deg) scale(0.5);
  transition-duration: 75ms;
}
</style>
