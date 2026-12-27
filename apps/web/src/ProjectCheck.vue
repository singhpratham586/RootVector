<script setup lang="ts">
import { ref, onUnmounted, onDeactivated } from 'vue';
import {
  ArrowUpRight,
  CircleCheck,
  CircleX,
  Clock3,
  CircleHelp,
  FileUp,
  GitBranch,
  Plus,
  X,
} from '@lucide/vue';
import type { CheckResult } from './checkResult';
import { checkLink } from './ciLinks';
import { checkReport } from './testReports';

defineProps<{ write: boolean }>();
const emit = defineEmits<{ create: [draft: Record<string, string>] }>();
const statuses = {
  passed: ['Passed', CircleCheck],
  failed: ['Failed', CircleX],
  pending: ['In progress', Clock3],
  unknown: ['Unknown', CircleHelp],
} as const;
const dialog = ref<HTMLDialogElement>();
const link = ref('');
const result = ref<CheckResult>();
const error = ref('');
const busy = ref(false);
let request: AbortController | undefined;

function reset() {
  request?.abort();
  request = undefined;
  error.value = '';
  result.value = undefined;
  busy.value = false;
}
function close() {
  reset();
  link.value = '';
  dialog.value?.close();
}
onDeactivated(close);
onUnmounted(reset);
defineExpose({ open: () => dialog.value?.showModal() });

async function check(file?: File) {
  reset();
  const active = new AbortController();
  request = active;
  busy.value = true;
  if (file) link.value = '';
  const timeout = window.setTimeout(() => {
    if (request !== active) return;
    reset();
    error.value = 'The check timed out. Try again or import a test report.';
  }, 25000);
  try {
    const outcome = file
      ? await checkReport(file)
      : await checkLink(link.value.trim(), active.signal);
    if (request === active) result.value = outcome;
  } catch (e) {
    if (request === active)
      error.value = e instanceof Error ? e.message : 'Could not check this project.';
  } finally {
    clearTimeout(timeout);
    if (request === active) {
      busy.value = false;
      request = undefined;
    }
  }
}
function selectFile(e: Event) {
  const field = e.target as HTMLInputElement;
  const file = field.files?.[0];
  field.value = '';
  if (file) void check(file);
}
function drop(e: DragEvent) {
  const files = e.dataTransfer?.files;
  if (files?.length === 1) void check(files[0]);
  else {
    reset();
    error.value = 'Choose one XML or JSON report at a time.';
  }
}
function create(item: CheckResult) {
  const draft = {
    title: (item.source + ' failure · ' + item.title).slice(0, 200),
    description: [item.summary, item.detail, item.url, ...item.failures]
      .filter(Boolean)
      .join('\n')
      .slice(0, 10000),
  };
  close();
  emit('create', draft);
}
</script>
<template>
  <dialog ref="dialog" class="checker" aria-labelledby="check-heading" @cancel.prevent="close">
    <h2>
      <GitBranch /><span id="check-heading">Check project</span
      ><button aria-label="Close" class="ml-auto" @click="close">
        <X />
      </button>
    </h2>
    <div class="pad">
      <form @submit.prevent="check()">
        <label for="project-url">Project or CI link</label>
        <div class="entry">
          <input
            id="project-url"
            v-model="link"
            inputmode="url"
            autocomplete="off"
            spellcheck="false"
            placeholder="https://github.com/owner/repo"
            required
            @input="reset"
          />
          <button class="btn primary" :disabled="busy">Check link</button>
        </div>
        <p>
          Use a public GitHub or GitLab.com repository, Actions run or pipeline. A repository link
          checks the latest run on its default branch.
        </p>
      </form>
      <div class="divide">or</div>
      <label class="drop" @dragover.prevent @drop.prevent="drop">
        <FileUp />
        <span>Import test report</span>
        <small>JUnit XML or Jest / Vitest JSON · Up to 5 MiB</small>
        <input aria-label="Test report" type="file" accept=".xml,.json" @change="selectFile" />
      </label>
      <p class="privacy">Reports are read in this tab. RootVector doesn’t run source code.</p>
      <p v-if="busy" role="status">Checking results…</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <section v-if="result" class="outcome" aria-live="polite">
        <div class="line">
          <strong data-testid="check-status" :class="result.status"
            ><component :is="statuses[result.status][1]" />{{ statuses[result.status][0] }}</strong
          >
          <small>{{ result.source }}</small>
        </div>
        <h3>{{ result.title }}</h3>
        <p>{{ result.summary }}</p>
        <p v-if="result.detail">{{ result.detail }}</p>
        <ul v-if="result.failures.length" aria-label="Failures">
          <li v-for="(failure, i) in result.failures" :key="i">{{ failure }}</li>
        </ul>
        <div v-if="result.url || (write && result.status === 'failed')" class="links">
          <a v-if="result.url" :href="result.url" rel="noopener noreferrer" target="_blank"
            >View run <ArrowUpRight
          /></a>
          <button v-if="write && result.status === 'failed'" class="btn" @click="create(result)">
            <Plus />Draft incident
          </button>
        </div>
      </section>
    </div>
  </dialog>
