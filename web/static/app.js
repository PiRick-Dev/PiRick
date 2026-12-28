const $ = (selector, root = document) => root.querySelector(selector);

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child != null && child !== false));
  return node;
}

// The custom header is what the server's cross-site request guard looks for.
const HEADERS = { 'X-PiRick': '1' };
const OFFLINE = "Can't reach PiRick. Check your connection and try again.";

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { ...HEADERS, 'Content-Type': 'application/json' } : HEADERS,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (res.status === 401) {
    location.replace('/login');
    throw new Error('Please sign in again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status}).`);
  return data;
}

function showNote(node, text, bad) {
  node.textContent = text;
  node.className = `form-note ${bad ? 'bad' : 'good'}`;
  node.hidden = false;
}

let me = null;

// ---- Chat -----------------------------------------------------------------

const chat = $('#chat');
const messages = $('#messages');
const working = $('#working');
const composer = $('#composer');
const input = $('#input');
const sendButton = $('#send');
const STATUS_KINDS = ['search', 'download', 'error'];
let busy = false;

// Model output is only ever inserted as text nodes; **bold** is the one bit of
// formatting that is honoured.
function renderText(node, text) {
  const parts = text.split(/\*\*([^*\n]+)\*\*/g);
  node.replaceChildren(...parts.map((part, i) => (i % 2 ? h('strong', {}, part) : part)));
}

function addBubble(type, text) {
  const node = h('div', { class: `bubble ${type}` });
  renderText(node, text);
  messages.append(node);
  return node;
}

function addStatus(text, kind) {
  messages.append(h('div', { class: `status ${STATUS_KINDS.includes(kind) ? kind : ''}` }, text));
}

function setWorking(text) {
  working.hidden = !text;
  if (text) $('#working-text').textContent = text;
}

function refreshWelcome() {
  $('#welcome').hidden = messages.childElementCount > 0;
}

const nearEnd = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < 140;
const scrollToEnd = () => {
  chat.scrollTop = chat.scrollHeight;
};

const MAX_INPUT_HEIGHT = 160;

function resizeInput() {
  input.style.height = 'auto';
  // scrollHeight leaves out the border, which border-box sizing needs included.
  const height = input.scrollHeight + input.offsetHeight - input.clientHeight;
  input.style.height = `${Math.min(height, MAX_INPUT_HEIGHT)}px`;
  input.style.overflowY = height > MAX_INPUT_HEIGHT ? 'auto' : 'hidden';
}

async function* readEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line);
    }
  }
}

/**
 * Posts to a streaming endpoint and shows what comes back as it arrives.
 * `quiet` is for work nobody asked for: nothing is shown unless there is news.
 */
async function runStream(url, body, { quiet = false } = {}) {
  busy = true;
  sendButton.disabled = true;
  let bubble = null;
  let reply = '';
  let finished = false;
  try {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { ...HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error(OFFLINE);
    }
    if (res.status === 401) {
      location.replace('/login');
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Something went wrong. Please try again.');
    }

    for await (const event of readEvents(res.body)) {
      const stick = nearEnd();
      if (event.type === 'delta') {
        if (!bubble) {
          bubble = addBubble('assistant', '');
          reply = '';
        }
        reply += event.text;
        renderText(bubble, reply);
        setWorking(null);
      } else if (event.type === 'working') {
        // Text after a tool step starts a fresh bubble, matching how history reloads.
        bubble = null;
        setWorking(event.text);
      } else if (event.type === 'status') {
        bubble = null;
        addStatus(event.text, event.kind);
        refreshWelcome();
      } else if (event.type === 'error') {
        addStatus(event.message, 'error');
        finished = true;
      } else if (event.type === 'done') {
        finished = true;
      }
      if (stick) scrollToEnd();
    }
    if (!finished) throw new Error('The connection dropped before PiRick finished. Check Downloads to see what was started.');
  } catch (err) {
    if (!quiet) addStatus(err.message, 'error');
  } finally {
    busy = false;
    sendButton.disabled = false;
    setWorking(null);
    if (!quiet) scrollToEnd();
  }
}

async function send(text) {
  addBubble('user', text);
  refreshWelcome();
  setWorking('Thinking…');
  scrollToEnd();
  await runStream('/api/chat', { message: text });
  // On phones, focusing would pop the keyboard back up over the reply.
  if (!matchMedia('(pointer: coarse)').matches) input.focus();
}

