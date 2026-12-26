<script setup lang="ts">
import { ref, computed, watch, onUnmounted, nextTick } from 'vue';
import {
  Boxes,
  Radio,
  ChevronRight,
  ChevronDown,
  Search,
  ListFilter,
  KeyRound,
  ArrowDownToLine,
  SquareActivity,
  GitBranch,
  ScrollText,
  Activity,
  CircleCheck,
  Clock3,
  History,
  Plus,
  X,
  Fingerprint,
  ScanSearch,
  Server,
  PanelLeft,
  LogOut,
  BookOpen,
  ArrowRight,
  GitCommitHorizontal,
  SlidersHorizontal,
  Workflow,
  FileText,
  ShieldCheck,
  LockKeyhole,
  TriangleAlert,
  ExternalLink,
} from '@lucide/vue';
import { demo } from './demo';
import {
  client,
  type Session,
  type Incident,
  type Bundle,
  type Evidence,
  type Recommendation,
} from './api';
const samples = ref<Bundle[]>(demo);
const current = ref<Bundle>();
const session = ref<Session>({ role: 'guest', investigations: false });
const guest = computed(() => session.value.role === 'guest');
const write = computed(() => ['local', 'operator'].includes(session.value.role));
const list = ref<Incident[]>(demo.map((s) => s.incident));
const projects = ref<{ id: string; name: string }[]>([]);
const search = ref(''),
  filter = ref(''),
  menu = ref(false),
  tab = ref('Overview'),
  connected = ref(false);
const error = ref(''),
  busy = ref(false),
  chosen = ref(''),
  opened = ref(''),
  modal = ref<HTMLDialogElement>(),
  form = ref('');
const fields = ref<Record<string, string>>({});
const cited = ref<string[]>([]);
const tabs = ['Overview', 'Reviews', 'History'];
let api = client(),
  controller: AbortController | undefined,
  ticket = 0;
const inc = computed(() => current.value?.incident);
const run = computed(() => current.value?.runs[0]);
const analysis = computed(() =>
  current.value?.investigations.find((a) => a.correlationRunId === run.value?.id),
);
const result = computed(() => analysis.value?.result);
const signals = computed(() => current.value?.evidence || []);
const graph = computed(() => signals.value.slice(-6));
const statuses: Record<string, string[]> = {
  DETECTED: ['INVESTIGATING'],
  INVESTIGATING: ['AWAITING_REVIEW'],
  AWAITING_REVIEW: ['INVESTIGATING', 'RESOLVED'],
  RESOLVED: ['CLOSED'],
};
const types: Record<string, typeof Activity> = {
  METRIC: Activity,
  LOG: ScrollText,
  CONFIGURATION: SlidersHorizontal,
  DEPLOYMENT: GitBranch,
  COMMIT: GitCommitHorizontal,
  PIPELINE: Workflow,
  OTHER: FileText,
};
const fmt = (s: string) =>
  s
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());
const code = (id: string) => (id.startsWith('INC-') ? id : id.slice(0, 8));
const time = (v: string) => new Date(v).toISOString().slice(11, 19);
const label = (id: string) =>
  guest.value ? id : projects.value.find((p) => p.id === id)?.name || code(id);
