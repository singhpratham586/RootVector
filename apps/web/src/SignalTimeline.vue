<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { AudioLines, Play, Pause, ArrowUpRight } from '@lucide/vue';
import type { Evidence } from './api';

const props = defineProps<{ events: Evidence[]; selected: string; offset: number }>();
const emit = defineEmits<{ inspect: [id: string] }>();
const canvas = ref<HTMLCanvasElement>();
const pinned = ref(-1);
const hover = ref(-1);
const playing = ref(false);
const last = computed(() => props.events.length - 1);
const active = computed(() =>
  hover.value >= 0 && !playing.value ? hover.value : pinned.value >= 0 ? pinned.value : last.value,
);
const event = computed(() => props.events[active.value]);
const utc = (v: string) => new Date(v).toISOString().slice(11, 19);
let clock: ReturnType<typeof setInterval> | undefined;
function pause() {
  if (clock) clearInterval(clock);
  playing.value = false;
}
function play() {
  if (playing.value) return pause();
  hover.value = -1;
  playing.value = true;
  pinned.value = 0;
  clock = setInterval(() => {
    if (pinned.value < last.value) pinned.value++;
    else pause();
  }, 1950);
}
function label(e: Evidence) {
  const m = e.metadata as Record<string, unknown> | null;
  if (typeof m?.value === 'number') return m.value + '%';
  if (m?.code === 'DB_POOL_TIMEOUT') return 'DB timeout';
  if (typeof m?.code === 'string') return m.code.replaceAll('_', ' ');
  if (typeof m?.after === 'number') return String(m.before) + ' → ' + m.after;
  if (m?.jobId) return 'Job ' + m.jobId;
  if (m?.pipelineId) return '#' + m.pipelineId;
  if (typeof m?.sha === 'string') return m.sha.slice(0, 7);
  return e.title;
}
function inspect(i: number) {
  pause();
  pinned.value = i;
  emit('inspect', props.events[i].id);
}
watch(
  () => props.selected,
  (id) => {
    const i = props.events.findIndex((e) => e.id === id);
    if (i !== -1) {
      pause();
      pinned.value = i;
    }
  },
);
watch(
  () => props.events.map((e) => e.id).join(','),
  () => {
    pause();
    pinned.value = hover.value = -1;
    draw();
  },
  { flush: 'post' },
);