// When someone comes back, PiRick says what it did to their downloads meanwhile, and what is new in it.
const CATCH_UP_EVERY_MS = 5 * 60 * 1000;
let lastCatchUp = 0;
async function catchUp() {
  if (busy || Date.now() - lastCatchUp < CATCH_UP_EVERY_MS) return;
  lastCatchUp = Date.now();
  await runStream('/api/chat/catch-up', {}, { quiet: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') catchUp();
});

composer.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = '';
  resizeInput();
  send(text);
});

input.addEventListener('input', resizeInput);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    composer.requestSubmit();
  }
});

for (const button of document.querySelectorAll('[data-fill]')) {
  button.addEventListener('click', () => {
    input.value = button.dataset.fill;
    resizeInput();
    input.focus();
  });
}

$('#btn-new').addEventListener('click', async () => {
  try {
    await api('/api/chat', { method: 'DELETE' });
    messages.replaceChildren();
    refreshWelcome();
  } catch (err) {
    addStatus(err.message, 'error');
  }
});

// ---- Dialogs --------------------------------------------------------------

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (event) => {
    // A click on the dialog element itself is a click on the backdrop.
    if (event.target === dialog || event.target.closest('[data-close]')) dialog.close();
  });
}

// ---- Downloads ------------------------------------------------------------

const downloadsDialog = $('#dlg-downloads');
const STATUS_LABELS = {
  finished: 'Finished',
  downloading: 'Downloading',
  waiting: 'Waiting for a connection',
  starting: 'Getting started',
  queued: 'Waiting its turn',
  paused: 'Paused',
  checking: 'Checking the files',
  error: 'Something went wrong, ask the admin',
  stuck: 'Stuck: looking for another copy',
  unknown: 'Working on it',
};
let downloadsTimer = null;

function timeLeft(seconds) {
  if (seconds < 90) return 'about a minute left';
  if (seconds < 3600) return `about ${Math.round(seconds / 60)} minutes left`;
  const hours = Math.round(seconds / 3600);
  if (hours < 48) return `about ${hours} hour${hours === 1 ? '' : 's'} left`;
  return `about ${Math.round(hours / 24)} days left`;
}

// The server gathers downloads by show or film and says which section each row
// belongs in (see downloads.js there). What is left to do here is to draw them.
const DOWNLOAD_SECTIONS = { attention: $('#dl-attention'), active: $('#dl-active'), finished: $('#dl-finished') };
// Finished downloads are folded away once there are more than this many and something else is going on.
const FINISHED_SHOWN = 3;
// The list is drawn again every few seconds. These keep it as the person left it:
// which rows they opened, and whether they chose to see the finished ones.
const openRows = new Set();
let finishedOpen = null;
let drawn = '';

const statusOf = (entry) => (entry.status in STATUS_LABELS ? entry.status : 'unknown');

/** What is said under one download: how it is doing, how far along, how big, how long. */
function downloadMeta(item) {
  const status = statusOf(item);
  // "Ready in Plex" is only said once Plex has been asked to pick the download up.
  const details = [item.inPlex ? 'Finished, ready in Plex' : STATUS_LABELS[status]];
  if (status !== 'finished') details.push(`${item.progress}%`);
  details.push(item.size);
  if (item.etaSeconds != null) details.push(timeLeft(item.etaSeconds));
  return details.join(' · ');
}

/** The same for a row that stands for several downloads of one show. */
function rowMeta(group) {
  if (group.count === 1) return downloadMeta(group.items[0]);
  let state = group.inPlex ? 'Finished, ready in Plex' : STATUS_LABELS[statusOf(group)];
  // Trouble with one episode is not trouble with them all.
  if (group.troubled && group.troubled < group.count) state += ` (${group.troubled} of ${group.count})`;
  const details = [state];
  if (group.finished < group.count) details.push(`${group.progress}%`, `${group.finished} of ${group.count} finished`);
  details.push(group.size);
  if (group.etaSeconds != null) details.push(timeLeft(group.etaSeconds));
  return details.join(' · ');
}

