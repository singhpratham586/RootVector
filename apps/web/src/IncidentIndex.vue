<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  ArrowUpRight,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronDown,
  LayoutGrid,
  Rows3,
  Plus,
  GitBranch,
  RefreshCw,
  Search,
  Server,
  Clock3,
  X,
} from '@lucide/vue';
import type { Incident } from './api';
import IncidentArtwork from './IncidentArtwork.vue';
import ProjectCheck from './ProjectCheck.vue';

const props = defineProps<{
  items: Incident[];
  label: (id: string) => string;
  guest: boolean;
  write: boolean;
}>();
const emit = defineEmits<{
  open: [id: string];
  create: [draft?: Record<string, string>];
  reload: [];
}>();
const checker = ref<InstanceType<typeof ProjectCheck>>();
const query = ref(''),
  status = ref(''),
  severity = ref(''),
  oldest = ref(false),
  rows = ref(false);
const fmt = (s: string) =>
  s
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());
const states = ['DETECTED', 'INVESTIGATING', 'AWAITING_REVIEW', 'RESOLVED', 'CLOSED'];
const counts = computed(() => {
  const map = new Map<string, number>();
  for (const item of props.items) map.set(item.status, (map.get(item.status) || 0) + 1);
  return states
    .filter((s) => map.has(s) || s === status.value)
    .map((s) => ({ name: s, count: map.get(s) || 0 }));
});
const projects = computed(() => new Set(props.items.map((i) => i.projectId)).size);
const active = computed(
  () => props.items.filter((i) => !['RESOLVED', 'CLOSED'].includes(i.status)).length,
);
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase();
  return props.items
    .filter(
      (i) =>
        (!status.value || status.value === i.status) &&
        (!severity.value || severity.value === i.severity) &&
        [i.title, props.label(i.projectId), i.id, i.severity, fmt(i.status)]
          .join(' ')
          .toLowerCase()
          .includes(term),
    )
    .sort(
      (a, b) => (Date.parse(b.detectedAt) - Date.parse(a.detectedAt)) * (oldest.value ? -1 : 1),
    );
});
const day = new Intl.DateTimeFormat('en-GB', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
function reset() {
  query.value = status.value = severity.value = '';
}
// Decorative halftone contours for the cards. Measurements live in the evidence view.
const contours = [
  'M0 98 Q32 87 52 84 T102 65 C140 74 154 26 178 39 S220 76 246 58 S278 42 300 46 C337 46 342 3 365 11 S399 55 440 38 V110H0Z',
  'M0 87 C36 80 52 23 95 18 S166 74 204 68 S261 21 310 36 S366 80 440 29 V110H0Z',
  'M0 85 C50 90 74 45 131 54 S190 65 229 44 S268 8 306 15 S355 70 382 55 L440 25 V110H0Z',
];
function motif(i: Incident) {
  return i.status === 'INVESTIGATING' ? 0 : i.status === 'AWAITING_REVIEW' ? 1 : 2;
}
</script>
<template>
  <section class="index-page">
    <div class="hero index-hero">
      <IncidentArtwork />
      <div class="summary">
        <div class="overline">
          <span class="cross"></span> {{ guest ? 'Demo workspace' : 'Workspace overview' }}
        </div>
        <h1>Incidents</h1>
        <div class="totals">
          <strong>{{ active }}</strong> open <span>across</span> <strong>{{ projects }}</strong>
          {{ projects === 1 ? 'project' : 'projects' }}
        </div>
        <div class="create">
          <button class="btn" :class="{ primary: !write }" @click="checker?.open()">
            <GitBranch />Check project
          </button>
          <button v-if="write" class="btn primary" @click="emit('create')">
            <Plus />New incident
          </button>
        </div>
      </div>
    </div>
    <ProjectCheck ref="checker" :write="write" @create="emit('create', $event)" />
    <div class="switches" aria-label="Filter by status" role="group">
      <button :aria-pressed="!status" @click="status = ''">
        All incidents <span>{{ items.length }}</span>
      </button>
      <button
        v-for="s in counts"
        :key="s.name"
        :aria-pressed="status === s.name"
        @click="status = status === s.name ? '' : s.name"
      >
        <i :class="s.name"></i>{{ fmt(s.name) }} <span>{{ s.count }}</span>
      </button>
    </div>
    <div class="tools">
      <label class="searchbox"
        ><Search /><input
          v-model="query"
          aria-label="Search incidents"
          placeholder="Search incidents"
          type="search"
      /></label>
      <label class="control"
        ><select aria-label="Filter by severity" v-model="severity">
          <option value="">All severities</option>
          <option v-for="level in 4" :key="level">SEV{{ level }}</option></select
        ><ChevronDown
      /></label>
      <button
        class="control order"
        :aria-label="oldest ? 'Sort newest first' : 'Sort oldest first'"
        @click="oldest = !oldest"
      >
        <ArrowUpNarrowWide v-if="oldest" /><ArrowDownWideNarrow v-else /><span
          >{{ oldest ? 'Oldest' : 'Newest' }} first</span
        >
      </button>
      <button v-if="!guest" class="control" aria-label="Refresh incidents" @click="emit('reload')">
        <RefreshCw />
      </button>
      <div class="layouts">
        <button aria-label="Grid view" :aria-pressed="!rows" @click="rows = false">
          <LayoutGrid /></button
        ><button aria-label="List view" :aria-pressed="rows" @click="rows = true"><Rows3 /></button>
      </div>
    </div>
    <div class="collection" :class="{ rows }">
      <button
        v-for="item in filtered"
        :key="item.id"
        class="case"
        :class="'motif-' + motif(item)"
        @click="emit('open', item.id)"
      >
        <span class="case-head"
          ><b :class="item.severity">{{ item.severity }}</b
          ><code>{{ guest ? item.id : item.id.slice(0, 8) }}</code></span
        >
        <span class="case-name">{{ item.title }}</span>
        <span class="project"><Server />{{ label(item.projectId) }}</span>
        <svg class="terrain" viewBox="0 0 440 110" preserveAspectRatio="none" aria-hidden="true">
          <path :d="contours[motif(item)]" />
        </svg>
        <span class="case-state"><i :class="item.status"></i>{{ fmt(item.status) }}</span>
        <time :datetime="item.detectedAt" :title="day.format(new Date(item.detectedAt))"
          ><Clock3 />{{ guest ? '' : day.format(new Date(item.detectedAt)) + ' · '
          }}{{ item.detectedAt.slice(11, 16) }} UTC</time
        >
        <span class="go"><ArrowUpRight /></span>
      </button>
    </div>
    <div v-if="!filtered.length" class="nothing" role="status">
      <p>
        {{
          items.length ? 'No incidents match these filters.' : 'No incidents in this workspace yet.'
        }}
      </p>
      <button v-if="items.length" class="btn" @click="reset"><X />Clear filters</button>
    </div>
  </section>
</template>
<style scoped>
.index-hero {
  min-height: clamp(250px, 21vw, 340px);
  padding: 30px 0;
}
.index-hero :deep(.artwork) {
  width: 60%;
  right: -3%;
  top: 46%;
  mask-image:
    linear-gradient(90deg, transparent, #000 23%, #000 91%, transparent),
    linear-gradient(transparent, #000 16%, #000 72%, transparent);
}
.overline,
.totals,
.switches,
.switches button,
.tools,
.control,
.searchbox,
.layouts,
.case-head,
.case-state,
.project,
time,
.go {
  display: flex;
  align-items: center;
}
.overline {
  color: #d7c5bf;
  font: 11px var(--mono);
  text-transform: uppercase;
  letter-spacing: 1.6px;
  gap: 11px;
}
h1 {
  margin: 17px 0 16px;
  font-size: clamp(58px, 6.4vw, 100px);
}
.totals {
  gap: 6px;
  color: #bbb5be;
  font-size: 16px;
}
.totals strong {
  font-weight: 560;
  color: #f9ece5;
}
.create {
  margin-top: 17px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.switches {
  gap: 30px;
  border-bottom: 1px solid var(--line);
  overflow: auto;
  scrollbar-width: thin;
  position: relative;
}
.switches button {
  gap: 8px;
  color: #b1aab3;
  font-size: 13px;
  white-space: nowrap;
  line-height: 40px;
  padding-bottom: 4px;
  border-bottom: 2px solid transparent;
  font-weight: 500;
}
.switches button[aria-pressed='true'] {
  border-color: var(--coral);
  color: var(--ink);
}
.switches span {
  font: 11px var(--mono);
  background: #222125;
  color: #b9b4bc;
  padding: 2px 6px;
  border-radius: 5px;
}
.switches [aria-pressed='true'] span {
  color: #ff996f;
  background: #ff86581c;
}
.tools {
  gap: 10px;
  margin: 24px 0 20px;
}
.control,
.searchbox,
.layouts {
  border: 1px solid #323035;
  background: #131216;
  border-radius: 9px;
  font-size: 13px;
  color: #dbd7da;
  min-height: 41px;
  gap: 10px;
}
.searchbox {
  flex: 1;
  min-width: 0;
  max-width: 415px;
  margin-right: auto;
  color: #a5a0a9;
  padding: 0 14px;
}
.searchbox:focus-within {
  border-color: var(--coral);
}
.searchbox input {
  outline: 0;
  flex: 1;
  color: #fff;
  min-width: 0;
  width: 100%;
}
input::placeholder {
  color: #99959e;
}
.control {
  position: relative;
  padding: 0 14px;
}
label.control {
  padding: 0;
}
.control select {
  height: 39px;
  appearance: none;
  padding: 0 36px 0 14px;
  color: inherit;
}
.control select + svg {
  position: absolute;
  right: 11px;
  pointer-events: none;
  width: 14px;
}
.layouts {
  padding: 3px;
  gap: 2px;
}
.layouts button {
  padding: 8px;
  border-radius: 6px;
  color: #938f99;
}
.layouts [aria-pressed='true'] {
  background: #312a2a;
  color: var(--coral);
}
.collection {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 19px;
}
.case {
  --tone: #ff8c67;
  display: grid;
  position: relative;
  grid-template-columns: 1fr auto;
  grid-template-rows: auto auto auto 1fr auto;
  isolation: isolate;
  text-align: left;
  overflow: hidden;
  border-radius: 16px;
  border: 1px solid #333136;
  background:
    radial-gradient(
      ellipse 86% 62% at 75% 82%,
      color-mix(in srgb, var(--tone) 9%, transparent),
      transparent
    ),
    #131215;
  transition:
    transform 0.22s,
    border-color 0.22s;
}
.motif-1 {
  --tone: #b498ff;
}
.motif-2 {
  --tone: #7aaaff;
}
.case:not(:disabled):hover,
.case:focus-visible {
  transform: translateY(-3px);
  border-color: color-mix(in srgb, var(--tone) 63%, #252429);
  color: var(--ink);
}
.case-head,
.case-name,
.project,
.terrain {
  grid-column: 1/-1;
}
.case-head {
  padding: 24px 24px 20px;
  gap: 12px;
  color: #aca6b0;
  font-size: 12px;
}
.case-name {
  font-weight: 530;
  font-size: clamp(19px, 1.65vw, 25px);
  letter-spacing: -0.035em;
  line-height: 1.26;
  padding: 0 24px;
  max-width: 18em;
  color: #fff9f7;
  text-wrap: balance;
}
.project {
  align-self: start;
  font: 12px var(--mono);
  color: #aaa5ae;
  gap: 7px;
  margin: 12px 24px 0;
  min-width: 0;
}
.project svg,
time svg {
  width: 14px;
}
.terrain {
  width: 100%;
  height: clamp(78px, 7vw, 122px);
  align-self: end;
  fill: var(--tone);
  mask-image:
    radial-gradient(circle, #000 1.15px, transparent 1.55px),
    linear-gradient(#000 0%, #0005 60%, transparent);
  mask-size:
    5px 5px,
    100% 100%;
  mask-composite: intersect;
  opacity: 0.86;
  transition:
    transform 0.5s,
    opacity 0.4s;
  transform-origin: bottom;
}
.case:hover .terrain {
  transform: scaleY(1.12);
  opacity: 1;
}
.go {
  position: absolute;
  top: 18px;
  right: 21px;
  justify-content: center;
  color: #d6cfd6;
  width: 32px;
  height: 32px;
  border: 1px solid #333237;
  border-radius: 50%;
  transition:
    color 0.2s,
    background 0.2s;
}
.case:hover .go {
  background: var(--tone);
  color: #121214;
}
.case-state,
time {
  gap: 8px;
  background: #121115;
  border-top: 1px solid var(--line);
  padding: 17px 22px;
  white-space: nowrap;
  font-size: 12px;
  color: #d1cad2;
}
.case-state {
  padding-right: 0;
}
time {
  color: #a9a2ac;
  font-size: 11px;
  padding-left: 6px;
  justify-content: flex-end;
}
.nothing {
  text-align: center;
  padding: 55px 14px;
  border: 1px dashed var(--line);
  border-radius: 16px;
}
.nothing button {
  margin-top: 16px;
}
.rows {
  grid-template-columns: 1fr;
  gap: 9px;
}
.rows .case {
  display: flex;
  align-items: center;
  padding: 20px 23px;
  gap: 22px;
  border-radius: 10px;
}
.rows .case > * {
  padding: 0;
  margin: 0;
  background: transparent;
  border: 0;
}
.rows .case-name {
  flex: 1;
  font-size: 16px;
  max-width: none;
}
.rows .case-head {
  min-width: 136px;
}
.rows .case-state,
.rows .project {
  min-width: 128px;
  max-width: 17%;
  align-self: center;
}
.rows time {
  min-width: 100px;
}
.rows .terrain {
  display: none;
}
.rows .go {
  position: static;
  flex: none;
  color: var(--tone);
}
@media (max-width: 1200px) {
  .case-state,
  time {
    padding-inline: 15px 0;
  }
  time {
    padding-inline: 5px 15px;
    white-space: normal;
    text-align: right;
  }
  .rows .case {
    gap: 12px;
  }
  .rows time {
    max-width: 116px;
  }
}
@media (max-width: 980px) {
  .collection:not(.rows) {
    gap: 12px;
  }
  .case-name,
  .case-head {
    padding-inline: 15px;
  }
  .go {
    right: 13px;
  }
  .project {
    margin-inline: 15px;
  }
  .rows .case-head {
    min-width: 0;
  }
  .rows .project {
    display: none;
  }
  time svg {
    display: none;
  }
  .case-state,
  time {
    font-size: 11px;
  }
  .switches {
    gap: 18px;
  }
}
@media (max-width: 840px) {
  .case-state,
  time {
    padding: 12px 9px;
    white-space: normal;
  }
  .project {
    font-size: 11px;
  }
  .case-name {
    font-size: 18px;
  }
  .rows .case {
    padding: 16px;
  }
  .rows .case-head {
    flex-wrap: wrap;
  }
  .rows .go {
    width: 20px;
  }
}
@media (max-width: 760px) {
  .index-hero {
    min-height: 0;
    padding: clamp(146px, 43vw, 265px) 0 22px;
  }
  .index-hero :deep(.artwork) {
    top: 0;
    right: -9%;
    width: 115%;
  }
  .index-hero .summary {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .index-hero h1 {
    margin: 0;
    font-size: clamp(37px, 8vw, 48px);
  }
  .totals {
    font-size: 12px;
    gap: 4px;
  }
  .overline {
    width: 100%;
    font-size: 10px;
  }
  .create {
    margin: 0;
    width: 100%;
  }
  .switches {
    gap: 0 16px;
    flex-wrap: wrap;
  }
  .switches button {
    font-size: 12px;
    gap: 6px;
    line-height: 32px;
    padding-bottom: 0;
  }
  .tools {
    flex-wrap: wrap;
    margin: 17px 0;
    gap: 8px;
  }
  .searchbox {
    min-width: 100%;
    margin: 0;
  }
  .layouts {
    margin-left: auto;
  }
  .tools > * {
    font-size: 12px;
    min-height: 36px;
  }
  .control select {
    height: 35px;
  }
  .layouts button {
    padding: 6px;
  }
  .collection:not(.rows) {
    grid-template-columns: 1fr;
  }
  .case,
  .rows .case {
    display: grid;
    grid-template-columns: 1fr auto;
    grid-template-rows: auto auto auto auto;
    position: relative;
    padding: 17px;
    gap: 0 8px;
  }
  .case-head,
  .rows .case-head {
    grid-row: 1;
    grid-column: 1;
    padding: 0;
    gap: 9px;
    font-size: 11px;
  }
  .case-state,
  .rows .case-state {
    grid-row: 1;
    grid-column: 2;
    min-width: 0;
    max-width: none;
    justify-self: end;
    white-space: nowrap;
  }
  .case-name,
  .rows .case-name {
    grid-row: 2;
    grid-column: 1/-1;
    max-width: 93%;
    padding: 13px 0 12px;
    font-size: 19px;
  }
  .case-state,
  time {
    padding: 0;
    border: 0;
    background: transparent;
  }
  .project,
  .rows .project {
    grid-column: 1;
    display: flex;
    max-width: none;
    min-width: 0;
    margin: 0;
    grid-row: 3;
  }
  time,
  .rows time {
    grid-row: 3;
    grid-column: 2;
    min-width: 0;
  }
  .terrain {
    position: absolute;
    inset: auto -3% 0 auto;
    z-index: -1;
    width: 65%;
    height: 75px;
    opacity: 0.28;
  }
  .go,
  .rows .go {
    display: none;
  }
  .rows .case-name {
    font-size: 15px;
    padding: 7px 0;
  }
  .rows .case {
    padding: 12px 14px;
  }
  .case:hover .terrain {
    opacity: 0.4;
  }
}
@media (max-width: 450px) {
  .order span {
    display: none;
  }
  .tools .control {
    padding-inline: 10px;
  }
  .tools label.control {
    padding: 0;
  }
  .totals {
    font-size: 11px;
  }
  .case {
    padding: 14px;
  }
  .case-name {
    font-size: 18px;
  }
}
</style>