</template>
<style scoped>
.checker {
  width: min(94vw, 540px);
  overflow-wrap: anywhere;
}
.entry,
.line,
.divide,
.links,
.links a,
.line strong {
  display: flex;
  align-items: center;
  gap: 9px;
}
.entry {
  margin: 9px 0;
}
.entry input {
  min-width: 0;
  margin: 0;
  flex: 1;
}
.entry button {
  white-space: nowrap;
  min-height: 40px;
}
p,
small {
  font-size: 13px;
  line-height: 1.5;
}
p:not(.error),
small,
.divide {
  color: var(--muted);
}
.divide {
  font: 11px var(--mono);
  text-transform: uppercase;
  margin: 15px 0;
}
.divide::before,
.divide::after {
  content: '';
  background: var(--line);
  height: 1px;
  flex: 1;
}
.drop {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 5px;
  border: 1px dashed #5c5355;
  border-radius: 10px;
  padding: 16px 10px;
  text-align: center;
  background: #ffffff03;
  font-weight: 500;
}
.drop svg {
  color: var(--coral);
  width: 21px;
  height: 21px;
}
.drop:hover,
.drop:focus-within {
  border-color: var(--coral);
  background: #ff916708;
}
.drop input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.privacy {
  margin-top: 10px;
  font-size: 12px;
}
.outcome {
  border-top: 1px solid var(--line);
  padding-top: 17px;
  margin-top: 20px;
}
.line,
.links {
  justify-content: space-between;
  flex-wrap: wrap;
}
.line strong {
  font-size: 17px;
  gap: 6px;
}
.line small {
  font: 12px var(--mono);
}
.passed {
  color: #69d5b6;
}
.failed {
  color: #ff967d;
}
.pending {
  color: #ffcf91;
}
.unknown {
  color: #bbc7fc;
}
.outcome h3 {
  margin: 12px 0 4px;
  text-transform: none;
  letter-spacing: normal;
  font:
    500 16px/1.4 'Inter Variable',
    sans-serif;
}
ul {
  margin-top: 12px;
  max-height: 180px;
  overflow: auto;
  background: #0b0b0e;
  border-radius: 8px;
}
li {
  padding: 11px 13px;
  color: #ffe1d5;
  font: 12px/1.6 var(--mono);
  white-space: pre-wrap;
}
li + li {
  border-top: 1px solid var(--line);
}
.links {
  margin-top: 15px;
}
.links a {
  font-size: 14px;
  color: var(--coral);
  gap: 4px;
}
.links svg,
.line svg {
  width: 17px;
}
@media (max-width: 420px) {
  .entry {
    display: grid;
  }
  .entry button {
    width: 100%;
  }
}
</style>