/** One row: a show or film under its own name, which opens to the downloads it is made up of. */
function downloadRow(group, everyone) {
  const single = group.count === 1;
  const row = h(
    'details',
    {
      class: 'dl-row',
      open: openRows.has(group.key),
      ontoggle: (event) => openRows[event.currentTarget.open ? 'add' : 'delete'](group.key),
    },
    h(
      'summary',
      {},
      h(
        'div',
        { class: 'dl-name' },
        h('span', { class: 'dl-title' }, group.title),
        group.detail && h('span', { class: 'dl-detail' }, group.detail),
        everyone && group.requestedBy?.length > 0 && h('span', { class: 'dl-for' }, `for ${group.requestedBy.join(', ')}`),
      ),
      // A bar that is full says nothing the words below it do not.
      group.finished < group.count && h('progress', { max: 100, value: group.progress }),
      h('div', { class: `dl-meta ${statusOf(group)}` }, rowMeta(group)),
    ),
    h(
      'ul',
      { class: 'dl-parts' },
      ...group.items.map((item) =>
        h(
          'li',
          {},
          !single && h('div', { class: 'dl-part' }, item.label && h('span', { class: 'dl-part-name' }, item.label), h('span', { class: `dl-meta ${statusOf(item)}` }, downloadMeta(item))),
          // The name its maker gave it, which is what qBittorrent lists it under.
          h('div', { class: 'dl-release' }, item.name),
        ),
      ),
    ),
  );
  row.dataset.key = group.key;
  return h('li', { class: 'download' }, row);
}

function drawDownloads({ summary, groups, older }, everyone) {
  const focused = document.activeElement?.closest?.('.dl-row')?.dataset.key;
  const said = [
    summary.attention && `${summary.attention} ${summary.attention === 1 ? 'needs' : 'need'} a look`,
    summary.active && `${summary.active} on the way`,
    summary.finished && `${summary.finished} finished`,
  ].filter(Boolean);
  $('#dl-summary').textContent = said.join(' · ');
  $('#dl-summary').hidden = groups.length === 0;
  $('#dl-empty').hidden = groups.length > 0;
  for (const [name, section] of Object.entries(DOWNLOAD_SECTIONS)) {
    const rows = groups.filter((group) => group.section === name);
    section.hidden = rows.length === 0;
    section.querySelector('ul').replaceChildren(...rows.map((group) => downloadRow(group, everyone)));
  }
  $('#dl-finished-count').textContent = `(${summary.finished})`;
  DOWNLOAD_SECTIONS.finished.open = finishedOpen ?? (summary.attention + summary.active === 0 || summary.finished <= FINISHED_SHOWN);
  $('#dl-older').textContent = older === 1 ? '1 older download is not shown.' : `${older} older downloads are not shown.`;
  $('#dl-older').hidden = !older;
  // Whoever is going through the rows with the keyboard stays on the row they were on.
  if (focused) [...downloadsDialog.querySelectorAll('.dl-row')].find((row) => row.dataset.key === focused)?.querySelector('summary').focus();
}

async function loadDownloads() {
  const everyone = $('#dl-all').checked;
  const error = $('#dl-error');
  try {
    const layout = await api(`/api/downloads${everyone ? '?all=1' : ''}`);
    error.hidden = true;
    // Drawn again only when something has changed, so that nothing shifts under a finger for no reason.
    const now = JSON.stringify([everyone, layout]);
    if (now === drawn) return;
    drawn = now;
    drawDownloads(layout, everyone);
  } catch (err) {
    $('#dl-empty').hidden = true;
    showNote(error, err.message, true);
  }
}

// Opening or folding the finished ones is a choice that outlasts the next redraw.
DOWNLOAD_SECTIONS.finished.querySelector('summary').addEventListener('click', () => {
  finishedOpen = !DOWNLOAD_SECTIONS.finished.open;
});

$('#btn-downloads').addEventListener('click', () => {
  downloadsDialog.showModal();
  loadDownloads();
  downloadsTimer = setInterval(loadDownloads, 5000);
});
downloadsDialog.addEventListener('close', () => clearInterval(downloadsTimer));
$('#dl-all').addEventListener('change', loadDownloads);

// ---- Account --------------------------------------------------------------

const prefTheme = $('#pref-theme');
const prefMode = $('#pref-mode');
const prefPersonality = $('#pref-personality');
const prefNote = $('#pref-note');

function fillSelect(select, entries, chosen) {
  select.replaceChildren(...entries.map((entry) => h('option', { value: entry.id }, entry.name)));
  select.value = chosen;
}

// The person's own choices. The personalities are the ones an admin has set up.
function showChoices() {
  fillSelect(prefTheme, me.themes, me.theme);
  fillSelect(prefMode, me.modes, me.mode);
  const usual = { id: '', name: `PiRick's usual voice (${me.usualPersonality || 'plain'})` };
  fillSelect(prefPersonality, [usual, ...me.personalities, { id: 'none', name: 'Plain PiRick' }], me.personality);
  $('#pref-personality-wrap').hidden = me.personalities.length === 0;
}

// Changes are sent one at a time, in the order they were made.
let saving = Promise.resolve();
let unsaved = 0;