const filtered = computed(() =>
  list.value.filter(
    (i) =>
      (!filter.value || i.status === filter.value) &&
      [i.title, label(i.projectId), i.id, i.severity]
        .join(' ')
        .toLowerCase()
        .includes(search.value.toLowerCase()),
  ),
);
function problem(e: unknown) {
  error.value = e instanceof Error ? e.message : 'Request failed';
}
async function refresh() {
  const id = chosen.value,
    n = ++ticket;
  try {
    if (guest.value) {
      current.value = samples.value.find((b) => b.incident.id === id);
      return;
    }
    const [data, all] = await Promise.all([id ? api.bundle(id) : undefined, api.incidents()]);
    if (n === ticket) {
      current.value = data;
      list.value = all;
    }
  } catch (e) {
    if (n === ticket) problem(e);
  }
}
async function choose(id: string) {
  controller?.abort();
  connected.value = false;
  menu.value = false;
  error.value = '';
  tab.value = 'Overview';
  opened.value = '';
  chosen.value = id;
  current.value = undefined;
  await refresh();
  if (!guest.value && id && chosen.value === id) {
    controller = new AbortController();
    void api.stream(id, controller.signal, refresh, (v) => (connected.value = v));
  }
}
onUnmounted(() => controller?.abort());
watch(tab, () => {
  opened.value = '';
});
void choose(list.value[0].id);
async function focusEvidence(id: string) {
  tab.value = 'Overview';
  await nextTick();
  opened.value = id;
  await nextTick();
  document.getElementById('e-' + id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
const refNo = (id: string) => {
  const i = signals.value.findIndex((e) => e.id === id);
  return i < 0 ? code(id) : 'E' + (i + 1);
};
function value(item: Evidence) {
  const m = item.metadata as {
    value?: number;
    sha?: string;
    code?: string;
    jobId?: string;
    pipelineId?: string;
    before?: number;
    after?: number;
  } | null;
  if (m?.value !== undefined) return m.value + '%';
  if (m?.after !== undefined) return m.before + ' → ' + m.after;
  return (
    m?.code ||
    (m?.jobId ? 'Job ' + m.jobId : m?.pipelineId ? '#' + m.pipelineId : m?.sha?.slice(0, 7)) ||
    fmt(item.type)
  );
}
function show(name: string, defaults: Record<string, string> = {}) {
  error.value = '';
  form.value = name;
  fields.value = { severity: 'SEV2', type: 'LOG', ...defaults };
  cited.value = [];
  modal.value?.showModal();
}
function dismiss() {
  modal.value?.close();
  fields.value = {};
  form.value = '';
  error.value = '';
}
function signOut() {
  api = client();
  session.value = { role: 'guest', investigations: false };
  projects.value = [];
  list.value = samples.value.map((s) => s.incident);
  search.value = filter.value = '';
  void choose(list.value[0].id);
}
async function action(path: string, body: unknown = {}, method = 'POST') {
  busy.value = true;
  error.value = '';
  try {
    await api.send('incidents/' + chosen.value + '/' + path, body, method);
    await refresh();
  } catch (e) {
    problem(e);
  } finally {
    busy.value = false;
  }
}
async function submit() {
  const f = fields.value,
    id = chosen.value;
  busy.value = true;
  error.value = '';
  try {
    if (form.value === 'Workspace access') {
      const next = client(f.token?.trim());
      const identity = await next.session();
      if (identity.role === 'guest') throw Error('Enter a valid operator or reviewer token.');
      const [items, names] = await Promise.all([next.incidents(), next.projects()]);
      api = next;
      session.value = identity;
      list.value = items;
      projects.value = names;
      filter.value = search.value = '';
      dismiss();
      await choose(items[0]?.id || '');
      return;
    }
    if (form.value === 'New incident') {
      const created = await api.create(
        f.project,
        f.name?.trim(),
        f.title.trim(),
        f.description,
        f.severity,
      );
      projects.value = await api.projects();
      filter.value = search.value = '';
      dismiss();
      await choose(created.id);
      return;
    }
    if (form.value === 'Add evidence') {
      let metadata;
      try {
        metadata = f.metadata ? JSON.parse(f.metadata) : undefined;
      } catch {
        throw Error('Metadata must be valid JSON.');
      }
      await api.send('incidents/' + id + '/evidence', {
        title: f.title,
        type: f.type,
        content: f.content,
        metadata,
        source: 'dashboard',
      });
    } else if (form.value === 'Propose recommendation') {
      await api.send('incidents/' + id + '/recommendations', {
        proposal: f.proposal,
        correlationRunId: run.value!.id,
        evidenceIds: cited.value,
      });
    } else if (form.value === 'Review proposal') {
      await api.send('recommendations/' + f.id + '/review', {
        decision: f.decision,
        reason: f.reason,
      });
    } else if (form.value === 'Request investigation') {
      await api.send('incidents/' + id + '/investigations', { correlationRunId: run.value!.id });
    } else if (form.value === 'Change status') {
      await api.send('incidents/' + id + '/status', { status: f.status }, 'PATCH');
    }
    dismiss();
    await refresh();
  } catch (e) {
    problem(e);
  } finally {
    busy.value = false;
  }
}
function review(item: Recommendation, decision: string) {
  show('Review proposal', { id: item.id, decision, proposal: item.proposal });
}
function download() {
  const link = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ simulated: guest.value, ...current.value }, null, 2)], {
      type: 'application/json',
    }),
  );
  link.href = url;
  link.download = 'rootvector-' + code(chosen.value) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>