// Equal-width event slots keep close timestamps selectable. Each observation
// contributes one pulse. The dotted envelope shows overlap, never a sampled metric.
function draw() {
  const el = canvas.value,
    ctx = el?.getContext('2d');
  if (!el || !ctx) return;
  const width = el.clientWidth,
    height = el.clientHeight;
  const ratio = Math.min(devicePixelRatio, 2);
  el.width = Math.round(width * ratio);
  el.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);
  const step = width / props.events.length;
  const spacing = width < 430 ? 3.85 : 5;
  const peaks = props.events.map((_, i) => step * (i + 0.5));
  const base = height - 5;
  const v = (x: number) =>
    peaks.reduce((sum, p, i) => {
      const distance = (x - p) / step;
      const attack = 0.055 + 0.03 * ((i + 1) % 3);
      return (
        sum +
        (distance < 0
          ? Math.exp(-((distance / attack) ** 2) / 2)
          : Math.exp(-distance / (0.68 + (i % 2) * 0.4)))
      );
    }, 0);
  const max = Math.max(...peaks.map(v));
  for (let col = 0; col < width / spacing; col++) {
    const x = col * spacing + 2;
    const y = base - (v(x) / max) * (base - 5);
    const index = Math.min(last.value, Math.max(0, Math.floor(x / step)));
    const d = Math.abs(x - peaks[index]) / step;
    const accent = Math.exp(-d * 8.5);
    const selected = index === active.value;
    for (let line = 0; line < base / spacing; line++) {
      const py = base - line * spacing;
      if (py < y) break;
      const edge = 1 - (py - y) / (base - y + 1);
      const brightness = Math.min(1, 0.16 + edge * 0.52 + accent * 0.5);
      const hot = selected && d < 0.32;
      const color = hot
        ? '255,111,77'
        : index === 1 && d < 0.19 && peaks.length > 2
          ? '114,150,255'
          : '236,232,229';
      ctx.fillStyle = 'rgba(' + color + ',' + brightness * (hot ? 1 : 0.85) + ')';
      ctx.beginPath();
      ctx.arc(x, py, spacing * (0.147 + brightness * 0.146 + (hot ? 0.051 : 0)), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
let observer: ResizeObserver;
onMounted(() => {
  observer = new ResizeObserver(draw);
  if (canvas.value) observer.observe(canvas.value);
});
watch(active, draw, { flush: 'post' });
onUnmounted(() => {
  observer.disconnect();
  pause();
});
</script>
<template>
  <div class="track-head">
    <h2><AudioLines />Signal timeline</h2>
    <span class="hint">UTC</span>
    <button v-if="events.length > 1" class="replay" :aria-pressed="playing" @click="play">
      <Pause v-if="playing" /><Play v-else />{{ playing ? 'Pause' : 'Replay' }}
    </button>
  </div>
  <div v-if="event" class="plot-scroll">
    <div class="plot" :style="{ minWidth: events.length * 72 + 'px' }" @pointerleave="hover = -1">
      <canvas ref="canvas" aria-hidden="true" />
      <button
        v-for="(e, i) in events"
        :key="e.id"
        class="node"
        :class="{ lit: active === i }"
        :aria-label="e.title + ' · ' + utc(e.observedAt)"
        @pointerenter="hover = i"
        @focus="hover = i"
        @blur="hover = -1"
        @click="inspect(i)"
      >
        <span class="marker"
          >{{ e.type }}<strong>{{ label(e) }}</strong></span
        >
        <span class="stem"></span>
        <time>{{ utc(e.observedAt) }}</time>
      </button>
    </div>
  </div>
  <button v-if="event" class="reading" @click="inspect(active)">
    <span class="number">E{{ offset + active + 1 }}</span
    ><span
      ><strong>{{ event.title }}</strong> <span>{{ event.content }}</span></span
    ><ArrowUpRight />
  </button>
</template>
<style scoped>
.track-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 22px 25px 8px;
}
.track-head h2 {
  padding: 0;
  margin-right: auto;
}
.replay {
  display: flex;
  gap: 7px;
  align-items: center;
  justify-content: center;
  border: 1px solid #353439;
  border-radius: 8px;
  color: #ddd9d8;
  font-size: 12px;
  min-width: 86px;
  height: 32px;
}
.replay svg {
  width: 13px;
  fill: currentColor;
}
.replay:hover,
.replay[aria-pressed='true'] {
  border-color: var(--coral);
  color: var(--coral);
}
.plot-scroll {
  overflow-x: auto;
  margin: 12px 20px 0;
  scrollbar-width: thin;
}
.plot {
  isolation: isolate;
  position: relative;
  display: flex;
  height: clamp(205px, 16vw, 270px);
  padding-top: 3px;
}
.plot:before {
  content: '';
  position: absolute;
  z-index: -2;
  inset: 49px 0 31px;
  border-bottom: 1px solid #46454a;
  background: repeating-linear-gradient(
    to top,
    transparent 0 calc(33.333% - 1px),
    #ffffff0b calc(33.333% - 1px) 33.333%
  );
}
canvas {
  width: 100%;
  height: calc(100% - 80px);
  position: absolute;
  bottom: 31px;
  z-index: -1;
  left: 0;
  mask-image: linear-gradient(90deg, #000, #000 95%, transparent);
}
.node {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-direction: column;
  color: #98959c;
  font: 11px var(--mono);
  padding-bottom: 3px;
}
.node:focus-visible {
  outline-offset: -2px;
}
.marker {
  color: #a6a2a5;
  font-size: 10px;
  letter-spacing: 1.1px;
  width: 100%;
  line-height: 1.6;
}
.marker strong {
  display: block;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 500;
  font-size: 13px;
  letter-spacing: 0;
  color: #f4eee9;
}
.stem {
  position: absolute;
  top: 43px;
  bottom: 31px;
  border-left: 1px dashed #fffffe35;
}
.stem:after {
  content: '';
  position: absolute;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #efeae8;
  bottom: -4px;
  left: -4.5px;
  box-shadow: 0 0 0 3px var(--surface);
}
.node:nth-of-type(2) .stem:after {
  background: #7a9efa;
}
.lit .stem {
  border-color: var(--coral);
  border-left-style: solid;
}
.node.lit .stem:after {
  background: var(--coral);
  box-shadow:
    0 0 0 4px #ff714235,
    0 0 12px #ff774880;
}
.lit time,
.lit .marker,
.lit .marker strong {
  color: var(--coral);
}
.reading {
  width: 100%;
  text-align: left;
  display: flex;
  align-items: flex-start;
  gap: 13px;
  padding: 22px 25px;
  font-size: 13px;
  color: var(--muted);
  line-height: 1.55;
}
.reading strong {
  display: block;
  color: #f8f6f2;
  font-weight: 550;
}
.reading svg {
  color: #aaa;
  margin: 3px 0 0 auto;
}
.reading:hover strong,
.reading:hover svg {
  color: var(--coral);
}
@media (max-width: 620px) {
  .track-head {
    padding: 18px 15px 5px;
    gap: 9px;
  }
  .track-head .hint {
    display: none;
  }
  .plot-scroll {
    margin: 16px 10px 0;
  }
  .marker {
    font-size: 8.5px;
    letter-spacing: 0.1px;
  }
  .marker strong,
  .node time {
    font-size: 10px;
  }
  .reading {
    padding: 18px 14px;
    gap: 9px;
  }
  .replay {
    min-width: 72px;
  }
}
</style>