/**
 * Saves one choice. A new look is shown at once, from what the lists say now,
 * so that two changes made one after the other do not undo each other on
 * screen. When the last of them has been answered, the page goes by what the
 * server has, which puts back anything that could not be saved.
 */
function saveChoice(change, saved) {
  window.pirickLook.set(prefTheme.value, prefMode.value);
  if (unsaved === 0) prefNote.hidden = true;
  unsaved += 1;
  saving = saving.then(async () => {
    try {
      me = await api('/api/me', { method: 'PUT', body: change });
      // Not over the top of a change that has just failed.
      if (saved && prefNote.hidden) showNote(prefNote, saved, false);
    } catch (err) {
      showNote(prefNote, err.message, true);
    }
    unsaved -= 1;
    if (unsaved > 0) return;
    window.pirickLook.set(me.theme, me.mode);
    showChoices();
  });
}
prefTheme.addEventListener('change', () => saveChoice({ theme: prefTheme.value }));
prefMode.addEventListener('change', () => saveChoice({ mode: prefMode.value }));
prefPersonality.addEventListener('change', () => saveChoice({ personality: prefPersonality.value }, 'PiRick will sound like this from your next message.'));

$('#btn-account').addEventListener('click', async () => {
  $('#password-form').reset();
  $('#password-note').hidden = true;
  prefNote.hidden = true;
  showChoices();
  $('#dlg-account').showModal();
  // An admin may have changed the list of personalities since the page was loaded.
  try {
    me = await api('/api/me');
    showChoices();
  } catch {
    // What was loaded with the page is still shown.
  }
});

$('#password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const note = $('#password-note');
  try {
    await api('/api/password', {
      method: 'POST',
      body: { currentPassword: form.currentPassword.value, newPassword: form.newPassword.value },
    });
    form.reset();
    showNote(note, 'Password updated. Other devices have been signed out.', false);
  } catch (err) {
    showNote(note, err.message, true);
  }
});

$('#btn-logout').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  location.replace('/login');
});

// ---- Admin ----------------------------------------------------------------

const adminDialog = $('#dlg-admin');
const TAB_LOADERS = {
  connections: () => {
    loadStatus();
    loadBuild();
  },
  libraries: () => loadLibraries(),
  personality: () => loadPersonalities(),
  upkeep: () => loadUpkeep(),
  people: () => loadUsers(),
};

function showTab(name) {
  for (const button of adminDialog.querySelectorAll('[data-tab]')) {
    button.setAttribute('aria-selected', String(button.dataset.tab === name));
  }
  for (const panel of adminDialog.querySelectorAll('[role="tabpanel"]')) panel.hidden = panel.id !== `tab-${name}`;
  TAB_LOADERS[name]();
}

function openAdmin(tab) {
  for (const note of adminDialog.querySelectorAll('.form-note[role="status"]')) note.hidden = true;
  adminDialog.showModal();
  showTab(tab);
}

async function refreshSetupNotice() {
  if (me.role !== 'admin') return;
  try {
    me = await api('/api/me');
  } catch {
    return;
  }
  $('#setup-notice').hidden = !me.setupNeeded;
}

for (const button of adminDialog.querySelectorAll('[data-tab]')) {
  button.addEventListener('click', () => showTab(button.dataset.tab));
}
$('#btn-admin').addEventListener('click', () => openAdmin('connections'));
$('#btn-setup').addEventListener('click', () => openAdmin('libraries'));
adminDialog.addEventListener('close', refreshSetupNotice);

// Connections

const SERVICES = [
  ['ollama', 'Ollama (the AI)'],
  ['jackett', 'Jackett (search)'],
  ['qbittorrent', 'qBittorrent (downloads)'],
  ['plex', 'Plex (your library)'],
  ['catalogue', 'Catalogue (films and shows)'],
];
// A service that is switched off is neither working nor broken.
const statusTone = (status) => (status.off ? '' : status.ok ? 'ok' : 'bad');

async function loadStatus() {
  const list = $('#status-list');
  list.replaceChildren(h('li', {}, 'Checking…'));
  try {
    const status = await api('/api/admin/status');
    const line = (label, one) => h('li', { class: statusTone(one) }, h('strong', {}, label), h('span', {}, one.detail));
    const backups = status.ollamaBackups ?? [];
    list.replaceChildren(
      ...SERVICES.flatMap(([key, label]) => [
        line(label, status[key]),
        // What stands in for the AI comes right after it.
        ...(key === 'ollama' ? backups.map((one, i) => line(backups.length > 1 ? `Backup AI ${i + 1}` : 'Backup AI', one)) : []),
      ]),
    );
    // The catalogue's sources ask to be credited wherever they are in use.
    $('#catalogue-credit').hidden = Boolean(status.catalogue.off);
  } catch (err) {
    list.replaceChildren(h('li', { class: 'bad' }, err.message));
  }
}
$('#btn-recheck').addEventListener('click', loadStatus);