<template>
  <div class="shell">
    <button v-if="menu" class="scrim" aria-label="Close incidents" @click="menu = false"></button>
    <aside :class="{ expanded: menu }">
      <div class="brand flex items-center gap-3">
        <img src="/favicon.svg" width="32" alt="" />RootVector
        <button class="mobile ml-auto" aria-label="Close menu" @click="menu = false"><X /></button>
      </div>
      <div class="sidehead flex items-center gap-2">
        <SquareActivity /> Incidents <small>{{ filtered.length }}</small><button
          v-if="write"
          class="ml-auto"
          aria-label="New incident"
          @click="show('New incident')"
        >
          <Plus />
        </button>
      </div>
      <div class="search flex items-center gap-2">
        <Search /><input
          v-model="search"
          placeholder="Search incidents"
          aria-label="Search incidents"
        /><ListFilter /><select v-model="filter" aria-label="Filter by status">
          <option value="">All statuses</option>
          <option v-for="s in [...new Set(list.map((i) => i.status))]" :key="s" :value="s">
            {{ fmt(s) }}
          </option>
        </select>
      </div>
      <button v-if="filter" class="filter" @click="filter = ''">{{ fmt(filter) }} ×</button>
      <div class="queue">
        <button
          v-for="i in filtered"
          :key="i.id"
          class="case"
          :aria-current="i.id === chosen"
          @click="choose(i.id)"
        >
          <span class="flex items-center gap-2"
            ><b :class="i.severity">{{ i.severity }}</b
            ><code>{{ code(i.id) }}</code
            ><time class="ml-auto">{{ time(i.detectedAt).slice(0, 5) }}</time></span
          >
          <strong>{{ i.title }}</strong>
          <span class="flex items-center gap-2"><i :class="i.status"></i>{{ fmt(i.status) }}</span>
        </button>
        <p v-if="!filtered.length" class="p-5 text-sm">No matching incidents.</p>
      </div>
      <footer>
        <a
          href="https://github.com/singhpratham586/RootVector"
          target="_blank"
          rel="noopener"
          class="flex gap-3 items-center"
          ><BookOpen /> Project on GitHub <ExternalLink class="ml-auto"
        /></a>
        <button v-if="guest" class="flex gap-3 items-center" @click="show('Workspace access')">
          <KeyRound /> Workspace access <ChevronRight class="ml-auto" />
        </button>
        <button v-else class="flex gap-3 items-center" @click="signOut">
          <LogOut /> Sign out · {{ fmt(session.role) }}
        </button>
      </footer>
    </aside>
    <main>
      <header class="flex items-center gap-3">
        <button class="mobile" aria-label="Open incidents" @click="menu = true">
          <PanelLeft /></button
        ><Boxes class="desktop" /> <span class="desktop">Incidents</span
        ><ChevronRight class="desktop" /><code>{{ chosen ? code(chosen) : 'Workspace' }}</code>
        <span class="mode ml-auto flex items-center gap-2"
          ><Radio />{{ guest ? 'Demo data' : connected ? 'Live' : 'Connecting' }}</span
        ><button v-if="current" class="btn export" aria-label="Export report" @click="download">
          <ArrowDownToLine /> <span class="desktop">Export report</span>
        </button>
      </header>
      <div class="content">
        <p v-if="error && !form" role="alert" class="error">
          {{ error }} <button @click="choose(chosen)">Retry</button>
        </p>
        <template v-if="current && inc">
          <div class="flex flex-wrap gap-3 items-center meta">
            <b :class="inc.severity">{{ inc.severity }}</b><span
              class="state flex items-center gap-2"
              ><i :class="inc.status"></i>{{ fmt(inc.status) }}</span
            ><span class="flex items-center gap-1"><Server />{{ label(inc.projectId) }}</span
            ><span class="flex items-center gap-1"><Clock3 />{{ time(inc.detectedAt) }} UTC</span
            ><button
              v-if="write && statuses[inc.status]"
              class="link ml-auto"
              @click="show('Change status', { status: statuses[inc.status][0] })"
            >
              Change status <ChevronDown />
            </button>
          </div>
          <h1>{{ inc.title }}</h1>
          <p class="description">{{ inc.description }}</p>
          <nav class="flex items-center gap-6">
            <button v-for="t in tabs" :key="t" :aria-pressed="tab === t" @click="tab = t">
              {{ t }} <small v-if="t === 'Reviews'">{{ current.recommendations.length }}</small>
            </button>
          </nav>
          <div v-if="tab === 'Overview'" class="columns">
            <section>
              <article class="map">
                <h2>
                  <Workflow /> Signal map
                  <span class="hint ml-auto"
                    >{{ signals.length > graph.length ? 'Latest 6 · ' : '' }}UTC</span
                  >
                </h2>
                <div v-if="graph.length" class="track">
                  <button
                    v-for="e in graph"
                    :key="e.id"
                    :class="['node', e.type, { selected: e.id === opened }]"
                    @click="focusEvidence(e.id)"
                  >
                    <time>{{ time(e.observedAt) }}</time><span
                      ><component :is="types[e.type] || FileText" /></span
                    ><strong>{{ value(e) }}</strong
                    ><small>{{ fmt(e.type) }}</small>
                  </button>
                </div>
                <p v-else class="pad">Add evidence to build the map.</p>
                <div
                  v-for="m in run?.report?.matches"
                  :key="m.rule"
                  class="match flex items-start gap-2"
                >
                  <GitBranch /> <span>{{ m.reason }}</span><button
                    v-for="id in m.evidenceIds"
                    :key="id"
                    class="cite"
                    @click="focusEvidence(id)"
                  >
                    {{ refNo(id) }}
                  </button>
                </div>
                <div v-if="write" class="actions">
                  <button
                    class="btn"
                    :disabled="busy || run?.status === 'PENDING'"
                    @click="action('correlations')"
                  >
                    {{
                      run?.status === 'PENDING' ? 'Collecting…' : 'Run correlation'
                    }}</button><span v-if="run"
                    >{{ fmt(run.status) }} · {{ run.report?.matches.length || 0 }} matches</span
                  >
                </div>
              </article>
              <article>
                <h2>
                  <Fingerprint />Evidence <small>{{ signals.length }}</small><button
                    v-if="write"
                    class="ml-auto link"
                    @click="show('Add evidence')"
                  >
                    <Plus /> Add evidence
                  </button>
                </h2>
                <div v-for="(e, index) in signals" :id="'e-' + e.id" :key="e.id" class="row">
                  <button
                    class="flex items-center gap-3 text-left w-full"
                    :aria-expanded="opened === e.id"
                    @click="opened = opened === e.id ? '' : e.id"
                  >
                    <span class="number">E{{ index + 1 }}</span
                    ><span :class="['icon', e.type]"
                      ><component :is="types[e.type] || FileText"
                    /></span>
                    <span class="grow"
                      ><strong>{{ e.title }}</strong
                      ><span class="sub">{{ fmt(e.type) }} · {{ time(e.observedAt) }}</span></span
                    ><ChevronDown />
                  </button>
                  <div v-if="opened === e.id" class="detail">
                    <p>{{ e.content }}</p>
                    <pre v-if="e.metadata">{{ JSON.stringify(e.metadata, null, 2) }}</pre>
                  </div>
                </div>
                <p v-if="!signals.length" class="pad">No observations yet.</p>
              </article>
            </section>
            <section>
              <article>
                <h2>
                  <ScanSearch />Investigation
                  <span class="ml-auto hint">{{
                    guest ? 'Example' : analysis ? fmt(analysis.status) : 'Manual'
                  }}</span>
                </h2>
                <div v-for="h in result?.hypotheses" :key="h.hypothesis" class="pad hypothesis">
                  <div class="flex items-center gap-3">
                    <strong>Evidence score</strong
                    ><code class="ml-auto">{{ h.evidenceScore }} / 100</code>
                  </div>
                  <div class="meter"><div :style="{ width: h.evidenceScore + '%' }"></div></div>
                  <p class="sub">Measures coverage of cited evidence.</p>
                  <h3>Working hypothesis</h3>
                  <strong class="hyp">{{ h.hypothesis }}</strong>
                  <p>{{ h.rationale }}</p>
                  <div class="flex flex-wrap gap-2 mt-4">
                    <button
                      v-for="id in h.evidenceIds"
                      :key="id"
                      class="cite"
                      @click="focusEvidence(id)"
                    >
                      {{ refNo(id) }}
                    </button>
                  </div>
                </div>
                <div v-if="result?.missingEvidence.length" class="pad gaps">
                  <h3><TriangleAlert /> Missing evidence</h3>
                  <ul>
                    <li v-for="gap in result.missingEvidence" :key="gap">{{ gap }}</li>
                  </ul>
                </div>
                <div v-if="!result" class="pad">
                  {{
                    analysis
                      ? analysis.failureCode || fmt(analysis.status)
                      : session.investigations
                        ? 'Choose a completed correlation to investigate.'
                        : 'Model calls are disabled. Review correlated evidence manually.'
                  }}
                </div>
                <div
                  v-if="write && session.investigations && run?.report && !analysis"
                  class="actions"
                >
                  <button class="btn" @click="show('Request investigation')">
                    Request investigation
                  </button>
                </div>
                <button class="jump" @click="tab = 'Reviews'">
                  <ShieldCheck /> Human review <ArrowRight class="ml-auto" />
                </button>
              </article>
            </section>
          </div>
          <article v-else-if="tab === 'History'">
            <h2><History />{{ guest ? 'Simulation timeline' : 'Audit history' }}</h2>
            <div
              v-for="item in guest
                ? signals.map((e) => ({ id: e.id, createdAt: e.observedAt, action: e.title }))
                : current.audit"
              :key="item.id"
              class="pad flex gap-5"
            >
              <time
                >{{
                  new Date(item.createdAt).toISOString().slice(0, 19).replace('T', ' ')
                }}
                UTC</time
              >{{ guest ? item.action : fmt(item.action) }}
            </div>
          </article>
          <article v-else>
            <h2>
              <ShieldCheck />Recommendations
              <button
                v-if="session.role === 'operator' && run?.report?.evidenceIds.length"
                class="btn ml-auto"
                @click="show('Propose recommendation')"
              >
                Propose
              </button>
            </h2>
            <div class="pad">
              <p>
                Operators cite evidence from a completed correlation. A separate reviewer records
                the decision. Approval never executes a change.
              </p>
              <p v-if="!current.recommendations.length" class="mt-4">
                {{
                  guest
                    ? 'This simulation is read-only. Sign in to review real incidents.'
                    : 'No proposals for this incident.'
                }}
              </p>
            </div>
            <div v-for="item in current.recommendations" :key="item.id" class="pad">
              <h3>{{ fmt(item.status) }}</h3>
              <strong>{{ item.proposal }}</strong>
              <div class="flex flex-wrap gap-2 my-3">
                <button
                  v-for="id in item.evidenceIds"
                  :key="id"
                  class="cite"
                  @click="focusEvidence(id)"
                >
                  {{ refNo(id) }}
                </button>
              </div>
              <p>{{ item.reason }}</p>
              <div
                v-if="item.status === 'PENDING' && session.role === 'reviewer'"
                class="flex gap-3"
              >
                <button class="btn primary" @click="review(item, 'APPROVED')">Approve</button
                ><button class="btn" @click="review(item, 'REJECTED')">Reject</button>
              </div>
            </div>
          </article>
        </template>
        <div v-else-if="!error" class="blank">
          <CircleCheck />
          <h1>{{ chosen ? 'Loading incident…' : 'No incidents yet' }}</h1>
          <button v-if="write && !chosen" class="btn primary" @click="show('New incident')">
            New incident
          </button>
        </div>
      </div>
    </main>
    <dialog ref="modal" @cancel.prevent="!busy && dismiss()">
      <form @submit.prevent="submit">
        <h2>
          <LockKeyhole v-if="form === 'Workspace access'" />{{ form
          }}<button
            type="button"
            aria-label="Close"
            class="ml-auto"
            :disabled="busy"
            @click="dismiss"
          >
            <X />
          </button>
        </h2>
        <div class="pad grid gap-4">
          <template v-if="form === 'Workspace access'"
            ><p>
              Use an operator or reviewer token. Access lasts until sign-out or a page refresh.
            </p>
            <label
              >Bearer token<input
                v-model="fields.token"
                type="password"
                autocomplete="off"
                placeholder="Private token" /></label
            ><small>Local development can continue without a token.</small></template
          >
          <template v-if="form === 'New incident'"
            ><label
              >Project<select v-model="fields.project">
                <option value="">Create project</option>
                <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select></label
            >
            <label v-if="!fields.project"
              >New project name<input v-model="fields.name" required maxlength="120"
            /></label>
            <label>Incident title<input v-model="fields.title" required maxlength="200" /></label
            ><label>Description<textarea v-model="fields.description"></textarea></label>
            <label
              >Severity<select v-model="fields.severity">
                <option v-for="n in 4" :key="n">SEV{{ n }}</option>
              </select></label
            ></template
          >
          <template v-if="form === 'Add evidence'"
            ><label
              >Type<select v-model="fields.type">
                <option v-for="key in Object.keys(types)" :key="key">{{ key }}</option>
              </select></label
            ><label>Title<input v-model="fields.title" required /></label
            ><label>Observation<textarea v-model="fields.content" required></textarea></label
            ><label>Metadata (optional JSON)<textarea v-model="fields.metadata"></textarea></label
          ></template>
          <label v-if="form === 'Change status' && inc"
            >Next state<select v-model="fields.status">
              <option v-for="s in statuses[inc.status]" :key="s" :value="s">{{ fmt(s) }}</option>
            </select></label
          >
          <template v-if="form === 'Propose recommendation'"
            ><label>Proposal<input v-model="fields.proposal" maxlength="1000" required /></label
            ><strong>Cite 1–6 observations</strong
            ><label
              v-for="e in signals.filter((s) => run?.report?.evidenceIds.includes(s.id))"
              :key="e.id"
              ><input v-model="cited" type="checkbox" :value="e.id" />{{ e.title }}</label
            ></template
          >
          <template v-if="form === 'Review proposal'"
            ><strong
              >{{ fields.decision === 'APPROVED' ? 'Approve' : 'Reject' }} this proposal?</strong
            >
            <p>{{ fields.proposal }}</p>
            <label>Reason<input v-model="fields.reason" maxlength="500" required /></label
          ></template>
          <p v-if="form === 'Request investigation'">
            Send selected structured observations to Gemini for analysis? This can consume provider
            quota.
          </p>
          <p v-if="error" class="error" role="alert">{{ error }}</p>
          <button
            class="btn primary"
            :disabled="
              busy || (form === 'Propose recommendation' && (!cited.length || cited.length > 6))
            "
          >
            {{ busy ? 'Working…' : form === 'Workspace access' ? 'Open workspace' : 'Confirm' }}
          </button>
        </div>
      </form>
    </dialog>
  </div>
</template>
