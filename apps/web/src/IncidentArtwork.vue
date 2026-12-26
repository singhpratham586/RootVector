<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import contact from './contact.webp';
const layer = ref<HTMLDivElement>();
let cleanup: () => void;
onMounted(() => {
  const el = layer.value!;
  const motion = matchMedia('(prefers-reduced-motion: no-preference) and (pointer: fine)');
  let id = 0;
  const field = el.querySelector('canvas')!;
  const ctx = field.getContext('2d');
  if (!ctx) return;
  const motes = Array.from({ length: 84 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    weight: i % 8 === 0 ? 1.8 : 0.95,
    speed: 0.13 + Math.random() * 0.15,
  }));
  let pointer: { x: number; y: number } | undefined;
  let until = 0;
  function resize() {
    field.width = Math.round(el.clientWidth * devicePixelRatio);
    field.height = Math.round(el.clientHeight * devicePixelRatio);
    ctx!.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  }
  function draw(t: number) {
    id = 0;
    const w = el.clientWidth,
      h = el.clientHeight;
    ctx!.clearRect(0, 0, w, h);
    if (!motion.matches) return;
    const fade = pointer ? 1 : Math.max(0, Math.min(1, (until - t) / 600));
    if (!fade) return;
    for (const p of motes) {
      let x = p.x * w + 8 * Math.cos(t / 1300 + p.y * 40);
      let y = ((((p.y + 1 - (t * p.speed) / 12000) % 1) + 1) % 1) * h;
      const dx = x - (pointer?.x ?? w * 0.49),
        dy = y - (pointer?.y ?? h * 0.45);
      const pull = Math.max(0, 1 - Math.hypot(dx, dy) / 195);
      x -= dx * pull * 0.54;
      y -= dy * pull * 0.54;
      ctx!.fillStyle =
        'rgba(255,186,138,' + fade * (0.4 + 0.35 * Math.sin(t / 420 + p.x * 40) + 0.2 * pull) + ')';
      ctx!.fillRect(x, y, p.weight, p.weight);
    }
    id = requestAnimationFrame(draw);
  }
  function move(e: PointerEvent) {
    if (!motion.matches) return;
    const bounds = el.getBoundingClientRect();
    pointer = { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
    el.style.setProperty('--x', pointer.x + 'px');
    el.style.setProperty('--y', pointer.y + 'px');
    if (!id) id = requestAnimationFrame(draw);
  }
  function leave() {
    pointer = undefined;
    until = performance.now() + 600;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(el);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerleave', leave);
  cleanup = () => {
    cancelAnimationFrame(id);
    observer.disconnect();
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerleave', leave);
  };
});
onUnmounted(() => cleanup?.());
</script>
<template>
  <div ref="layer" class="artwork" aria-hidden="true">
    <img :src="contact" fetchpriority="high" alt="" draggable="false" /><canvas></canvas>
  </div>
</template>
<style scoped>
.artwork {
  position: absolute;
  top: 48%;
  transform: translateY(-50%);
  right: -5%;
  width: 69%;
  aspect-ratio: 1856/848;
  isolation: isolate;
  mix-blend-mode: screen;
  mask-image:
    linear-gradient(90deg, transparent, #000 22%, #000 95%, transparent),
    linear-gradient(transparent, #000 10%, #000 82%, transparent);
  mask-composite: intersect;
}
.artwork img,
.artwork canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.artwork:before {
  content: '';
  position: absolute;
  left: 49.3%;
  top: 45.3%;
  width: 28%;
  transform: translate(-50%, -50%);
  aspect-ratio: 1;
  background: radial-gradient(circle, #ffe6b4 0%, #ff9a4f80 5%, #fa5e3952 19%, transparent 65%);
  mix-blend-mode: screen;
  z-index: 1;
  animation: flare 4s ease-in-out infinite;
}
.artwork:after {
  content: '';
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity 0.5s;
  background: radial-gradient(
    145px circle at var(--x) var(--y),
    #ffe4cc36,
    #fe734318 45%,
    transparent
  );
  mix-blend-mode: screen;
}
@keyframes flare {
  0%,
  100% {
    opacity: 0.18;
    scale: 0.9;
  }
  50% {
    opacity: 0.84;
    scale: 1.03;
  }
}
@media (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .artwork:hover:after {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .artwork:before {
    animation: none;
    opacity: 0.3;
  }
}
@media (max-width: 760px) {
  .artwork {
    top: 0;
    right: -10%;
    width: 117%;
    transform: none;
  }
}
</style>