// Which build of PiRick this is, for those who want to know: the commit, written
// the way the image is tagged with it, and when the image was built.
async function loadBuild() {
  const line = $('#build-info');
  try {
    const { commit, builtAt } = await api('/api/admin/about');
    const facts = [commit && `sha-${commit.slice(0, 7)}`, builtAt && `built ${new Date(builtAt).toLocaleString()}`].filter(Boolean);
    line.textContent = facts.length ? facts.join(' · ') : 'Local build';
  } catch {
    // Not worth an error of its own: the connections above are what this tab is for.
    line.textContent = '';
  }
}

// Libraries

const libraryForm = $('#library-form');
const libraryNote = $('#library-note');
let editingLibrary = null;

// What to say about a library's folder, and whether it is good news.
function folderStatus(folder) {
  switch (folder.status) {
    case 'ok':
      return { tone: 'ok', text: 'Folder found' };
    case 'wrong-case':
      return { tone: 'bad', text: `Folder not found. Did you mean ${folder.suggestion}? Downloads here are refused until this is fixed.` };
    case 'missing':
      return { tone: 'bad', text: 'Folder not found. Downloads here are refused until the folder exists or the path is corrected.' };
    default:
      return { tone: '', text: 'Could not check this folder with qBittorrent.' };
  }
}

const libraryFields = (source) => ({
  name: source.name,
  description: source.description,
  savePath: source.savePath,
  perTitle: source.perTitle,
  category: source.category,
});

function saveLibrary(fields, id) {
  return api(id ? `/api/admin/libraries/${id}` : '/api/admin/libraries', { method: id ? 'PUT' : 'POST', body: fields });
}

function resetLibraryForm() {
  editingLibrary = null;
  libraryForm.reset();
  $('#library-form-title').textContent = 'Add a library';
  $('#library-submit').textContent = 'Add library';
  $('#library-cancel').hidden = true;
}

function editLibrary(library) {
  editingLibrary = library;
  libraryForm.elements.name.value = library.name;
  libraryForm.elements.description.value = library.description;
  libraryForm.elements.savePath.value = library.savePath;
  libraryForm.elements.perTitle.checked = library.perTitle;
  libraryForm.elements.category.value = library.category;
  $('#library-form-title').textContent = `Edit ${library.name}`;
  $('#library-submit').textContent = 'Save changes';
  $('#library-cancel').hidden = false;
  libraryNote.hidden = true;
  libraryForm.scrollIntoView({ block: 'nearest' });
  libraryForm.elements.name.focus();
}

// Which Plex folder a library's downloads land in, with a way to correct it.
// Only shown when Plex is connected.
function plexMatch(library, folders) {
  const { plex } = library;
  if (!plex) return null;
  let text = `Plex: ${plex.title} (${plex.path})`;
  if (plex.none) {
    text = `Plex: ${plex.chosen === 'none' ? 'not in Plex' : 'no library with a matching folder'}. Plex is not told when a download here finishes.`;
  }
  const picked = folders.findIndex((folder) => folder.key === plex.key && folder.path === plex.path);
  const choose = async (event) => {
    const { value } = event.currentTarget;
    try {
      await api(`/api/admin/libraries/${library.id}/plex`, { method: 'PUT', body: { choice: /^\d+$/.test(value) ? folders[Number(value)] : value } });
      await loadLibraries();
    } catch (err) {
      showNote(libraryNote, err.message, true);
    }
  };
  const select = h(
    'select',
    { 'aria-label': `Plex folder for ${library.name}`, onchange: choose },
    h('option', { value: 'auto' }, 'Match by folder name'),
    ...folders.map((folder, i) => h('option', { value: String(i) }, `${folder.title}: ${folder.path}`)),
    h('option', { value: 'none' }, 'Not in Plex'),
  );
  select.value = plex.chosen === 'folder' ? String(picked) : plex.chosen;
  return h('div', { class: 'plex-match' }, h('div', { class: `folder-status ${plex.none ? '' : 'ok'}` }, text), select);
}

function libraryRow(library, plexFolders) {
  const status = folderStatus(library.folder);
  const actions = h('div', { class: 'row-actions' });
  if (library.folder.status === 'wrong-case') {
    const useSuggestion = async () => {
      try {
        await saveLibrary({ ...libraryFields(library), savePath: library.folder.suggestion }, library.id);
        showNote(libraryNote, `${library.name} now saves to ${library.folder.suggestion}.`, false);
        await loadLibraries();
      } catch (err) {
        showNote(libraryNote, err.message, true);
      }
    };
    actions.append(h('button', { type: 'button', class: 'primary', onclick: useSuggestion }, `Use ${library.folder.suggestion}`));
  }
  const remove = async () => {
    if (!confirm(`Remove the ${library.name} library? Nothing already downloaded is deleted.`)) return;
    try {
      await api(`/api/admin/libraries/${library.id}`, { method: 'DELETE' });
      if (editingLibrary?.id === library.id) resetLibraryForm();
      await loadLibraries();
    } catch (err) {
      showNote(libraryNote, err.message, true);
    }
  };
  actions.append(
    h('button', { type: 'button', onclick: () => editLibrary(library) }, 'Edit'),
    h('button', { type: 'button', class: 'danger', onclick: remove }, 'Remove'),
  );

  const details = [];
  if (library.perTitle) details.push('one subfolder per show');
  if (library.category) details.push(`category “${library.category}”`);
  return h(
    'li',
    { class: 'library' },
    h('div', { class: 'library-head' }, h('strong', {}, library.name), library.description && h('span', { class: 'muted' }, library.description)),
    h('code', {}, library.savePath),
    details.length > 0 && h('div', { class: 'muted small' }, details.join(' · ')),
    h('div', { class: `folder-status ${status.tone}` }, status.text),
    plexMatch(library, plexFolders),
    actions,
  );
}

async function loadLibraries() {
  try {
    const { libraries, plex } = await api('/api/admin/libraries');
    $('#library-empty').hidden = libraries.length > 0;
    $('#library-list').replaceChildren(...libraries.map((library) => libraryRow(library, plex?.folders ?? [])));
    const plexTrouble = $('#library-plex');
    plexTrouble.hidden = !plex?.error;
    if (plex?.error) plexTrouble.textContent = `Could not ask Plex which libraries it has: ${plex.error}`;
    // The notice on the chat page depends on whether any library exists.
    $('#setup-notice').hidden = libraries.length > 0;
  } catch (err) {
    showNote(libraryNote, err.message, true);
  }
}

libraryForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const fields = {
    name: libraryForm.elements.name.value,
    description: libraryForm.elements.description.value,
    savePath: libraryForm.elements.savePath.value,
    perTitle: libraryForm.elements.perTitle.checked,
    category: libraryForm.elements.category.value,
  };
  try {
    const { library } = await saveLibrary(fields, editingLibrary?.id);
    resetLibraryForm();
    const status = folderStatus(library.folder);
    // A saved library with a bad folder is worth a warning, not a quiet success.
    const bad = status.tone === 'bad';
    showNote(libraryNote, bad ? `${library.name} was saved, but: ${status.text}` : `${library.name} was saved.`, bad);
    await loadLibraries();
  } catch (err) {
    showNote(libraryNote, err.message, true);
  }
});
$('#library-cancel').addEventListener('click', resetLibraryForm);

// Folder suggestions: the real folders around whatever has been typed so far.
let folderTimer = null;
async function suggestFolders() {
  try {
    const { folders } = await api(`/api/admin/folders?path=${encodeURIComponent(libraryForm.elements.savePath.value)}`);
    $('#folder-options').replaceChildren(...folders.map((folder) => h('option', { value: folder })));
  } catch {
    // Suggestions are a convenience; typing a path by hand still works.
  }
}
libraryForm.elements.savePath.addEventListener('focus', suggestFolders);
libraryForm.elements.savePath.addEventListener('input', () => {
  clearTimeout(folderTimer);
  folderTimer = setTimeout(suggestFolders, 250);
});

// Personalities: the list people choose from under Account.

const personalityForm = $('#personality-form');
const personalityNote = $('#personality-note');
const personalityUsual = $('#personality-usual');
let editingPersonality = null;

function resetPersonalityForm() {
  editingPersonality = null;
  personalityForm.reset();
  $('#personality-form-title').textContent = 'Add a personality';
  $('#personality-submit').textContent = 'Add personality';
  $('#personality-cancel').hidden = true;
}

function editPersonality(entry) {
  editingPersonality = entry;
  personalityForm.elements.name.value = entry.name;
  personalityForm.elements.text.value = entry.text;
  $('#personality-form-title').textContent = `Edit ${entry.name}`;
  $('#personality-submit').textContent = 'Save changes';
  $('#personality-cancel').hidden = false;
  personalityNote.hidden = true;
  personalityForm.scrollIntoView({ block: 'nearest' });
  personalityForm.elements.name.focus();
}

function personalityRow(entry, usualId) {
  const remove = async () => {
    if (!confirm(`Remove ${entry.name}? Anyone who chose it goes back to the usual voice.`)) return;
    try {
      await api(`/api/admin/personalities/${entry.id}`, { method: 'DELETE' });
      if (editingPersonality?.id === entry.id) resetPersonalityForm();
      await loadPersonalities();
    } catch (err) {
      showNote(personalityNote, err.message, true);
    }
  };
  return h(
    'li',
    { class: 'library' },
    h('div', { class: 'library-head' }, h('strong', {}, entry.name), entry.id === usualId && h('span', { class: 'muted' }, 'what people hear unless they choose')),
    h('div', { class: 'muted small' }, entry.text),
    h(
      'div',
      { class: 'row-actions' },
      h('button', { type: 'button', onclick: () => editPersonality(entry) }, 'Edit'),
      h('button', { type: 'button', class: 'danger', onclick: remove }, 'Remove'),
    ),
  );
}

async function loadPersonalities() {
  try {
    const { personalities, usualId, starters, max } = await api('/api/admin/personalities');
    $('#personality-list').replaceChildren(...personalities.map((entry) => personalityRow(entry, usualId)));
    fillSelect(personalityUsual, [{ id: '', name: 'Plain PiRick (no personality)' }, ...personalities.map(({ id, name }) => ({ id: String(id), name }))], String(usualId ?? ''));
    personalityForm.elements.text.maxLength = max;
    // A starter fills in the form; nothing is added until it is saved.
    const fill = (starter) => () => {
      personalityForm.elements.name.value = starter.name;
      personalityForm.elements.text.value = starter.text;
      showNote(personalityNote, 'Edit it if you like, then save.', false);
    };
    $('#personality-starters').replaceChildren(
      h('span', { class: 'muted' }, 'Start from:'),
      ...starters.map((starter) => h('button', { type: 'button', onclick: fill(starter) }, starter.name)),
    );
  } catch (err) {
    showNote(personalityNote, err.message, true);
  }
}

personalityUsual.addEventListener('change', async () => {
  try {
    await api('/api/admin/personalities/usual', { method: 'PUT', body: { id: personalityUsual.value ? Number(personalityUsual.value) : null } });
    showNote(personalityNote, 'Saved. It applies from each person’s next message, unless they have chosen for themselves.', false);
  } catch (err) {
    showNote(personalityNote, err.message, true);
  }
  await loadPersonalities();
});

personalityForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const fields = { name: personalityForm.elements.name.value, text: personalityForm.elements.text.value };
  const id = editingPersonality?.id;
  try {
    const { personality } = await api(id ? `/api/admin/personalities/${id}` : '/api/admin/personalities', { method: id ? 'PUT' : 'POST', body: fields });
    resetPersonalityForm();
    showNote(personalityNote, `${personality.name} was saved.`, false);
    await loadPersonalities();
  } catch (err) {
    showNote(personalityNote, err.message, true);
  }
});
$('#personality-cancel').addEventListener('click', resetPersonalityForm);

// Upkeep

const upkeepForm = $('#upkeep-form');
const upkeepNote = $('#upkeep-note');
const UPKEEP_TONES = { replaced: 'ok', finished: 'ok', filed: 'ok', 'gave-up': 'bad', problem: 'bad', misfiled: 'bad' };

function showUpkeep(state) {
  upkeepForm.elements.enabled.checked = state.enabled;
  upkeepForm.elements.stuckHours.value = state.stuckHours;
  upkeepForm.elements.fixMatches.checked = state.fixMatches;
  const watching = state.watching === 1 ? '1 unfinished download' : `${state.watching} unfinished downloads`;
  $('#upkeep-summary').textContent = `Watching ${watching}; ${state.stuck} stuck right now.`;
  $('#upkeep-empty').hidden = state.log.length > 0;
  $('#upkeep-log').replaceChildren(
    ...state.log.map((entry) =>
      h(
        'li',
        { class: UPKEEP_TONES[entry.action] ?? '' },
        h('span', {}, entry.detail),
        h('span', { class: 'muted small' }, `${new Date(entry.at).toLocaleString()}${entry.username ? ` · for ${entry.username}` : ''}`),
      ),
    ),
  );
}

async function loadUpkeep() {
  try {
    showUpkeep(await api('/api/admin/upkeep'));
  } catch (err) {
    showNote(upkeepNote, err.message, true);
  }
}

upkeepForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const body = { enabled: upkeepForm.elements.enabled.checked, stuckHours: Number(upkeepForm.elements.stuckHours.value), fixMatches: upkeepForm.elements.fixMatches.checked };
    showUpkeep(await api('/api/admin/upkeep', { method: 'PUT', body }));
    showNote(upkeepNote, 'Saved.', false);
  } catch (err) {
    showNote(upkeepNote, err.message, true);
  }
});

$('#upkeep-run').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  showNote(upkeepNote, 'Checking…', false);
  try {
    const state = await api('/api/admin/upkeep/run', { method: 'POST' });
    showUpkeep(state);
    const { result } = state;
    const message = result.skipped
      ? 'A check is already running.'
      : `Checked: ${result.stuck} stuck, ${result.replaced} replaced${result.stuck > result.replaced ? '. The rest are explained below.' : '.'}`;
    showNote(upkeepNote, message, false);
  } catch (err) {
    showNote(upkeepNote, err.message, true);
  } finally {
    button.disabled = false;
  }
});

// People

function userRow(user) {
  const note = $('#user-note');
  const actions = h('div', { class: 'row-actions' });

  function showButtons() {
    const buttons = [h('button', { type: 'button', onclick: showReset }, 'Reset password')];
    // You cannot remove yourself, so the button is not offered on your own row.
    if (user.id !== me.id) buttons.push(h('button', { type: 'button', class: 'danger', onclick: remove }, 'Remove'));
    actions.replaceChildren(...buttons);
  }

  function showReset() {
    const password = h('input', {
      type: 'password',
      placeholder: 'New password',
      autocomplete: 'new-password',
      'aria-label': `New password for ${user.username}`,
    });
    const save = async () => {
      try {
        await api(`/api/admin/users/${user.id}/password`, { method: 'POST', body: { password: password.value } });
        showNote(note, `Password changed for ${user.username}.`, false);
        showButtons();
      } catch (err) {
        showNote(note, err.message, true);
      }
    };
    actions.replaceChildren(
      password,
      h('button', { type: 'button', class: 'primary', onclick: save }, 'Save'),
      h('button', { type: 'button', onclick: showButtons }, 'Cancel'),
    );
    password.focus();
  }

  async function remove() {
    if (!confirm(`Remove ${user.username}? They will no longer be able to sign in.`)) return;
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      showNote(note, `${user.username} was removed.`, false);
      await loadUsers();
    } catch (err) {
      showNote(note, err.message, true);
    }
  }

  showButtons();
  return h(
    'li',
    { class: 'user-row' },
    h('div', {}, h('strong', {}, user.username), h('span', { class: 'role' }, user.role === 'admin' ? 'Admin' : 'Member')),
    actions,
  );
}

async function loadUsers() {
  try {
    const { users } = await api('/api/admin/users');
    $('#user-list').replaceChildren(...users.map(userRow));
  } catch (err) {
    showNote($('#user-note'), err.message, true);
  }
}

$('#user-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const note = $('#user-note');
  try {
    const { user } = await api('/api/admin/users', {
      method: 'POST',
      body: { username: form.username.value, password: form.password.value, role: form.role.value },
    });
    form.reset();
    showNote(note, `${user.username} can now sign in.`, false);
    await loadUsers();
  } catch (err) {
    showNote(note, err.message, true);
  }
});

// ---- Start ----------------------------------------------------------------

async function start() {
  me = await api('/api/me');
  // The account's own look wins over whatever this browser showed last.
  window.pirickLook.set(me.theme, me.mode);
  $('#me-name').textContent = me.username;
  $('#welcome-title').textContent = `Hi ${me.username}, what would you like to watch?`;
  if (me.role === 'admin') {
    $('#btn-admin').hidden = false;
    $('#dl-all-wrap').hidden = false;
    $('#setup-notice').hidden = !me.setupNeeded;
  }
  const { messages: history } = await api('/api/chat');
  for (const item of history) {
    if (item.type === 'status') addStatus(item.text, item.kind);
    else addBubble(item.type === 'user' ? 'user' : 'assistant', item.text);
  }
  refreshWelcome();
  scrollToEnd();
  await catchUp();
}

start().catch((err) => addStatus(err.message, 'error'));
