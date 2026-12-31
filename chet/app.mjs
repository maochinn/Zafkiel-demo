// UI structure owned by merged Chet demo HTML. This file only wires real USD.
// Invariants: path lives only on the asset; removing a vault drops membership /
// remembered shortcut only. tag ≡ vault. Stage = union of opened source libraries.
const $ = id => document.getElementById(id);
const historyKey = 'zafkiel.chet.prototype.paths.v2';
const maxSources = 12;
const imageExtRe = /\.(svg|png|jpe?g|webp|gif|avif)$/i;
const selected = new Set();
// Media URLs this browser could not show. They stay in words until the page reloads.
const failedMedia = new Set();
// Videos that play here with sound only: the browser reports no error, just a picture of width 0.
const soundOnly = new Set();
// The one record per vault (name, members, flags) that every visible vault count reads. Only
// backend answers write it, so the latest answer is what the sidebar, picker and summary show.
const vaultInfo = new Map();
let token, samples, syntheticMode = false, prototypeMode = true, busy = false, stage = null, collection = null, sourceView = null, vaultView = null;
let requestId = 0, pendingRoute = false, pendingFocus = false, savedSyntheticRoot = '';
let paths = [], discoveredVaults = [], knownSources = [], recent = [], removedPaths = [], destination = '';
let prefetchedCollection = null;
// Set only by a backend that models Lightboxes (the demo today), from its latest answer:
// {recent: [{path, name, tags, cards}], current: the open Lightbox or null}. Null (the prototype
// server) keeps the opened-vault shell; the Lightbox shell is the "Lightbox mode" section below.
let lightbox = null;

try {
  const saved = JSON.parse(localStorage.getItem(historyKey) || '{}');
  if (Array.isArray(saved.paths)) paths = saved.paths.filter(p => typeof p === 'string').slice(0, maxSources);
  if (Array.isArray(saved.sources)) knownSources = saved.sources.filter(p => typeof p === 'string').slice(0, maxSources);
  if (Array.isArray(saved.recent)) recent = saved.recent.filter(p => typeof p === 'string').slice(0, maxSources);
  if (Array.isArray(saved.removed)) removedPaths = saved.removed.filter(p => typeof p === 'string').slice(0, 64);
  if (Array.isArray(saved.discovered)) {
    discoveredVaults = saved.discovered.filter(p => typeof p === 'string').slice(0, 64);
  }
  paths = paths.filter(p => !removedPaths.some(r => samePath(r, p)));
  discoveredVaults = discoveredVaults.filter(p => !removedPaths.some(r => samePath(r, p)));
  if (typeof saved.destination === 'string') destination = saved.destination;
  if (typeof saved.syntheticRoot === 'string') savedSyntheticRoot = saved.syntheticRoot;
} catch { /* Remembered paths are optional; USD remains authoritative. */ }

function remember() {
  try {
    const payload = {
      paths,
      sources: knownSources,
      recent,
      discovered: discoveredVaults,
      destination: $('destination').value.trim() || destination,
    };
    if (removedPaths.length) payload.removed = removedPaths;
    if (syntheticMode && samples?.root) payload.syntheticRoot = samples.root;
    localStorage.setItem(historyKey, JSON.stringify(payload));
  } catch { /* ignore quota */ }
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function folderName(folder) {
  return folder.split(/[\\/]/).filter(Boolean).pop() || folder;
}

function pathKey(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLocaleLowerCase();
}

function samePath(a, b) {
  return pathKey(a) === pathKey(b);
}

function vaultFolderFromFile(file) {
  const normalized = String(file || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/');
  if (parts.length && ['library.usda', 'vault.usda'].includes(parts.at(-1).toLocaleLowerCase())) parts.pop();
  if (parts.length && parts.at(-1).toLocaleLowerCase() === '.zafkiel') parts.pop();
  return parts.join('/');
}

function vaultNameFromFile(file) {
  const parts = String(file || '').split(/[\\/]/).filter(Boolean);
  if (parts.length && ['library.usda', 'vault.usda'].includes(parts.at(-1).toLocaleLowerCase())) parts.pop();
  if (parts.length && parts.at(-1).toLocaleLowerCase() === '.zafkiel') parts.pop();
  return parts.at(-1) || '';
}

function nameKey(value) {
  return value.trim().toLocaleLowerCase();
}

// answer: {name, members (a count), memberIds, trash, storeMissing}; absent fields keep the last answer's.
// Member ids win over a bare count. A count that disagrees with the kept ids drops them as unknown.
function noteVault(folder, answer) {
  if (!folder) return;
  const prev = vaultInfo.get(pathKey(folder)) || {};
  const ids = Array.isArray(answer.memberIds) ? new Set(answer.memberIds) : null;
  const members = ids ? ids.size : typeof answer.members === 'number' ? answer.members : prev.members ?? null;
  vaultInfo.set(pathKey(folder), {
    name: answer.name || prev.name || folderName(folder),
    members,
    memberIds: ids || (prev.memberIds?.size === members ? prev.memberIds : null),
    trash: answer.trash !== undefined ? Boolean(answer.trash) : Boolean(prev.trash),
    storeMissing: answer.storeMissing !== undefined ? Boolean(answer.storeMissing) : Boolean(prev.storeMissing),
  });
}

function availableVaults() {
  const seen = [];
  const sampleSources = (samples?.sources || []).filter(p => !removedPaths.some(r => samePath(r, p)));
  const bootSources = discoveredVaults.filter(p => !removedPaths.some(r => samePath(r, p)));
  for (const path of [...sampleSources, ...bootSources, ...knownSources, ...recent, ...paths]) {
    if (path && !seen.some(p => samePath(p, path))) seen.push(path);
  }
  return seen.map(path => {
    const info = vaultInfo.get(pathKey(path));
    return {
      path,
      name: info?.name || folderName(path),
      members: info?.members ?? null,
      trash: info?.trash ?? false,
      storeMissing: info?.storeMissing ?? false,
    };
  });
}

function findVaultByName(name) {
  const key = nameKey(name);
  if (!key) return null;
  return availableVaults().find(v => nameKey(v.name) === key) || null;
}

function knownVaultNames() {
  const names = new Set((stage?.sources || []).map(s => s.name));
  for (const vault of availableVaults()) names.add(vault.name);
  return [...names].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
}

function membershipNames(asset) {
  const names = [];
  const seen = new Set();
  const add = value => {
    if (!value) return;
    const key = nameKey(value);
    if (!key || seen.has(key)) return;
    seen.add(key);
    names.push(value);
  };
  const vaults = availableVaults();
  const recentKeys = new Set(recent.map(pathKey));
  const nonRecentVaults = vaults.filter(v => !recentKeys.has(pathKey(v.path)));
  const recentVaults = vaults.filter(v => recentKeys.has(pathKey(v.path)));

  for (const vault of nonRecentVaults) {
    if (vaultInfo.get(pathKey(vault.path))?.memberIds?.has(asset.id)) {
      add(vault.name);
      continue;
    }
    if ((asset.sources || []).some(origin => samePath(vaultFolderFromFile(origin), vault.path))) {
      add(vault.name);
    }
  }
  for (const origin of asset.sources || []) {
    const originFolder = vaultFolderFromFile(origin);
    if (removedPaths.some(p => samePath(p, originFolder))) continue;
    if (recentVaults.some(v => samePath(v.path, originFolder))) continue;
    const known = vaults.find(v => samePath(v.path, originFolder));
    if (known) {
      add(known.name);
      continue;
    }
    const matched = (stage?.sources || []).find(
      source => samePath(origin, source.file) || samePath(origin, source.path),
    );
    add(matched?.name || vaultInfo.get(pathKey(originFolder))?.name || vaultNameFromFile(origin));
  }
  for (const vault of recentVaults) {
    if (vaultInfo.get(pathKey(vault.path))?.memberIds?.has(asset.id)) {
      add(vault.name);
      continue;
    }
    if ((asset.sources || []).some(origin => samePath(vaultFolderFromFile(origin), vault.path))) {
      add(vault.name);
    }
  }
  if (collection && (collection.assets || []).some(a => a.id === asset.id)) {
    add(collection.name);
  }
  if (vaultView && (vaultView.assets || []).some(a => a.id === asset.id)) {
    add(vaultView.name);
  }
  return names;
}

// Said for as long as changes are not kept, which only a backend that saves in the browser tells.
function noteUnsaved({unsaved = ''}) {
  if ($('not-kept').textContent !== unsaved) $('not-kept').textContent = unsaved;
}
// `wanted`: whether what the answer says of the open Lightbox is still to be taken when it comes.
async function post(action, data, {wanted = () => true} = {}) {
  if (lightbox?.paged && /^lightbox\//.test(action)) data = {...data, view: wantedView()};
  const response = await fetch('/api/chet/' + action, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-Zafkiel-Token': token},
    body: JSON.stringify(data),
  });
  const result = await response.json();
  noteUnsaved(result);
  if (!response.ok) throw Object.assign(Error(result.error || '操作未完成'), {code: result.code});
  // A Lightbox backend sends the open Lightbox with every answer; keeping it here means no handler can drop it.
  if (!wanted()) return null;
  noteLightbox(result);
  return result;
}

// The Stage answer is also the newest word on each opened vault.
async function readStage(sources) {
  const result = await post('stage', {sources});
  for (const s of result.sources || []) noteVault(s.path, s);
  return result;
}

function setBusy(value) {
  busy = value;
  for (const input of document.querySelectorAll('input,textarea,button')) input.disabled = value || input.dataset.unavailable === 'true';
  updateControls();
}

function updateOpenButton() {
  const checked = [...$('vault-picker').querySelectorAll('input:checked')].length;
  $('open-submit').disabled = busy || !token || checked === 0 || checked > maxSources;
}

function updateControls() {
  updateOpenButton();
  $('existing-submit').disabled = busy || !token || !$('existing-path').value.trim();
  $('clear-selection').disabled = busy || selected.size === 0;
  $('selection-count').textContent = `已選 ${selected.size} 筆`;
  const name = $('vault-input').value.trim();
  const parent = $('destination').value.trim() || destination;
  const existingTarget = findVaultByName(name);
  const canSubmit = !busy && !!stage && collection === null && sourceView === null && vaultView === null
    && selected.size > 0 && !!name && (Boolean(existingTarget) || Boolean(parent));
  $('add-vault').disabled = !canSubmit;
  $('destination-preview').textContent = !existingTarget && name && parent && !$('destination-wrap').hidden
    ? `將建立：${parent.replace(/[\\/]$/, '')}/${name}`
    : '';
  $('vault-error').textContent = stage && !collection && !sourceView && !vaultView && selected.size === 0 && name
    ? '先勾選要加入庫的資產。'
    : '';
  $('vault-input').setAttribute('aria-invalid', String(Boolean($('vault-error').textContent)));
  $('new-lightbox-submit').disabled = busy || !token || !$('new-lightbox-name').value.trim();
  $('reset').hidden = !syntheticMode;
  $('reset').disabled = busy || !syntheticMode || !token;
  for (const checkbox of document.querySelectorAll('.asset-select')) {
    checkbox.disabled = busy || checkbox.dataset.unavailable === 'true';
  }
  updateComposerUi();
}

function renderPicker(checkedOverride = null) {
  if (lightbox) return renderLightboxPicker();
  const vaults = availableVaults().slice().sort((a, b) => (Number(Boolean(a.trash)) - Number(Boolean(b.trash))) || a.name.localeCompare(b.name, 'zh-Hant'));
  if (!vaults.length) {
    const empty = el('p', 'hint', prototypeMode
      ? '尚無已加入的來源庫。請用下方「以路徑加入來源庫或開啟已保存庫」，或啟動 --synthetic。'
      : '尚無已加入的資產庫。請用下方「以路徑加入來源庫或開啟已保存庫」輸入資產庫資料夾路徑。');
    $('vault-picker').replaceChildren(empty);
    updateOpenButton();
    return;
  }
  const checkedList = checkedOverride ? [...checkedOverride] : paths;
  $('vault-picker').replaceChildren(...vaults.map(vault => {
    const label = el('label', 'vault-choice');
    if (vault.trash) label.dataset.trash = 'true';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'vault';
    input.value = vault.path;
    input.checked = checkedList.some(p => samePath(p, vault.path));
    const body = el('span');
    const roleText = vault.trash
      ? (vault.members != null ? `成員 ${vault.members} 筆 · 垃圾桶（中性 tag）` : '垃圾桶（中性 tag）')
      : vault.storeMissing
        ? (vault.members != null ? `成員 ${vault.members} 筆 · 找不到資產倉` : '找不到資產倉')
        : (vault.members != null ? `成員 ${vault.members} 筆 · 平等資產庫（tag）` : '平等資產庫（tag）');
    body.append(
      el('strong', '', vault.name),
      el('small', '', roleText),
      el('small', 'vault-size', '路徑在資產上，不在庫上'),
    );
    label.append(input, body);
    return label;
  }));
  updateOpenButton();
}

function registerSource(folder) {
  removedPaths = removedPaths.filter(p => !samePath(p, folder));
  const existingInputs = [...$('vault-picker').querySelectorAll('input[type=checkbox]')];
  const checked = new Set(
    existingInputs.length
      ? existingInputs.filter(i => i.checked).map(i => i.value)
      : paths,
  );
  if (!knownSources.some(p => samePath(p, folder))) {
    knownSources = [...knownSources, folder].slice(-maxSources);
  }
  const canonical = availableVaults().find(v => samePath(v.path, folder))?.path || folder;
  if (![...checked].some(p => samePath(p, canonical)) && checked.size < maxSources) {
    checked.add(canonical);
  }
  remember();
  renderPicker(checked);
  renderNav();
  updateControls();
}

function activeOpenedPaths() {
  if (stage?.sources) return stage.sources.map(s => s.path);
  return paths.filter(p => p && !removedPaths.some(r => samePath(r, p)));
}

function openedVaultNames() {
  if (stage?.sources) return new Set(stage.sources.map(s => nameKey(s.name)));
  const vaults = availableVaults();
  const names = new Set();
  for (const folder of activeOpenedPaths()) {
    const vault = vaults.find(v => samePath(v.path, folder));
    names.add(nameKey(vault?.name || folderName(folder)));
  }
  return names;
}

function renderNav() {
  if (lightbox) return renderLightboxNav();
  const items = [];
  const seenPaths = new Set();
  const stageSources = stage?.sources || [];
  const openedPaths = activeOpenedPaths();
  for (const [index, source] of stageSources.entries()) {
    seenPaths.add(pathKey(source.path));
    const isRecent = recent.some(p => samePath(p, source.path));
    items.push({
      name: source.name,
      href: isRecent ? '#/library/' + encodeURIComponent(source.path) : `#/source/${index}`,
      count: vaultInfo.get(pathKey(source.path))?.members ?? null,
      active: Boolean(
        (sourceView && samePath(sourceView.file, source.file))
        || (collection && samePath(collection.path, source.path))
        || (vaultView && samePath(vaultView.path, source.path))
      ),
      opened: true,
      trash: Boolean(source.trash),
    });
  }
  for (const vault of availableVaults()) {
    if (seenPaths.has(pathKey(vault.path))) continue;
    seenPaths.add(pathKey(vault.path));
    const isRecent = recent.some(p => samePath(p, vault.path));
    const opened = !stage && openedPaths.some(p => samePath(p, vault.path));
    const pathIndex = opened ? paths.findIndex(p => samePath(p, vault.path)) : -1;
    items.push({
      name: vault.name,
      href: isRecent
        ? '#/library/' + encodeURIComponent(vault.path)
        : pathIndex >= 0
          ? `#/source/${pathIndex}`
          : '#/vault/' + encodeURIComponent(vault.path),
      count: vault.members,
      active: Boolean(
        (collection && samePath(collection.path, vault.path))
        || (vaultView && samePath(vaultView.path, vault.path))
      ),
      opened,
      trash: Boolean(vault.trash),
    });
  }
  items.sort((a, b) => (Number(Boolean(a.trash)) - Number(Boolean(b.trash))) || a.name.localeCompare(b.name, 'zh-Hant'));
  const links = items.map(item => {
    const link = el('a', item.opened ? 'opened' : '', item.name);
    link.href = item.href;
    if (item.count != null) link.append(el('span', '', `${item.count} 筆`));
    if (item.active) link.setAttribute('aria-current', 'page');
    if (item.trash) link.dataset.trash = 'true';
    if (item.opened) link.title = item.trash ? '垃圾桶 · 已開進 Stage' : '已開進 Stage';
    else if (item.trash) link.title = '垃圾桶（中性資產庫）';
    return link;
  });
  $('vault-links').replaceChildren(...links);
  $('vault-count').textContent = String(links.length);
  $('opened-count').textContent = String(items.filter(item => item.opened).length);
  $('add-vault-form').hidden = !$('entry-page').hidden;
  $('vault-suggestions').replaceChildren(...knownVaultNames().map(name => {
    const option = el('option');
    option.value = name;
    return option;
  }));
  $('home-link').removeAttribute('aria-current');
  if (stage && !collection && !sourceView && !vaultView && location.hash === '#/home') {
    $('home-link').setAttribute('aria-current', 'page');
  }
}

function firstImageMaterial(asset) {
  return asset.materials?.[asset.coverIndex] || (asset.materials || []).find(m => lightbox
    ? m?.kind === 'image' && (m.url || m.locator) : m?.locator && imageExtRe.test(m.locator)) || null;
}

function fallbackArt() {
  return el('div', 'card-art card-art-fallback', '目前無法讀取這份素材');
}

function materialUrl(asset, material) {
  // Only a picture nobody looked at yet is tried without the server having offered it.
  if (lightbox && (material.url || material.kind !== 'image' || material.available !== undefined)) return material.url || '';
  if (!token || typeof material.locator !== 'string' || !material.locator.trim()) return '';
  return `/api/chet/material?asset=${encodeURIComponent(asset.id)}&path=${encodeURIComponent(material.locator)}&token=${encodeURIComponent(token)}`;
}

// Materials with more to show than a name: a video, a folder with its file count, or anything on a drive
// that is not connected. Where the backend sends none of these, cards stay as they were.
// `available` is false for what is not there now (`missing` says whether that is the drive or the file),
// and null for what the server has not looked at yet: see look().
const isFolderListed = m => m.files !== undefined && m.available !== false;
const isWaiting = m => m.available === null;
const hasMedia = m => Boolean(lightbox) && (m.kind === 'video' || m.available === false || isFolderListed(m)
  || (m.kind === 'folder' && m.available !== undefined));

function coverMaterial(asset) {
  return firstImageMaterial(asset) || (asset.materials || []).find(hasMedia) || null;
}

const fileType = m => m.name.split('.').at(-1).toUpperCase();

// Why this material is shown in words instead of as itself; empty while it can still be shown.
function blockedReason(material, url) {
  if (material.available === false) {
    return material.missing !== 'file' ? '硬碟沒接上' : material.kind === 'folder' ? '找不到資料夾' : '找不到檔案';
  }
  if (failedMedia.has(url)) return material.kind === 'video' ? `瀏覽器無法播放 ${fileType(material)}` : '目前無法讀取這份素材';
  // The server looked and offers nothing: a link, say, or a file it may not read.
  return material.available && !url && material.kind !== 'file' && !isFolderListed(material) ? '目前無法讀取這份素材' : '';
}

function blockedHelp({source, url}) {
  const help = isWaiting(source) ? '正在讀取…'
    : source.available === false && source.missing === 'file'
      ? `${blockedReason(source)}。可能搬走了、改了名字，或這個代號現在是另一顆硬碟。`
    : source.available === false ? '存放這份素材的硬碟沒有接上。接上後重新打開這張卡，就能在這裡看。'
    : source.kind === 'video' && failedMedia.has(url) ? `瀏覽器無法播放這個 ${fileType(source)} 檔。請用電腦上的播放器打開。`
    : blockedReason(source, url);
  return source.locator ? `${help}\n位置：${source.locator}` : help;
}

// One material as the shared thumbnail and viewer take it. `source` is the backend's own record, read
// anew each time: a look fills it in, and the pages of a folder arrive one by one.
function mediaItem(owner, index, source, more) {
  return {owner, index, lazy: true, ...more,
    get source() { return source(); },
    get material() { return source(); },
    get url() { return materialUrl(owner, source()); },
    get andMore() { return Boolean(more?.folder?.more); },
    get previewKind() { return isWaiting(source()) || blockedReason(source(), this.url) ? 'file' : source().kind; }};
}

// The pictures and videos in a folder. A server says how many there are (`media`) and sends them by
// pages; one that has not come is blank until the viewer gets there.
// The first takes the folder's own key, so opening the folder's tile, which the viewer itself never
// shows, starts there. Cover and removal act on the card's materials.
const blank = {kind: 'image', name: '', available: null};
const mediaIn = folder => folder.media === undefined ? (folder.items || []).filter(m => m.kind === 'image' || m.kind === 'video') : folder.items;
const mediaCount = folder => folder.media ?? mediaIn(folder).length;
function folderMedia({source: folder, owner, index}, limit = Infinity) {
  const inside = mediaIn(folder);
  return Array.from({length: Math.min(limit, mediaCount(folder))}, (_, at) => mediaItem(owner, index, () => inside[at] || blank,
    {folder, at, key: at ? `${index}/${at}` : String(index), canCover: false, canRemove: false}));
}

// The same video can be on a card, in the opened card and in the viewer; all of them learn what became
// of it. Each thing on the page that shows a material draws itself anew when that material or its URL is
// in `changed`.
const views = new WeakMap();
function redraw(changed) {
  for (const node of document.querySelectorAll('.still, .folder-face, .wall-tile, #asset-media .material-open')) {
    if (node.isConnected) views.get(node)?.(changed);
  }
}

function learned(set, url) {
  set.add(url);
  redraw(new Set([url]));
}

function still(item, onChange = () => {}) {
  const box = el('span', 'still');
  let drawn;
  const draw = () => {
    const {source, url, previewKind} = item, waiting = isWaiting(source);
    const reason = blockedReason(source, url) || (soundOnly.has(url) ? '瀏覽器顯示不出畫面' : '');
    if (drawn === (drawn = [waiting, reason, url].join('\n'))) return;
    if (waiting) return box.replaceChildren(el('span', 'preview-play', source.kind === 'video' ? '▶' : '…'));
    const preview = composerMod.materialThumbnail(document, {...item, previewKind: reason ? 'file' : previewKind});
    box.replaceChildren(preview);
    if (reason) return box.append(el('span', 'still-note', reason));
    if (previewKind === 'video') {
      box.append(el('span', 'preview-play', '▶'));
      preview.addEventListener('loadedmetadata', () => {
        if (!preview.videoWidth) learned(soundOnly, url);
      });
    }
    preview.addEventListener('error', () => void couldNotShow(item, url, preview.error), {once: true});
  };
  views.set(box, changed => {
    if (!changed.has(item.source) && !changed.has(item.url)) return;
    draw();
    onChange();
  });
  draw();
  return box;
}

const fileCount = folder => `${folder.files.toLocaleString('en-US')}${folder.more ? '+' : ''} 個檔案${folder.nested ? '（含子資料夾）' : ''}`;

function folderFace(item, onChange = () => {}) {
  const folder = item.source;
  const face = el('span', 'folder-face');
  const label = el('span', 'folder-label');
  const mark = el('span', 'folder-mark');
  mark.innerHTML = composerMod.icon('folder');
  const count = el('span', 'folder-count');
  const grid = el('span', 'folder-stills'), place = el('small', 'folder-place', folder.locator);
  label.append(mark);
  if (folder.name !== item.owner.title) label.append(el('strong', '', folder.name));
  label.append(count);
  let shown = [];
  const trouble = () => !shown.length ? ''
    : shown.every(s => failedMedia.has(s.url)) ? shown.some(s => s.source.kind === 'video') ? '無法播放' : '無法讀取'
    : shown.every(s => failedMedia.has(s.url) || soundOnly.has(s.url)) ? '顯示不出畫面'
    : shown.every(s => s.source.available === false) ? '找不到' : '';
  const describe = () => {
    const wrong = trouble();
    count.textContent = isWaiting(folder) ? '正在讀取…' : !isFolderListed(folder) ? blockedReason(folder, '')
      : fileCount(folder) + (wrong && ` · ${mediaCount(folder) > shown.length ? `前 ${shown.length} 個` : ['找不到', '無法讀取'].includes(wrong) ? '' : '瀏覽器'}${wrong}`);
    onChange();
  };
  const draw = () => {
    const first = isFolderListed(folder) ? folderMedia(item, 4) : [];
    if (first.length !== shown.length) {
      shown = first;
      grid.replaceChildren(...shown.map(s => still(s, describe)));
    }
    face.replaceChildren(...shown.length ? [grid, label] : [label]);
    if (shown.length) place.remove();
    else label.append(place);
    describe();
  };
  views.set(face, changed => changed.has(folder) && draw());
  draw();
  return face;
}

// ---- What the server knows of the files themselves --------------------------------------------------
// Opening a Lightbox leaves the videos and folders on it unread, `available: null`. The page asks about
// each when it is about to show it, once more when it could not be shown, and about all of a card when
// that is opened, so a drive that is connected later is found then.

// By card and path, what the server last said: a new answer about the same Lightbox does not ask again.
// All of it, and what waits to be asked, is about one opening of one Lightbox.
let looks = new Map(), openingLightbox = false;
// How often the server has sent the whole Lightbox, which says anew which drives are away.
let sent = 0;
// The materials of which the last one said more than that they are unread: that the drive is away, or where
// a picture is. What the page adds from memory is not in here.
let told = new WeakSet();
// The address each file was given another try at, because it had become another file than the one that failed.
const retried = new Map();
// Addresses called unplayable without a try, because the file kept changing. Opening a card tries them.
const untried = new Set();
const lookKey = (asset, material) => asset.id + '\n' + material.locator;
const lookQueue = new Map();
function forgetLooks() {
  const left = [...lookQueue.values()];
  looks = new Map();
  lookQueue.clear();
  failedMedia.clear();
  soundOnly.clear();
  retried.clear();
  untried.clear();
  for (const {told} of left) for (const resolve of told) resolve(null);
}
// Which drives are another volume in the later of two answers, or came or went. The demo says nothing of drives.
const changedDrives = (before = {}, now = {}) => Object.keys(before).filter(start => start in now && now[start] !== before[start]);
// What was seen of the files on these drives says nothing of the ones that are there now.
function forgetDrives(starts) {
  if (!starts.length) return;
  const on = locator => starts.some(start => locator.startsWith(start));
  for (const key of looks.keys()) if (on(key.slice(key.indexOf('\n') + 1))) looks.delete(key);
  // What is being looked at was asked of the drive that was there: the answer is not taken, and it is asked again.
  for (const entry of beingAsked) if (on(entry.material.locator)) entry.again = true;
  for (const urls of [failedMedia, soundOnly, untried]) {
    for (const url of urls) if (on(new URLSearchParams(url.split('?')[1]).get('path') || '')) urls.delete(url);
  }
}
const maxFileLooks = 50, maxFolderLooks = 4, folderPage = 100;
let looking = new Set(), beingAsked = [];  // what the running request asks

// Ask about one material of a card, or one file in a folder on it. `from` asks for a page of a folder's
// files; without it a folder gives its count and first four. Resolves to the server's answer, or to null
// when it is no answer about what is open now.
function look(asset, material, {from, dropped = false} = {}) {
  if (prototypeMode) return Promise.resolve(null);
  const key = [lookKey(asset, material), from].join('\n');
  const entry = lookQueue.get(key) || {asset, material, from, looks, dropped: true, told: []};
  entry.dropped &&= dropped;
  lookQueue.set(key, entry);
  void sendLooks();
  return new Promise(resolve => entry.told.push(resolve));
}

async function sendLooks() {
  if (looking.size) return;
  looking.add('');
  await null;  // what is asked together goes together
  try {
    while (lookQueue.size) {
      const all = [...lookQueue], files = all.filter(([, entry]) => entry.material.kind !== 'folder');
      // A folder can take seconds to list. The files on screen do not wait for it.
      const batch = files.length ? files.slice(0, maxFileLooks) : all.slice(0, maxFolderLooks);
      looking = new Set(batch.map(([key]) => key));
      for (const key of looking) lookQueue.delete(key);
      const entries = beingAsked = batch.map(([, entry]) => Object.assign(entry, {sent, again: false}));
      let answers;
      try {
        answers = (await post('look', {items: entries.map(({asset, material, from}) => ({asset: asset.id, path: material.locator, from}))})).items;
      } catch {
        answers = entries.map(() => ({available: true}));
      }
      const changed = new Set();
      entries.forEach((entry, at) => {
        if (entry.again && entry.looks === looks) {
          const [key] = batch[at], next = lookQueue.get(key);
          if (next) next.told.push(...entry.told);
          else lookQueue.set(key, entry);
          return;
        }
        const answer = isOutdated(entry) ? null : answers[at];
        if (!isOutdated(entry)) learnLook(entry, answer, changed);
        for (const resolve of entry.told) resolve(answer);
      });
      await null;  // who asked because of a failure notes that before the file is drawn again
      redraw(changed);
      refreshViewer();
    }
  } finally { looking = new Set(); beingAsked = []; }
}

// A file can be on a card twice, by itself and in a folder. What is known of it goes to every place that
// the open Lightbox has it in, never to an object that a save has since replaced.
// A card the page holds. The Lightbox's own answer is the newest, and carries the open card; the wall has the rest,
// read by place.
const cardById = id => lightbox.current?.assets.find(a => a.id === id) || wall.cards.get(id)?.card;
// Both can hold it, and a tile is drawn from the wall's.
const copiesOf = id => [lightbox.current?.assets.find(a => a.id === id), wall.cards.get(id)?.card].filter(Boolean);
function apply(assetId, locator, news, changed) {
  for (const material of copiesOf(assetId).flatMap(card => card.materials || [])) {
    for (const each of [material, ...material.items || []]) {
      if (each?.locator === locator) { Object.assign(each, news); changed.add(each); }
    }
  }
}

const onCard = (asset, locator) => cardById(asset.id)?.materials.find(m => m.locator === locator);

// Since this was asked another Lightbox was opened, or a save told of this material.
function isOutdated({asset, material, looks: asked, sent: before}) {
  if (asked !== looks) return true;
  const now = onCard(asset, material.locator);
  return before !== sent && Boolean(now) && told.has(now);
}

function learnLook({asset, material, from, sent: before = sent}, answer, changed) {
  const {locator} = material, key = lookKey(asset, material);
  const nothing = {url: undefined, missing: undefined, files: undefined, more: undefined, nested: undefined, media: undefined, listing: undefined, items: undefined};
  // No answer means that the server does not take it for one of this card's any more.
  const news = {...nothing, ...answer || {available: true}};
  // A drive came or went before the page asked for the drives: what it read while the drive was so is out of date.
  const {drives = {}} = lightbox.current;
  for (const start of Object.keys(drives)) {
    if (locator.startsWith(start) && (answer?.available ? drives[start] === null : news.missing === 'drive' && drives[start])) drives[start] = undefined;
  }
  if (news.items) {
    // The pages of one listing go into one array, which the page's own items keep reading. When the
    // folder has changed, the earlier pages no longer fit.
    const known = looks.get(key), pages = known?.items || [];
    // The grid's short look at a folder came after the opened card's whole one.
    if (from === undefined && known?.items) return;
    from ??= 0;
    const anew = Boolean(known?.items) && known.listing !== news.listing;
    if (anew) pages.length = 0;
    news.items.forEach((item, at) => { pages[from + at] = item; changed.add(item); });
    const {items} = news;
    news.items = pages;
    apply(asset.id, locator, news, changed);
    for (const item of items) {
      const {locator, available, url, mime} = item;
      if (isOutdated({asset, material: {locator}, looks, sent: before})) {
        const direct = onCard(asset, locator);
        Object.assign(item, {available: direct.available ?? true, missing: direct.missing, url: materialUrl(asset, direct)});
        continue;
      }
      const file = {available, missing: undefined, url, ...mime && {mime}};
      apply(asset.id, locator, file, changed);
      looks.set(lookKey(asset, {locator}), file);
    }
    if (anew && from) void look(asset, material, {from: 0});
  } else apply(asset.id, locator, news, changed);
  if (answer) looks.set(key, news);
  else looks.delete(key);
  if (news.missing !== 'drive') return;
  for (const folder of cardById(asset.id)?.materials || []) {
    if (folder.items?.some(item => item.locator === locator)) learnLook({asset, material: folder}, answer, changed);
  }
}

let nearScreen;
const nearby = new WeakMap();
function lookWhenNear(node, {owner, source}) {
  if (!isWaiting(source)) return;
  if (!window.IntersectionObserver) return void look(owner, source);
  nearScreen ??= new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      const {owner, source} = nearby.get(target), key = lookKey(owner, source) + '\n';
      if (!isWaiting(source)) nearScreen.unobserve(target);
      else if (isIntersecting) void look(owner, source, {dropped: true});
      else if (lookQueue.get(key)?.dropped) lookQueue.delete(key);  // scrolled past before it was asked
    }
  }, {rootMargin: '200px'});
  nearby.set(node, {owner, source});
  nearScreen.observe(node);
}

function lookAtCard(asset) {
  for (const material of asset.materials) {
    // A picture the server offered from the start, or any material of the demo.
    if (material.available === undefined && !failedMedia.has(material.url)) continue;
    if (material.kind === 'folder') {
      void look(asset, material, {from: 0});
      // The other pages come only when the viewer gets there. What could not be shown on them leaves its
      // place empty, so its page is asked for again then.
      material.items?.forEach((item, at) => {
        if (at >= folderPage && (!item.url || failedMedia.has(item.url))) delete material.items[at];
      });
    } else if (!material.url || failedMedia.has(material.url)) void look(asset, material);
  }
  const again = new Set(untried);
  untried.clear();
  for (const url of again) failedMedia.delete(url);
  redraw(again);
}

// The browser says only that it failed. Ask whether the file can still be read: if so, this is a format
// it cannot show, unless the reading itself broke off.
// `shown` is the address that failed. The item may stand for another file by now.
async function couldNotShow({owner, source, url}, shown, error) {
  if (url !== shown) return;
  if (prototypeMode) return learned(failedMedia, url);  // no server to ask
  const changed = new Set(), key = lookKey(owner, source), tell = news => {
    apply(owner.id, source.locator, news, changed);
    redraw(changed);
  };
  tell({available: null});
  const answer = await look(owner, source);
  if (!answer?.url) return;
  changed.add(url);
  if (error?.code === 2) return tell({url: undefined}), refreshViewer();
  // Another file is there than the one that failed. It gets a try of its own, but what comes after that
  // one does not: a file that is still being written is another one each time.
  if (answer.url !== url && retried.get(key) !== url) retried.set(key, answer.url);
  else {
    for (const failed of [url, answer.url]) failedMedia.add(failed);
    if (answer.url !== url) untried.add(answer.url);
  }
  tell({});
  refreshViewer();
}

// What the viewer shows now, the material it had then, and how it looked when it was last drawn.
let viewing = null;
// `gallery` is what the viewer goes through. A place there is a material of the card, which can be a folder
// that cannot be listed, or the file `at` a position in a folder. All else is read from it anew each time.
const appearance = item => {
  const gallery = readerGallery(currentCard()).filter(inViewer);
  return [item.previewKind, item.url, blockedHelp(item), gallery.map(({index, at}) => `${index}/${at ?? ''}`), gallery.some(each => each.andMore)].join('\n');
};

function refreshViewer() {
  if (!viewing || !reader.lightbox.active) return;
  const now = appearance(viewing.item);
  if (now === viewing.drawn) return;
  viewing.drawn = now;
  reader.lightbox.update(readerGallery(currentCard()));
}

// The viewer calls this for each item it goes to, and for the one it is on when its list is a new one.
function showInViewer(item) {
  const {owner, source, folder, at} = item, before = viewing;
  viewing = {item, source, drawn: appearance(item)};
  if (source !== blank && before?.source === source) return;
  if (folder?.media !== undefined) {
    const unread = [at, (at + 1) % folder.media, (at || folder.media) - 1].find(n => !folder.items[n]);
    const from = unread - unread % folderPage;
    if (unread !== undefined && !looking.has(lookKey(owner, folder) + '\n' + from)) void look(owner, folder, {from});
  }
  if (source !== blank && source.available !== undefined && !source.url) void look(owner, source, source.kind === 'folder' ? {from: 0} : {});
}

function cardArt(asset, material = coverMaterial(asset)) {
  if (!material || !token) return fallbackArt();
  if (hasMedia(material)) {
    const item = mediaItem(asset, asset.materials.indexOf(material), () => material);
    const art = material.kind === 'folder' ? folderFace(item) : still(item);
    art.classList.add('card-art');
    lookWhenNear(art, item);
    return art;
  }
  const url = materialUrl(asset, material);
  if (!url) return fallbackArt();
  const img = el('img', 'card-art');
  img.setAttribute('loading', 'lazy');
  img.decoding = 'async';
  img.alt = '';
  // The demo backend hands a ready display URL; real servers stream the file through /material.
  img.src = url;
  img.addEventListener('error', () => {
    img.replaceWith(fallbackArt());
  }, {once: true});
  return img;
}

function scopedAssets() {
  const items = collection?.assets || vaultView?.assets || (sourceView ? stage.assets.filter(a => a.sources.includes(sourceView.file)) : stage?.assets || []);
  return items.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function selectedMemberIds() {
  return scopedAssets().filter(a => selected.has(a.id)).map(a => a.id);
}

function renderCards() {
  if (lightbox) return renderLightboxCards();
  const query = $('search').value.trim().toLocaleLowerCase();
  const all = scopedAssets();
  const assets = all.filter(a => {
    if (!query) return true;
    const names = membershipNames(a);
    if (!prototypeMode) return names.some(name => name.toLocaleLowerCase().includes(query));
    return `${a.title} ${names.join(' ')}`.toLocaleLowerCase().includes(query);
  });
  $('asset-count').textContent = query
    ? `顯示 ${assets.length} / ${all.length} 筆資產`
    : `${all.length} 筆資產${!collection && !sourceView && !vaultView && stage ? ` · ${stage.sources.length} 個開啟庫` : ''}`;
  $('empty-results').hidden = assets.length > 0;
  $('assets').replaceChildren(...assets.map(asset => {
    const card = el('article', `asset-card${selected.has(asset.id) ? ' selected' : ''}`);
    card.dataset.assetId = asset.id;
    if (asset.archived) card.dataset.archived = 'true';
    card.append(cardArt(asset));
    if (!collection && !sourceView && !vaultView) {
      const input = el('input', 'asset-select');
      input.type = 'checkbox';
      input.checked = selected.has(asset.id);
      input.dataset.unavailable = String(asset.issues.length > 0);
      input.disabled = busy || asset.issues.length > 0;
      input.setAttribute('aria-label', `選取 ${asset.title || asset.id}`);
      input.onchange = () => {
        input.checked ? selected.add(asset.id) : selected.delete(asset.id);
        card.classList.toggle('selected', input.checked);
        updateControls();
      };
      card.append(input);
    }
    const storeNotFound = asset.issues.some(i => i.code === 'STORE_NOT_FOUND');
    const body = el('div', 'card-content');
    const fallback = storeNotFound ? '找不到資產（資產倉失聯）' : asset.issues.length ? '來源無法讀取'
      : plainBodyLine(asset.body || '').slice(0, 20) || '未命名';
    body.append(el('h2', '', asset.title || fallback));
    body.append(el('p', 'card-caption', asset.body || ''));
    const chips = el('div', 'chips');
    const memberships = membershipNames(asset);
    for (const name of memberships) chips.append(el('span', 'chip', name));
    body.append(chips);
    const baseBadge = memberships.length > 1 ? `屬於 ${memberships.length} 個庫 · 原檔一份` : `屬於：${memberships[0] || '無'}`;
    body.append(el(
      'p',
      `source-badge${memberships.length > 1 ? ' shared' : ''}`,
      asset.archived ? `${baseBadge} · 已封存` : baseBadge,
    ));
    if (asset.issues.length) {
      body.append(el('p', 'asset-issue', storeNotFound
        ? '找不到資產倉（資產倉可能已搬移）；已保留成員名單，未刪除。'
        : '來源失聯或組合不完整：' + [...new Set(asset.issues.map(i => i.code))].join('、')));
    }
    const details = el('details', 'asset-details');
    details.append(el('summary', '', '資產身分與位置'));
    const list = el('dl');
    const openedSet = openedVaultNames();
    const openedNames = memberships.filter(name => openedSet.has(nameKey(name))).join('、') || '無';
    const rows = [
      ['資產 ID', asset.id],
      ['Prim path', asset.primPath],
      ...(asset.materials.length
        ? asset.materials.map(m => ['原檔位置（在資產上）', m.locator || '無法定位'])
        : [['原檔位置（在資產上）', '無']]),
      ['所屬資產庫', memberships.join('、') || '無'],
      ['其中已開進 Stage', openedNames],
      ...(asset.archived ? [['封存狀態', '已封存（.usdc）']] : []),
      ...(asset.body ? [['完整說明', asset.body]] : []),
    ];
    for (const [name, value] of rows) list.append(el('dt', '', name), el('dd', '', value));
    details.append(list);
    body.append(details);
    card.append(body);
    card.tabIndex = 0;
    const show = async event => {
      if (busy || event.target.closest('input,button,details,a')) return;
      if (!captureComposer) await initLightboxComposer();
      openReader(asset.id,card);
    };
    card.addEventListener('click',show);
    card.addEventListener('keydown',event=>{if(event.key==='Enter')void show(event);});
    return card;
  }));
}

function renderWorkspace(focus = false) {
  const activeVault = collection || sourceView || vaultView;
  $('entry-page').hidden = true;
  $('workspace-page').hidden = false;
  $('view-title').textContent = activeVault?.name || '首頁';
  $('view-kind').textContent = activeVault ? '資產庫' : '多庫 STAGE · 總覽';
  $('view-description').textContent = activeVault
    ? activeVault.trash
      ? `「${activeVault.name}」是中性資產庫（tag）。最後一個標籤移除時資產會自動進入這裡；原檔仍在資產倉。`
      : `「${activeVault.name}」的成員名單。路徑在資產上；移除此庫只丟名單，不刪資產或原檔。`
    : '已開啟資產庫的成員聯集。勾選資產，用左側加入新建或既有庫名。';
  $('back-stage').hidden = !activeVault;
  $('remove-vault').hidden = !activeVault || Boolean(activeVault.trash);
  const registrations = (stage?.sources || []).reduce((sum, s) => sum + (vaultInfo.get(pathKey(s.path))?.members ?? 0), 0);
  const activeCount = activeVault ? scopedAssets().length : stage.assets.length;
  $('identity-summary').textContent = activeVault
    ? `「${activeVault.name}」有 ${activeCount} 個成員 ID；素材路徑在各資產上。`
    : `${registrations} 筆庫成員列 → ${stage.assets.length} 個資產身分。相同 ID 合併為一張卡；原檔仍一份。`;
  renderNav();
  renderCards();
  updateControls();
  if (focus) $('view-title').focus();
}

async function syncKnownMemberships(revision) {
  const vaultPaths = availableVaults().map(v => v.path);
  if (!vaultPaths.length || !token) return;
  try {
    const response = await post('memberships', {paths: vaultPaths});
    if (revision !== requestId) return;
    for (const entry of response.vaults || []) {
      const folder = entry.requestedPath || entry.path;
      if (entry.missing) {
        vaultInfo.delete(pathKey(folder));
        if (entry.path) vaultInfo.delete(pathKey(entry.path));
        discoveredVaults = discoveredVaults.filter(p => !samePath(p, folder) && !(entry.path && samePath(p, entry.path)));
        continue;
      }
      const canonical = entry.path || folder;
      const answer = {name: entry.name, memberIds: entry.members || [], trash: entry.trash};
      noteVault(folder, answer);
      if (!samePath(canonical, folder)) noteVault(canonical, answer);
    }
    remember();
  } catch {
    // Keep any already-cached memberships if batch lookup fails.
  }
}

async function loadStage(revision, focus = false) {
  if (!paths.length) {
    location.hash = '#/open';
    return;
  }
  stage = await readStage(paths);
  if (revision !== requestId) return;
  await syncKnownMemberships(revision);
  if (revision !== requestId) return;
  collection = null;
  sourceView = null;
  vaultView = null;
  renderWorkspace(focus);
}

async function route(focus = false) {
  if (busy) {
    pendingRoute = true;
    pendingFocus = pendingFocus || focus;
    return;
  }
  const revision = ++requestId;
  selected.clear();
  $('search').value = '';
  $('vault-input').value = '';
  const hash = location.hash || '#/open';
  if (lightbox) return routeLightbox(hash, revision, focus);
  if (openCardId) closeReader({restoreFocus:false});

  if (hash === '#/open') {
    $('entry-page').hidden = false;
    $('workspace-page').hidden = true;
    collection = null;
    sourceView = null;
    vaultView = null;
    renderPicker();
    renderNav();
    updateControls();
    document.title = '開啟資產庫 · Chet — Zafkiel';
    if (focus) $('entry-title').focus();
    return;
  }

  if (hash === '#/home' && !paths.length) {
    location.hash = '#/open';
    return;
  }
  if (!hash.startsWith('#/library/') && !hash.startsWith('#/vault/') && !/^#\/source\/(\d+)$/.test(hash) && hash !== '#/home') {
    location.hash = '#/open';
    return;
  }

  setBusy(true);
  $('status').textContent = '正在讀取…';
  try {
    if (hash.startsWith('#/library/')) {
      let folder = '';
      try { folder = decodeURIComponent(hash.slice('#/library/'.length)); } catch { folder = ''; }
      if (!folder) throw Error('找不到這個資產庫');
      const result = prefetchedCollection && samePath(prefetchedCollection.folder, folder)
        ? prefetchedCollection.result
        : await post('open', {path: folder});
      prefetchedCollection = null;
      if (revision !== requestId) return;
      collection = result;
      sourceView = null;
      vaultView = null;
      const canonicalPath = result.path || folder;
      removedPaths = removedPaths.filter(p => !samePath(p, canonicalPath) && !samePath(p, folder));
      noteVault(canonicalPath, {name: result.name, memberIds: (result.assets || []).map(a => a.id), trash: result.trash, storeMissing: result.storeMissing});
      if (!recent.some(p => samePath(p, canonicalPath))) {
        recent = [...recent, canonicalPath].slice(-maxSources);
      }
      remember();
      await syncKnownMemberships(revision);
      if (revision !== requestId) return;
      renderWorkspace(focus);
    } else if (hash.startsWith('#/vault/')) {
      let folder = '';
      try { folder = decodeURIComponent(hash.slice('#/vault/'.length)); } catch { folder = ''; }
      if (!folder) throw Error('找不到這個資產庫');
      const preview = await readStage([folder]);
      if (revision !== requestId) return;
      const src = preview.sources?.[0];
      if (!src) throw Error('找不到這個資產庫');
      await syncKnownMemberships(revision);
      if (revision !== requestId) return;
      vaultView = {...src, assets: preview.assets || []};
      collection = null;
      sourceView = null;
      renderWorkspace(focus);
    } else if (/^#\/source\/(\d+)$/.test(hash)) {
      if (!paths.length) throw Error('請先套用開啟狀態');
      stage = await readStage(paths);
      if (revision !== requestId) return;
      await syncKnownMemberships(revision);
      if (revision !== requestId) return;
      sourceView = stage.sources[Number(hash.slice('#/source/'.length))];
      if (!sourceView) throw Error('找不到這個資產庫');
      collection = null;
      vaultView = null;
      renderWorkspace(focus);
    } else if (hash === '#/home') {
      await loadStage(revision, focus);
    }
    const activeMissingStore = Boolean((collection || sourceView || vaultView)?.storeMissing || (!collection && !sourceView && !vaultView && stage?.storeMissing));
    $('status').textContent = activeMissingStore ? '找不到資產倉（資產倉可能已搬移）；成員名單已保留，未刪除。' : '';
    document.title = `${(collection || sourceView || vaultView)?.name || '首頁'} · Chet — Zafkiel`;
  } catch (error) {
    prefetchedCollection = null;
    if (!hash.startsWith('#/vault/')) stage = null;
    collection = null;
    sourceView = null;
    vaultView = null;
    $('entry-page').hidden = false;
    $('workspace-page').hidden = true;
    if (hash.startsWith('#/library/') && error.code === 'NOT_CLASSIFICATION') {
      let folder = '';
      try { folder = decodeURIComponent(hash.slice('#/library/'.length)); } catch { folder = ''; }
      if (folder) {
        registerSource(folder);
        $('status').textContent = `已將來源庫「${folderName(folder)}」加入上方清單；確認勾選後點「套用開啟狀態」。`;
      } else {
        renderPicker();
        renderNav();
        $('status').textContent = error.message;
      }
    } else {
      renderPicker();
      renderNav();
      $('status').textContent = error.message;
    }
  } finally {
    setBusy(false);
    if (pendingRoute) {
      const nextFocus = pendingFocus;
      pendingRoute = false;
      pendingFocus = false;
      void route(nextFocus);
    }
  }
}

// ---- Lightbox mode: only a backend that models Lightboxes (the demo today) reaches this. ----
// Like Obsidian's vault picker, the open page asks which Lightbox to open, and the sidebar lists the
// recent ones. Inside a Lightbox the sidebar lists only its own tags (the Collections it layers) and
// its 待歸類. Chosen tags filter the cards by intersection, and the sidebar keeps only the tags that
// the cards on screen carry.
const lists = {
  '#/archive': {state:'archived', label:'封存', link:'archive-link'},
  '#/trash': {state:'trashed', label:'垃圾桶', link:'trash-link'},
};
let list = null;
let tagFilter = [], unsortedView = false, flash = '';
let selectionAnchor = null, openCardId = null, cardReturnFocus = null;
let captureComposer = null, composerMod = null, composerSaving = false, composerAutoFolderTitle = false;
// tagMenu: null | {mode: 'layer' | 'card' | 'bulk', anchor: HTMLElement, assetId?: string}
let tagMenu = null;

const lightboxWording = [
  ['#home-link span', 'Lightbox 總覽'],
  ['#entry-title', '開啟 Lightbox'],
  ['.entry-panel .intro', 'Lightbox 是一張工作桌：把幾個庫（tag）疊在一起看。選一個最近開過的 Lightbox，或打開別的資料夾、新建一個。'],
  ['.entry-panel legend', '最近開過的 Lightbox'],
  ['#open-form > .hint', '開啟後，左欄只列這個 Lightbox 的 tag 和待歸類；要看別的庫，從左欄「加 tag」疊進來。'],
  ['#open-submit', '開啟 Lightbox'],
  ['.secondary-open:not(#new-lightbox) summary', '打開別的資料夾'],
  ['label[for=existing-path]', 'Lightbox 所在資料夾'],
  ['#existing-submit', '打開'],
  ['#back-stage', '← 回到 Lightbox'],
  ['#vault-help', '勾選卡片，替它們加上 tag（新建或既有的庫）。路徑只在資產上。'],
  ['.identity-note summary', '這些卡如何組成這個 Lightbox？'],
  ['.identity-note p:last-child', '點開卡片可看 ID、prim path、原檔路徑（在資產上）與它在這個 Lightbox 的 tag。拿掉 tag 不會刪除庫、資產或原檔。'],
];

// index.html speaks of the opened-vault Stage, which the prototype still uses.
function useLightboxWording() {
  for (const [selector, text] of lightboxWording) document.querySelector(selector).textContent = text;
  $('existing-path').placeholder = 'Lightbox 所在資料夾（完整路徑）';
  $('vault-picker-link').hidden = true;
  $('lightbox-picker-link').hidden = false;
  document.querySelector('.search-label').hidden = true;
  document.querySelector('.open-hint').hidden = true;
  document.querySelector('.add-library').hidden = true;
  $('add-vault-form').hidden = true;
  $('new-lightbox').hidden = false;
  for (const details of document.querySelectorAll('.secondary-open')) details.open = true;
}

// Reading page by page (a backend that says `paged`). An answer then holds the first cards of what is on
// screen, `page` counts the rest, and `lightbox/more` brings the next ones. The page asks with wantedView().
const pageSize = 100;
let cardCount = pageSize;      // how many cards the page holds, so that a change leaves them there
let everything = false;        // 顯示全部: home also lists the cards none of whose files can be seen
let keptCard = null;
let loadingMore = false, moreFailed = false;
const paging = () => lightbox?.current?.page;
// The backend picks the cards with the chosen tags, unless the page holds all of home and picks them itself.
const pickedThere = () => Boolean(paging()) && !paging().all;
const wantedView = () => ({tags: tagFilter, unsorted: unsortedView, state: list?.state || 'active',
  everything, count: cardCount, keep: openCardId || keptCard || undefined});
const inSight = asset => !asset.materials.length || asset.materials.some(m => m.available !== false);

// Another choice of tags or cards: read its first page. When that fails, the choice stays what the page shows.
let failedView;
// 重試 is for the choice that failed, not for a newer one.
function forgetFailedView() {
  if (!failedView || retry.onclick !== failedView.action) return;
  retry.hidden = true;
  if ($('status').textContent === failedView.message) $('status').textContent = '';
  failedView = null;
}

async function changeView(next) {
  const before = {tagFilter, everything, cardCount};
  const choose = choice => { ({tagFilter, everything, cardCount} = choice); };
  choose({...before, cardCount: pageSize, ...next});
  forgetFailedView();
  setBusy(true);
  let failure = '';
  try {
    await post('lightbox/view', {lightbox: lightbox.current.path});
  } catch (error) {
    failure = error.message;
    choose(before);
  }
  setBusy(false);
  renderLightboxWorkspace();
  if (failure) {
    offerRetry(failure, () => changeView(next), () => !onWall());
    failedView = {action: retry.onclick, message: failure};
  }
  runPendingRoute();
}

async function loadMore() {
  const current = lightbox?.current, page = paging();
  if (busy || loadingMore || !page || page.loaded >= page.total || onWall()) return;
  loadingMore = true;
  moreFailed = false;
  renderPaging();
  let more;
  try {
    ({more} = await post('lightbox/more', {lightbox: current.path, from: page.loaded}));
  } catch { moreFailed = lightbox.current === current; }
  loadingMore = false;
  // A change or another view came first; its answer does not have these cards.
  if (lightbox.current !== current || busy) return renderPaging();
  if (more) {
    const known = new Map(current.assets.map(asset => [asset.id, asset]));
    const added = more.assets.map(asset => known.get(asset.id) || asset), ids = new Set(added.map(asset => asset.id));
    current.assets = [...current.assets.filter(asset => !ids.has(asset.id)), ...added];
    for (const [at, tag] of current.tags.entries()) for (const id of more.tags[at].members) tag.members.add(id);
    for (const id of more.unsorted) current.unsorted.add(id);
    current.page = {...more.page, extra: ids.has(page.extra) ? undefined : page.extra};
    cardCount = Math.max(pageSize, more.page.loaded);
    renderCardSummary();
    $('assets').append(...visibleCards().filter(asset => ids.has(asset.id)).map(lightboxCard));
  }
  renderPaging();
}

let nearEnd;
function renderPaging() {
  const page = paging(), home = !list && !unsortedView;
  document.querySelector('.layout').classList.toggle('paged', Boolean(page));
  $('show-all-choice').hidden = !page || !home || !page.hidden;
  $('show-all').checked = everything;
  if (page) $('show-all-count').textContent = `（有 ${page.hidden} 筆的素材現在看不到）`;
  const left = page ? page.total - page.loaded : 0, button = $('load-more-button');
  $('load-more').hidden = !left;
  button.disabled = busy || loadingMore;
  button.textContent = loadingMore ? '正在載入…' : `${moreFailed ? '沒有載入成功，再試一次：' : ''}再載入 ${Math.min(left, pageSize)} 筆（還有 ${left} 筆）`;
  nearEnd?.disconnect();
  if (!left || loadingMore || moreFailed || !window.IntersectionObserver) return;
  nearEnd ??= new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) void loadMore(); }, {rootMargin: '800px'});
  nearEnd.observe($('load-more'));
}

function noteLightbox(result) {
  if (!result?.lightbox) return;
  const {recent: boxes, current} = result.lightbox;
  // A copy of a Lightbox has the same cards. What was seen for one is not taken for the other.
  if (openingLightbox || current?.path !== lightbox?.current?.path) forgetLooks();
  else forgetDrives(changedDrives(lightbox?.current?.drives, current?.drives));
  if (current?.page) {
    cardCount = Math.max(pageSize, current.page.loaded);
    moreFailed = false;
  } else if (current) {
    const active = new Set(current.assets.filter(a => a.state === 'active').map(a => a.id));
    current.unsorted = current.unsorted.filter(id => active.has(id));
    for (const tag of current.tags) tag.count = tag.members.filter(id => active.has(id)).length;
    current.activeCount = active.size;
  }
  sent += 1;
  told = new WeakSet();
  lightbox = {
    draftEpoch: result.lightbox.draftEpoch,
    paged: result.lightbox.paged,
    find: result.lightbox.find,
    recent: boxes,
    current: current && {...current, tags: current.tags.map(t => ({...t, members: new Set(t.members)})), unsorted: new Set(current.unsorted)},
  };
  const stillHere = path => lightbox.current?.tags.some(t => t.path === path);
  tagFilter = tagFilter.filter(stillHere);
  wall.tags = wall.tags.filter(stillHere);
  for (const asset of looks.size || looking.size ? lightbox.current?.assets || [] : []) keepLooks(asset);
}

// What a look already told of a material stays known when the card comes anew.
function keepLooks(asset) {
  {
    for (const material of asset.materials) {
      if (material.missing || (material.kind === 'image' && material.url)) told.add(material);
      // The server speaks anew of drives and pictures. It knows no more of the rest than it did.
      const known = looks.get(lookKey(asset, material));
      if (known && (isWaiting(material) && known.missing !== 'drive' || (material.available === undefined && known.available && (known.url || !material.url)))) Object.assign(material, known);
    }
  }
}

const tagAt = path => lightbox.current.tags.find(t => t.path === path);
// Which tags a card carries, and whether it waits in 待歸類. A Lightbox that reads page by page names only the cards
// it sent, so of any other card the row the wall read is the newest the page has.
const inAnswer = id => Boolean(lightbox.current?.assets.some(asset => asset.id === id));
const tagPathsOf = id => inAnswer(id)
  ? lightbox.current.tags.filter(t => t.members.has(id)).map(t => t.path)
  : wall.cards.get(id)?.tags || [];
const tagsOf = asset => tagPathsOf(asset.id).map(tagAt).filter(Boolean);
const isUnsorted = asset => inAnswer(asset.id) ? lightbox.current.unsorted.has(asset.id) : Boolean(wall.cards.get(asset.id)?.unsorted);
const plainBodyLine = body => String(body || '').replace(/^#{1,6}\s+|^>\s+|^[-*+]\s+/gm, '').replace(/[*_`~]/g, '').split(/\r?\n/).find(l => l.trim())?.trim() || '';
const cardLabel = asset => asset.title || plainBodyLine(asset.body).slice(0, 40) || asset.materials?.[0]?.name || '未命名';

// The cards on the page before the search box: 待歸類, or every card that carries all chosen tags.
function lightboxCards() {
  const cards = lightbox.current.assets.filter(asset => asset.state === (list?.state || 'active') && asset.id !== paging()?.extra);
  if (list) return cards;
  if (unsortedView) return cards.filter(isUnsorted);
  const chosen = tagFilter.map(tagAt);
  return cards.filter(asset => (!paging() || everything || inSight(asset)) && chosen.every(tag => tag.members.has(asset.id)));
}

const searchText = () => $('search').value.trim().toLocaleLowerCase();
// The cards of home: lightboxCards() narrowed by the search box. The sidebar counts these same cards.
const visibleCards = (query = searchText()) => lightboxCards()
  .filter(asset => {
    const base = asset.title || asset.body || asset.materials?.[0]?.name || '';
    return `${base} ${tagsOf(asset).map(t => t.name).join(' ')}`.toLocaleLowerCase().includes(query);
  });

// The cards one can act on, in the order they are on the screen.
const visibleCardOrder = () => onWall() ? (wall.line?.ids || []) : visibleCards().map(a => a.id);
const pickedCards = () => visibleCardOrder().filter(id => selected.has(id));
// On the wall a ticked card can be out of sight while its drive is away: it stays ticked, and nothing is done to it.
const pickedCount = () => wall.line ? pickedCards().length : selected.size;

function pruneSelection() {
  const shown = new Set(visibleCardOrder());
  for (const id of [...selected]) if (!shown.has(id)) selected.delete(id);
  if (selectionAnchor && !shown.has(selectionAnchor)) selectionAnchor = null;
}

// The bar of the wall sticks under the selection bar of the header, however high that is: its buttons may wrap to
// another line, and a narrower window wraps them again. Called after anything that changes either.
function placeWallBar() {
  $('wall-bar').style.top = onWall() && stuckHeader() ? `${Math.round(stuckHeader())}px` : '';
}

function syncSelectionUi() {
  const header = document.querySelector('header');
  const picked = pickedCount(), active = Boolean(lightbox?.current) && $('entry-page').hidden && picked > 0;
  const was = onWall() ? barHeight() : 0;
  header.classList.toggle('selecting', active);
  for (const child of header.children) {
    if (child.id === 'selection-bar') child.hidden = !active;
    else child.hidden = active;
  }
  $('selection-title').textContent = active ? `已選取 ${picked} 筆資產` : '';
  // In 垃圾桶 there is one thing to do with what is ticked.
  const trashed = list?.state === 'trashed';
  $('bulk-restore').hidden = !trashed;
  $('bulk-tag').hidden = $('bulk-trash').hidden = trashed;
  // Only now is the selection bar as high as it will be: the bar of the wall goes under all of it.
  placeWallBar();
  // The wall moves only when the tick one has just pressed would go under the bar, by as much as that takes, and
  // never when the bar shrinks. Everything else stays where it is.
  const at = onWall() && wall.line?.total ? wall.line.places.get(wall.ticked) : undefined;
  const under = at >= 0 ? scrolled() - wall.line.tiles[at].top : 0;
  const grew = barHeight() - was;
  if (under > 0 && grew > 0) root.scrollTop = Math.max(0, root.scrollTop - Math.min(under + 6, grew));
  $('assets').classList.toggle('has-selection', active);
  // The selection bar takes a slice off the top of the screen: the wall and its timeline are laid out under it.
  if (onWall() && wall.line) syncWall();
  for (const card of $('assets').querySelectorAll('.asset-card')) {
    const isSel = selected.has(card.dataset.assetId);
    card.classList.toggle('selected', isSel);
    const check = card.querySelector('.card-check');
    if (check) check.setAttribute('aria-pressed', String(isSel));
  }
  followSelection();
  endStaleRetry();
}

// The open menu changes the cards that are ticked in sight now. When there are none it goes, unless a name is being
// written in it: that stays, with nothing to press, until the cards are back.
function followSelection() {
  if (tagMenu?.mode !== 'bulk' || pickedCards().join() === tagMenu.ids) return;
  const inside = $('tag-menu').contains(document.activeElement);
  renderTagMenu();
  if (inside && focusLost()) (tagMenu ? $('tag-menu-input') : onWall() ? barButton() : $('view-title')).focus({preventScroll: true});
}

function clearSelection() {
  selected.clear();
  selectionAnchor = null;
  wall.ticked = null;
  if (tagMenu?.mode === 'bulk') closeTagMenu({restoreFocus: false});
  syncSelectionUi();
}

function applyCardSelection(id, {shift = false, fromCheck = true} = {}) {
  if (list?.state === 'trashed' && !onWall()) return;
  const order = visibleCardOrder();
  const end = order.indexOf(id);
  if (end < 0) return;
  const start = selectionAnchor ? order.indexOf(selectionAnchor) : -1;
  if (shift && start >= 0) {
    const want = fromCheck ? !selected.has(id) : true;
    const [lo, hi] = start <= end ? [start, end] : [end, start];
    for (const key of order.slice(lo, hi + 1)) {
      if (want) selected.add(key);
      else selected.delete(key);
    }
  } else {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    selectionAnchor = id;
  }
  if (!selected.size) selectionAnchor = null;  // the next range starts anew
  wall.ticked = id;
  syncSelectionUi();
}

// A press on a card, by the pointer or by a key. It opens the card; once any card is ticked it ticks this one
// instead, or takes its tick off, until nothing is ticked. A click with Shift, Ctrl or Cmd ticks even the first one.
function pressCard(event, id, card) {
  event.preventDefault();
  if (event.repeat) return;  // a key held down is one press
  const click = event.type === 'click', shift = click && event.shiftKey;
  if (!pickedCount() && !(click && (shift || event.ctrlKey || event.metaKey))) return openReader(id, card);
  applyCardSelection(id, {shift, fromCheck: !shift});
}

function positionTagMenu() {
  if (!tagMenu) return;
  const menu = $('tag-menu');
  const rect = tagMenu.anchor.getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 900;
  const width = menu.offsetWidth || 264;
  const height = menu.offsetHeight || 240;
  const left = Math.max(12, Math.min(rect.left, vw - width - 12));
  let top = rect.bottom + 6;
  if (top + height > vh - 12 && rect.top - height - 6 >= 12) top = rect.top - height - 6;
  top = Math.max(12, Math.min(top, Math.max(12, vh - height - 12)));
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function closeTagMenu({restoreFocus = true} = {}) {
  if (!tagMenu) return;
  const anchor = tagMenu.anchor;
  tagMenu = null;
  anchor?.setAttribute('aria-expanded', 'false');
  $('tag-menu').hidden = true;
  $('tag-menu-input').value = '';
  $('tag-menu-list').replaceChildren();
  if (!restoreFocus) return;
  if (anchor?.isConnected && !anchor.closest('[hidden]')) anchor.focus();
  else if (focusLost()) (onWall() ? barButton() : $('view-title')).focus({preventScroll: true});
}

function openTagMenu(mode, anchor, extra = {}) {
  if (busy || !lightbox?.current || (mode === 'card' && currentCard()?.state === 'trashed')) return;
  if (tagMenu && tagMenu.mode === mode && tagMenu.anchor === anchor && tagMenu.assetId === extra.assetId) {
    closeTagMenu();
    return;
  }
  closeTagMenu({restoreFocus: false});
  tagMenu = {mode, anchor, ...extra};
  anchor.setAttribute('aria-expanded', 'true');
  $('tag-menu').hidden = false;
  $('tag-menu-input').value = '';
  renderTagMenu();
  positionTagMenu();
  $('tag-menu-input').focus();
}

function allLightboxCollections() {
  return [
    ...lightbox.current.tags.map(t => ({...t, layered: true})),
    ...lightbox.current.others.map(c => ({...c, layered: false})),
  ];
}

function describeUntag(asset, result) {
  const prefix = `已從「${result.name}」移除「${cardLabel(asset)}」。`;
  if (result.unsorted.includes(asset.id)) return prefix + '這個 Lightbox 裡它沒有 tag 了，已回到待歸類（不會進垃圾桶）。';
  if (currentCard()?.state === 'archived') return prefix + '這張卡仍在封存。';
  return prefix + '它還有其他 tag，所以不會進待歸類。';
}

function describeTagAdd(result) {
  return (result.created
    ? `已建立 tag「${result.name}」並加入 ${result.added} 筆（未複製原檔）。`
    : result.added > 0 ? `已將 ${result.added} 筆加入「${result.name}」。` : `所選資產已在「${result.name}」中。`)
    + (result.layered ? `「${result.name}」原本不在這個 Lightbox，已一起疊進來。` : '');
}

function describeLayer(result) {
  if (result.created) return `已建立並加上 tag「${result.name}」。`;
  if (result.alreadyLayered) return `「${result.name}」已經在這個 Lightbox 裡。`;
  return `已加 tag「${result.name}」：這個 Lightbox 多了 ${result.added} 張卡。`;
}

async function submitLayerByName(name) {
  closeTagMenu({restoreFocus: false});
  await changeLightbox('lightbox/layer', {name}, describeLayer);
}

async function submitLayerByPath(collectionPath) {
  closeTagMenu({restoreFocus: false});
  await changeLightbox('lightbox/layer', {collection: collectionPath}, describeLayer);
}

async function changeReaderTag(asset, name, path, remove = false) {
  if (busy || composerSaving || asset.state === 'trashed') return false;
  if (editorHome && (name === '垃圾桶' || name === '封存')) {
    await closeComposer();
    if (editorHome) return false;
  }
  if (remove) {
    return changeLightbox('lightbox/untag', {collection:path, members:[asset.id]},
      result => describeUntag(asset, result), {keepSelection:true});
  }
  const payload = path ? {collection:path} : {name};
  return changeLightbox('lightbox/tag', {...payload, members:[asset.id]}, describeTagAdd, {keepSelection:true});
}

function renderTagMenu() {
  if (!tagMenu || !lightbox?.current) {
    closeTagMenu({restoreFocus: false});
    return;
  }
  const current = lightbox.current;
  const input = $('tag-menu-input');
  const raw = input.value.trim();
  const q = raw.toLocaleLowerCase();
  const list = $('tag-menu-list');
  const rows = [];

  if (tagMenu.mode === 'layer') {
    $('tag-menu-title').textContent = '加 tag 到這個 Lightbox';
    input.placeholder = '選擇既有庫或輸入新 tag 名稱';
    const matches = current.others.filter(c => !q || c.name.toLocaleLowerCase().includes(q));
    for (const c of matches) {
      const btn = el('button', 'tag-menu-item', c.name);
      btn.type = 'button';
      btn.disabled = busy;
      btn.append(el('span', 'tag-menu-meta', `${c.members} 筆`));
      btn.addEventListener('click', () => void submitLayerByPath(c.path));
      rows.push(btn);
    }
    const alreadyHere = raw && current.tags.find(t => nameKey(t.name) === nameKey(raw));
    const exactOther = raw && current.others.find(c => nameKey(c.name) === nameKey(raw));
    if (alreadyHere) {
      rows.push(el('p', 'tag-menu-hint', `「${alreadyHere.name}」已在這個 Lightbox 中。`));
    } else if (raw && !exactOther) {
      const create = el('button', 'tag-menu-create', `＋ 建立並加上「${raw}」`);
      create.type = 'button';
      create.disabled = busy;
      create.addEventListener('click', () => void submitLayerByName(raw));
      rows.push(create);
    } else if (!raw && !current.others.length) {
      rows.push(el('p', 'tag-menu-hint', '既有庫都已在這個 Lightbox，可直接輸入新 tag 名稱建立。'));
    }
  } else if (tagMenu.mode === 'card') {
    const asset = tagMenu.assetId === openCardId ? currentCard() : current.assets.find(a => a.id === tagMenu.assetId);
    if (!asset) {
      closeTagMenu({restoreFocus: false});
      return;
    }
    $('tag-menu-title').textContent = '變更標籤';
    input.placeholder = '搜尋或建立新標籤';
    const all = allLightboxCollections();
    const matches = all.filter(c => !q || c.name.toLocaleLowerCase().includes(q));
    for (const item of matches) {
      const has = item.layered && tagPathsOf(asset.id).includes(item.path);
      const label = el('label', 'tag-menu-check');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = has;
      box.disabled = busy;
      box.addEventListener('change', () => {
        void changeReaderTag(asset, item.name, item.path, has);
      });
      label.append(box, el('span', '', item.name));
      if (!item.layered) label.append(el('span', 'tag-menu-meta', '其他庫'));
      rows.push(label);
    }
    const exact = raw && all.find(c => nameKey(c.name) === nameKey(raw));
    if (raw && !exact) {
      const create = el('button', 'tag-menu-create', `＋ 建立「${raw}」`);
      create.type = 'button';
      create.disabled = busy;
      create.addEventListener('click', async () => {
        const saved = await changeReaderTag(asset, raw);
        if (saved && tagMenu?.mode === 'card') {
          $('tag-menu-input').value = '';
          renderTagMenu();
          $('tag-menu-input').focus();
        }
      });
      rows.push(create);
    }
  } else if (tagMenu.mode === 'bulk') {
    const ids = pickedCards();
    const kept = selected.size && (raw || tagMenu.ids === '');
    if (!ids.length && !kept) {
      closeTagMenu({restoreFocus: false});
      return;
    }
    tagMenu.ids = ids.join();
    $('tag-menu-title').textContent = `新增標籤（已選 ${ids.length} 筆）`;
    input.placeholder = '搜尋或建立新標籤';
    const all = allLightboxCollections();
    const matches = ids.length ? all.filter(c => !q || c.name.toLocaleLowerCase().includes(q)) : [];
    for (const item of matches) {
      const hits = item.layered ? ids.filter(id => tagPathsOf(id).includes(item.path)).length : 0;
      const state = hits === 0 ? 'none' : hits === ids.length ? 'all' : 'some';
      const label = el('label', 'tag-menu-check');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = state === 'all';
      box.indeterminate = state === 'some';
      box.setAttribute('aria-checked', state === 'all' ? 'true' : state === 'some' ? 'mixed' : 'false');
      box.disabled = busy;
      box.addEventListener('change', () => {
        if (state === 'all') {
          void changeLightbox('lightbox/untag', {collection: item.path, members: ids}, result => (result.unsorted.length
            ? `已從「${result.name}」移除 ${result.removed} 筆；其中 ${result.unsorted.length} 筆沒有其他 tag，已回到待歸類（不會進垃圾桶）。`
            : `已從「${result.name}」移除 ${result.removed} 筆。`), {keepSelection: true, ofSelection: true});
        } else {
          void changeLightbox('lightbox/tag', {collection: item.path, members: ids}, describeTagAdd, {keepSelection: true, ofSelection: true});
        }
      });
      label.append(box, el('span', '', item.name));
      if (state === 'some') label.append(el('span', 'tag-menu-meta', `${hits}/${ids.length}`));
      else if (!item.layered) label.append(el('span', 'tag-menu-meta', '其他庫'));
      rows.push(label);
    }
    const exact = raw && all.find(c => nameKey(c.name) === nameKey(raw));
    if (ids.length && raw && !exact) {
      const create = el('button', 'tag-menu-create', `＋ 建立「${raw}」`);
      create.type = 'button';
      create.disabled = busy;
      create.addEventListener('click', async () => {
        const saved = await changeLightbox('lightbox/tag', {name: raw, members: ids}, describeTagAdd, {keepSelection: true, ofSelection: true});
        if (saved && tagMenu?.mode === 'bulk') {
          $('tag-menu-input').value = '';
          renderTagMenu();
          $('tag-menu-input').focus();
        }
      });
      rows.push(create);
    }
  }
  list.replaceChildren(...rows);
  positionTagMenu();
}

let reader, photoHistory, editorHome;
// The one record of the card that is open, which nothing else keeps: the row the wall last read for it. A row of any
// other card is not of the open one, however long the wall holds it.
let openedRow = null;
const openRow = () => (openedRow?.key === openCardId ? openedRow : null);
// The open card: the Lightbox's own answer where it carries it, else the row the wall read.
const currentCard = () => (lightbox?.current?.assets || scopedAssets()).find(a => a.id === openCardId) || openRow()?.card;
function openReader(assetId, returnFocus) {
  if (busy || composerSaving || captureComposer.expanded) return;
  closeTagMenu({restoreFocus: false});
  $('reader-status').textContent = '';
  openCardId = assetId;
  openedRow = wall.cards.get(assetId) || null;
  cardReturnFocus = returnFocus;
  photoHistory = new composerMod.ActionHistory(refreshHistory);
  reader.render();
  lookAtCard(currentCard());
  refreshHistory();
  $('asset-page').scrollTop = 0;
  document.querySelector('header').inert = document.querySelector('.layout').inert = true;
}

function closeReader({restoreFocus = true} = {}) {
  if (!openCardId) return;
  retry.hidden = true;
  if (tagMenu?.mode === 'card') closeTagMenu({restoreFocus: false});
  reader.release();
  if (editorHome) {
    resetComposer();
    editorHome.replaceWith($('composer'));
    editorHome = null;
    $('tags-toggle').hidden = false;
    $('attachment-toggle').hidden = false;
    $('composer').hidden = !lightbox || Boolean(list);
  }
  document.querySelector('header').inert = document.querySelector('.layout').inert = false;
  const id = openCardId;
  openCardId = null;
  $('asset-page').hidden = true;
  if (restoreFocus) {
    const target = cardReturnFocus?.isConnected
      ? cardReturnFocus
      : [...$('assets').children].find(card => card.dataset.assetId === id);
    (target || $('view-title')).focus();
  }
  cardReturnFocus = photoHistory = openedRow = null;
}

function finishReader() {
  if (busy || composerSaving) return;
  if (editorHome) void closeComposer();
  else closeReader();
}

function editCard(asset) {
  if (editorHome || busy || !asset || asset.state === 'trashed') return;
  editorHome = document.createComment('composer');
  $('composer').before(editorHome);
  reader.showEditor($('composer'));
  refreshHistory();
  $('asset-tags').hidden = false;
  $('tags-toggle').hidden = true;
  $('attachment-toggle').hidden = !lightbox;
  captureComposer.title = asset.title || '';
  captureComposer.setBody(asset.body || '');
  captureComposer.expand(false);
  updateComposerUi();
  $('title').focus();
}

async function editPrototypeCard(asset, title, body) {
  const vault = vaultFolderFromFile(asset.sources[0]);
  const write = revision => post('edit-asset', {vault, id:asset.id, revision, title, body});
  try {
    return await write(asset.revision);
  } catch (error) {
    if (!['REVISION_CONFLICT', 'ASSET_CHANGED'].includes(error.code)) throw error;
    const fresh = await readStage(!collection && !vaultView && stage && paths.length ? paths : [vault]);
    const latest = fresh.assets.find(a => a.id === asset.id && !a.issues.length);
    if (!latest || !window.confirm('這份資產已有新版本。要用目前的編輯內容取代新版本嗎？')) throw error;
    return write(latest.revision);
  }
}

async function saveCard(asset, title, body, additions) {
  if (!lightbox) {
    setBusy(true);
    try {
      const result = await editPrototypeCard(asset, title, body);
      Object.assign(asset, result);
      if (collection) {
        collection = await post('open', {path:collection.path});
      } else if (vaultView) {
        const preview = await readStage([vaultView.path]);
        vaultView = {...preview.sources[0], assets:preview.assets};
      } else if (stage && paths.length) {
        stage = await readStage(paths);
      }
      renderCards();
      $('status').textContent = '資產已保存。';
      return true;
    } catch (error) {
      $('status').textContent = error.message;
      return false;
    } finally {
      setBusy(false);
    }
  }
  const data = {id:asset.id, title, body};
  if (additions.length) Object.assign(data, {materials:[...asset.materials.map(toSave), ...additions], coverIndex:asset.coverIndex});
  return changeLightbox('lightbox/update-asset', data, () => '資產已保存。', {keepSelection:true});
}

// A folder's listing can be long, and the server has it.
const toSave = ({items, ...material}) => material;

function readerGallery(asset) {
  return asset.materials.flatMap((m, index) => {
    const name = m.name || folderName(m.locator || '') || '檔案';
    const image = m.kind === 'image' || (!lightbox && imageExtRe.test(name));
    const item = {source:m, index, owner:asset, key:String(index), listed:true, lazy:true, isPicture:image,
      get url() { return materialUrl(asset, m); },
      get material() { return {...m, name, mime:this.url.match(/^data:([^;,]+)/)?.[1] || m.mime}; },
      get previewKind() {
        return isWaiting(m) || blockedReason(m, this.url) ? 'file' : image ? 'image' : m.kind === 'video' && hasMedia(m) ? 'video' : 'file';
      }};
    return isFolderListed(m) ? [item, ...folderMedia(item)] : [item];
  });
}

// A picture or video the viewer may load: what the page holds itself, or what the server hands out.
const showable = (kind, url) => ['image', 'video'].includes(kind) &&
  (url.startsWith(`data:${kind}/`) || /^(blob:|\/api\/chet\/material\?)/.test(url));

function inViewer({owner, index, source, folder, previewKind, url}) {
  const asset = currentCard();
  const material = asset?.materials[index];
  if (!material || owner !== asset || (folder ? folder !== material : source !== material)) return false;
  if (previewKind === 'file') return Boolean(blockedReason(source, url)) || (isWaiting(source) && ['image', 'video'].includes(source.kind));
  if (!url || url !== materialUrl(asset, source)) return false;
  if (!lightbox) return previewKind === 'image';
  return source.kind === previewKind && showable(previewKind, url);
}

// A file is known by what it is: where a linked original lies, or the name a copy was given, which goes with it
// wherever it is put. A card never holds one file twice.
const fileOf = material => material.linked ? pathKey(material.locator) : material.copy || '';
const sameFile = (a, b) => a === b || (Boolean(a && b && fileOf(a)) && fileOf(a) === fileOf(b));
const chosenCover = card => card?.materials[card.coverIndex];

// Taking a picture off the open card, or choosing it as the cover. A step says which file it is about and reads the
// card anew each time, so a change in between neither takes away the files it brought nor brings a removed
// one back. What the step is about is gone: it says so and does nothing.
async function changePicture(item, remove) {
  const history = photoHistory, id = currentCard().id, file = item.source, place = item.index;
  const wasCover = chosenCover(currentCard());
  const coverAt = (materials, wanted) => wanted ? materials.findIndex(m => sameFile(m, wanted)) : -1;
  const takeOff = card => {
    const at = card.materials.findIndex(m => sameFile(m, file));
    if (at < 0) return null;
    const materials = card.materials.filter((_, n) => n !== at);
    return {materials, coverIndex: coverAt(materials, chosenCover(card))};
  };
  const putBack = card => {
    if (card.materials.some(m => sameFile(m, file))) return null;
    const materials = [...card.materials];
    materials.splice(Math.min(place, materials.length), 0, file);
    return {materials, coverIndex: coverAt(materials, chosenCover(card) || wasCover)};
  };
  const setCover = wanted => card => {
    const at = coverAt(card.materials, wanted);
    if (wanted && at < 0) return null;
    return {materials: card.materials, coverIndex: at};
  };
  const [forward, backward] = remove ? [takeOff, putBack] : [setCover(file), setCover(wasCover)];
  const write = async (step, retryAction) => {
    const card = currentCard(), next = card?.id === id && step(card);
    if (!next) {
      $('status').textContent = card?.id === id
        ? `「${item.material.name}」在這張卡上已經不是原來那樣了，這一步不能再做。`
        : '這張卡已經不在了。';
      return false;
    }
    const saved = await changeLightbox('lightbox/update-asset', {id, materials: next.materials.map(toSave), coverIndex: next.coverIndex},
      () => '資產已保存。', {keepSelection:true, retryAction});
    if (!saved && history.busy) throw Error($('status').textContent);
    return saved;
  };
  const action = {
    undo:()=>write(backward, () => history.run('undo')),
    redo:()=>write(forward, () => history.run('redo')),
  };
  const save = async () => {
    const saved = await write(forward, save);
    if (saved) history.push(action);
    return saved;
  };
  return save();
}

function refreshHistory() {
  reader.lightbox.refresh();
  for (const {button, direction} of reader.historyTools) {
    const available = direction === 'undo' ? photoHistory.canUndo : photoHistory.canRedo;
    button.disabled = busy || !!editorHome || currentCard()?.state === 'trashed' || !available;
  }
}

function canChange() {
  return Boolean(lightbox && openCardId) && !busy && !editorHome && currentCard()?.state !== 'trashed';
}

// What a tile of the opened card shows, says and does, now and each time more is known about its material.
function decorateFolder(item, card, open) {
  const folder = item.source, hint = el('span', 'folder-hint');
  let face;
  const describe = () => {
    const inside = isFolderListed(folder) ? mediaCount(folder) : 0;
    hint.textContent = inside ? `點開，左右切換${folder.more ? '其中' : '裡面的'} ${inside.toLocaleString('en-US')} 個圖片和影片` : '';
    if (inside) open.append(hint);
    else hint.remove();
    // setBusy enables every other button again when a save ends.
    open.dataset.unavailable = String(!inside);
    open.disabled = busy || !inside;
    open.setAttribute('aria-label', [`資料夾 ${folder.name}`, face?.querySelector('.folder-count').textContent, hint.textContent].filter(Boolean).join('，'));
  };
  card.classList.add('folder-media');
  face = folderFace(item, describe);
  open.replaceChildren(face);
  describe();
}

function decorateFile(item, open) {
  const number = open.querySelector('.preview-index');
  const draw = () => {
    // A picture that was looked at opens too: it is there after all, or the viewer says what is wrong.
    // So does one that the server offers unasked, as it does each time a drive comes: this tile may have been drawn
    // without it, or with the one of another drive.
    const {source, url, previewKind} = item, reason = blockedReason(source, url);
    const opens = source.kind === 'image' && (source.available === true || (source.available === undefined && Boolean(url) && !reason));
    const shown = hasMedia(source) || opens;
    open.dataset.unavailable = String(!shown);
    open.disabled = busy || !shown;
    if (shown && !open.querySelector('.still')) open.replaceChildren(still(item), number);
    open.setAttribute('aria-label', `${previewKind === 'video' ? '放大播放影片' : opens && previewKind === 'image' ? '放大圖片' : '預覽檔案'} ${item.material.name}${reason && '，' + reason}`);
  };
  views.set(open, changed => (changed.has(item.source) || changed.has(item.url)) && draw());
  draw();
}

function mountCardReader() {
  reader = composerMod.mountReader({
    load:currentCard,
    state:asset=>asset.state,
    changeState:lightbox ? async (id, state) => {
      if (busy || composerSaving) return;
      const asset = currentCard();
      if (editorHome) {
        await closeComposer();
        if (editorHome) return;
      }
      const restoring = state === 'active';
      if (!asset || asset.id !== id || (asset.state === 'trashed' && !restoring)) return;
      const name = (restoring ? asset.state : state) === 'trashed' ? '垃圾桶' : '封存';
      if (restoring && name === '封存' && asset.archived) {
        await changeLightbox('lightbox/unarchive', {members: [id]},
          () => '已更新資產狀態。', {closeOnSave: true});
        return;
      }
      const tag = restoring ? tagsOf(asset).find(t => t.name === name) : null;
      if (restoring && !tag) return;
      const payload = restoring ? {collection: tag.path} : {name};
      await changeLightbox(restoring ? 'lightbox/untag' : 'lightbox/tag', {...payload, members: [id]},
        () => '已更新資產狀態。', {closeOnSave: true});
    } : null,
    externalFocus:()=>Boolean(tagMenu),
    history:lightbox ? direction=>canChange() && photoHistory.run(direction) : null,
    edit:editCard,
    canEdit:asset=>Boolean(lightbox || (asset.revision && asset.sources?.length && !asset.issues.length && /^\d+$/.test(asset.revision))),
    canAppend:()=>Boolean(lightbox),
    append:event=>{
      if (currentCard()?.state === 'trashed') return;
      event.stopPropagation();
      editCard(currentCard());
      $('attachment-toggle').click();
    },
    close:finishReader,
    body:(asset,node)=>renderBodyInto(node,asset.body),
    tags:renderReaderTags,
    gallery:readerGallery,
    decorateMaterial(item,card,open) {
      const {material, source, url} = item;
      if (open.dataset.kind === 'image') {
        // The viewer, or another place that shows this picture, may find out first that it is gone.
        views.set(open, changed => {
          if (changed.has(item.source) && !isWaiting(item.source) && (item.url !== url || blockedReason(item.source, url))) decorateFile(item, open);
        });
        open.querySelector('img').addEventListener('error', () => {
          if (prototypeMode) return;
          void couldNotShow(item, url);  // first, so that it is not taken for one that can be shown
          decorateFile(item, open);
        }, {once:true});
        return;
      }
      if (source.kind === 'folder' && hasMedia(source)) decorateFolder(item, card, open);
      else decorateFile(item, open);
      if (lightbox && url && (material.kind === 'file' || (material.kind === 'video' && !material.linked))) {
        const link = el('a', '', '下載');
        link.href = url;
        link.download = material.name;
        card.append(link);
      }
    },
    viewer:{
      acceptMedia:inViewer,
      fileHelp:blockedHelp,
      noPictureHelp:({source}) => '瀏覽器顯示不出這部影片的畫面，請用電腦上的播放器打開。' + (source.locator ? `位置：${source.locator}` : ''),
      onMediaError(item, url, error) {
        if (item.url !== url) return false;
        void couldNotShow(item, url, error);
        return true;
      },
      onShowItem:showInViewer,
      onLeaveItem() {
        viewing = null;
        if (retry.closest('.lightbox-toolbar')) retry.hidden = true;
      },
      canMutate:canChange,
      isCover:item=>item.index === currentCard()?.materials.indexOf(firstImageMaterial(currentCard())),
      onCover:item=>changePicture(item,false),
      onRemove:item=>changePicture(item,true),
      undoOnFiles:true,
      onUndo:()=>photoHistory.run('undo'),
      onRedo:()=>photoHistory.run('redo'),
      isUndoAvailable:()=>canChange() && photoHistory.canUndo,
      isRedoAvailable:()=>canChange() && photoHistory.canRedo,
    },
  });
  const details = el('details','asset-details');
  details.append(el('summary','','資產身分與位置'),el('dl'));
  reader.sheet.append(details);
  const tag = el('button','','＋ 標籤');
  tag.id = 'reader-tag';
  tag.setAttribute('aria-haspopup','dialog');
  tag.addEventListener('click',()=>openTagMenu('card',tag,{assetId:openCardId}));
  $('asset-tags').after(tag);
  tag.hidden = !lightbox;
  const status = el('p');
  status.id = 'reader-status';
  status.setAttribute('role','status');
  reader.sheet.prepend(status);
  new MutationObserver(()=>{if(openCardId)status.textContent=$('status').textContent;})
    .observe($('status'),{childList:true});
}

function formatDemoSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  return composerMod ? composerMod.formatFileSize(bytes) : `${bytes} B`;
}

function renderBodyInto(node, markdown, {excerpt = false} = {}) {
  if (!markdown) {
    node.replaceChildren();
    return;
  }
  if (composerMod?.renderRichText) {
    node.innerHTML = composerMod.renderRichText(markdown, {stripLinks: excerpt, stripImages: excerpt});
  } else {
    node.textContent = markdown;
  }
}

function renderReaderTags(asset,node) {
  if (!lightbox) {
    node.replaceChildren(...membershipNames(asset).map(name=>el('span','chip',name)));
    reader.sheet.querySelector('.asset-details').replaceChildren(...cardReturnFocus.querySelector('.asset-details').cloneNode(true).childNodes);
    return;
  }
  const tags = tagsOf(asset);
  const trashed = asset.state === 'trashed';
  $('reader-tag').hidden = trashed;
  if (trashed && tagMenu?.mode === 'card') closeTagMenu({restoreFocus: false});
  const chipNodes = tags.map(tag => {
    if (trashed || tag.name === '封存') return el('span', 'chip', tag.name);
    const chip = el('span', 'chip chip-editable');
    chip.append(document.createTextNode(tag.name));
    const x = el('button', 'chip-remove', '×');
    x.type = 'button';
    x.disabled = busy;
    x.title = `從「${tag.name}」移除`;
    x.setAttribute('aria-label', `移除標籤「${tag.name}」`);
    x.addEventListener('click', () => {
      void changeLightbox('lightbox/untag', {collection: tag.path, members: [asset.id]}, result => describeUntag(asset, result), {keepSelection: true});
    });
    chip.append(x);
    return chip;
  });
  if (isUnsorted(asset)) chipNodes.push(el('span', 'chip unsorted', '待歸類'));
  node.replaceChildren(...chipNodes);

  const rows = [
    ['資產 ID', asset.id],
    ['Prim path', asset.primPath],
    ...(asset.materials.length
      ? asset.materials.map(m => {
        if (m.kind === 'folder' && !hasMedia(m)) {
          return [`素材（${m.name}）`, '示範只記下資料夾名稱；正式產品會讓資料夾留在原位置'];
        }
        if (!m.linked) {
          if (!m.url) return [`素材（${m.name}）`, '示範未保存檔案內容'];
          const sz = formatDemoSize(m.size);
          return [`素材（${m.name}）`, `已複製一份 · ${m.name}${sz ? `（${sz}）` : ''}`];
        }
        return ['原檔位置（在資產上）', `留在原位置 · ${m.locator || m.name}`];
      })
      : [['原檔位置（在資產上）', '無（新增的文字資產）']]),
    ['這個 Lightbox 的 tag', tags.map(t => t.name).join('、') || '無（待歸類）'],
    ...(asset.body ? [['完整說明', asset.body]] : []),
  ];
  const dl = reader.sheet.querySelector('.asset-details dl');
  dl.replaceChildren();
  for (const [k, v] of rows) dl.append(el('dt', '', k), el('dd', '', v));
}

function updateComposerUi() {
  if (!captureComposer) return;
  const locked = busy || composerSaving;
  captureComposer.dom.open.disabled = locked;
  captureComposer.dom.title.disabled = locked;
  captureComposer.dom.complete.disabled = locked;
  captureComposer.dom.attachmentToggle.disabled = locked;
  captureComposer.dom.moreToggle.disabled = locked;
  captureComposer.dom.filesButton.disabled = locked;
  captureComposer.dom.folderButton.disabled = locked;
  captureComposer.editor.editable(!locked);
  captureComposer.syncToolbar(locked, {adding: composerSaving});
  const selectedRows = captureComposer.rows.filter(r => r.selected);
  captureComposer.dom.selectionCount.textContent = `已選 ${selectedRows.length} / ${captureComposer.rows.length} 份素材`;
}

function openComposer(focus = true) {
  if (busy || composerSaving || !lightbox?.current || !captureComposer) return;
  if (openCardId) return editCard(currentCard());
  clearSelection();
  closeTagMenu({restoreFocus: false});
  captureComposer.renderTags();
  captureComposer.expand(focus);
  updateComposerUi();
}

function resetComposer() {
  if (!captureComposer) return;
  retry.hidden = true;
  if (captureComposer.expanded && journal) {
    const current = journal;
    const clear = () => current.remove().catch(() => offerRetry('無法清除已保存的草稿。', clear));
    void clear();
  }
  composerAutoFolderTitle = false;
  captureComposer.collapse({resetPanels: true});
  captureComposer.releaseRows();
  captureComposer.tags = [];
  captureComposer.title = '';
  captureComposer.setBody('');
  captureComposer.renderRows();
  captureComposer.renderTags();
  updateComposerUi();
}

function hasComposerContent() {
  if (!captureComposer) return false;
  const selectedRows = captureComposer.rows.filter(r => r.selected && !r.error);
  const title = captureComposer.title.trim();
  const text = captureComposer.text().trim();
  const effectiveTitle = composerAutoFolderTitle && !selectedRows.length && !text ? '' : title;
  return Boolean(effectiveTitle || text || selectedRows.length);
}

function bytesToBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function fileToDataUrl(file, mime = file.type || 'application/octet-stream') {
  const buf = await file.arrayBuffer();
  return `data:${mime};base64,${bytesToBase64(new Uint8Array(buf))}`;
}

async function downscaleImageFile(file) {
  const maxRawBytes = 25 * 1024 * 1024;
  const targetChars = 300_000;
  const hardLimitChars = 550_000;
  if (file.size > maxRawBytes) {
    throw Error(`圖片「${file.name}」超過 25 MB，示範模式存於瀏覽器 localStorage，請換較小的圖片。`);
  }
  if (file.type === 'image/svg+xml') {
    const raw = await fileToDataUrl(file);
    if (raw.length > hardLimitChars) throw Error(`圖片「${file.name}」過大，請換較小的圖片。`);
    return raw;
  }
  let dataUrl = null;
  if (typeof Image !== 'undefined' && typeof document !== 'undefined' && typeof URL?.createObjectURL === 'function') {
    const probe = document.createElement('canvas');
    const canCanvas = typeof probe.getContext === 'function' && Boolean(probe.getContext('2d'));
    if (canCanvas) {
      const objUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          const timer = setTimeout(() => reject(Error('timeout')), 8000);
          i.onload = () => { clearTimeout(timer); resolve(i); };
          i.onerror = () => { clearTimeout(timer); reject(Error('decode')); };
          i.src = objUrl;
        });
        const nw = img.naturalWidth || img.width;
        const nh = img.naturalHeight || img.height;
        if (nw > 0 && nh > 0) {
          const draw = (maxSide, mime, quality) => {
            const scale = Math.min(1, maxSide / Math.max(nw, nh));
            const w = Math.max(1, Math.round(nw * scale));
            const h = Math.max(1, Math.round(nh * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (mime === 'image/jpeg') {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, w, h);
            }
            ctx.drawImage(img, 0, 0, w, h);
            return quality === undefined ? canvas.toDataURL(mime) : canvas.toDataURL(mime, quality);
          };
          if (file.type === 'image/png' && Math.max(nw, nh) <= 640) {
            const pngUrl = draw(640, 'image/png');
            if (pngUrl.length <= 220_000) dataUrl = pngUrl;
          }
          if (!dataUrl) {
            for (const [maxSide, quality] of [[960, 0.78], [720, 0.72], [540, 0.62], [400, 0.52]]) {
              const candidateUrl = draw(maxSide, 'image/jpeg', quality);
              dataUrl = candidateUrl;
              if (candidateUrl.length <= targetChars) break;
            }
          }
        }
      } catch {
        dataUrl = null;
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }
  }
  if (!dataUrl) dataUrl = await fileToDataUrl(file, file.type.startsWith('image/') ? file.type : 'image/png');
  if (dataUrl.length > hardLimitChars) {
    throw Error(`圖片「${file.name}」壓縮後仍過大，超出瀏覽器 localStorage 示範限制，請換較小的圖片。`);
  }
  return dataUrl;
}

async function prepareDemoMaterials(selectedRows) {
  const out = [];
  for (const r of selectedRows) {
    if (r.kind === 'folder') {
      out.push({kind: 'folder', name: r.path});
    } else if (/^image\//i.test(r.file?.type || '') || imageExtRe.test(r.path || '')) {
      const url = await downscaleImageFile(r.file);
      out.push({
        kind: 'image',
        name: r.path || r.file.name || '圖片.png',
        url,
        size: r.file?.size || 0,
        mime: r.file?.type || 'image/png',
        linked: false,
      });
    } else {
      if (r.file.size > 300 * 1024) {
        throw Error(`檔案「${r.file.name}」超過示範模式的 300 KB 上限，請移除或改選較小的檔案。`);
      }
      out.push({
        kind: 'file',
        name: r.file.name,
        size: r.file.size,
        mime: r.file.type || 'application/octet-stream',
        url: await fileToDataUrl(r.file),
      });
    }
  }
  return out;
}

async function addDemoFiles(incoming) {
  if (!captureComposer || busy || composerSaving || !lightbox?.current) return;
  if (!incoming?.length) return;
  if (captureComposer.rows.length + incoming.length > 50) {
    offerRetry('單次示範最多加入 50 份素材，請縮小範圍。', () => addDemoFiles(incoming));
    return;
  }
  if (!captureComposer.expanded) openComposer(false);
  const folder = composerMod.selectionFolder(incoming);
  if (folder && !captureComposer.title.trim()) {
    captureComposer.title = folder;
    composerAutoFolderTitle = true;
  }
  for (const item of incoming) {
    captureComposer.rows.push(captureComposer.candidate(item.file, item.path));
  }
  captureComposer.renderRows();
  rememberDraft();
  updateComposerUi();
  $('status').textContent = `已加入 ${incoming.length} 份素材；關閉時保存。`;
}

async function handleDemoPasteFiles(files, payload) {
  if (!captureComposer || busy || composerSaving || !lightbox?.current) return;
  if (!files.length) {
    $('status').textContent = '瀏覽器無法取得檔案總管的原始路徑；請改貼圖片，或從附件選單選「圖片或檔案…」或「資料夾…」。';
    return;
  }
  if (!captureComposer.expanded) openComposer(false);
  if (payload) captureComposer.insertPayload(payload);
  await addDemoFiles(files.map(file => ({file, path: file.name || '貼上的圖片.png'})));
}

async function handleDemoWebContent(payload) {
  if (!captureComposer || busy || composerSaving || !lightbox?.current) return;
  if (!captureComposer.expanded) openComposer(false);
  captureComposer.insertPayload(payload);
  const incoming = [];
  let skippedRemote = 0;
  for (const url of payload.images) {
    if (url.startsWith('data:')) {
      try {
        const file = await composerMod.webImageFile(url);
        incoming.push({file, path: file.name});
      } catch (error) {
        offerRetry('無法讀取貼上的圖片，請確認圖片可以開啟。', () => handleDemoWebContent({images:[url], text:''}));
      }
    } else {
      skippedRemote++;
    }
  }
  if (incoming.length) await addDemoFiles(incoming);
  if (skippedRemote) {
    $('status').textContent = '示範模式不抓取外部網址圖片，請改用「複製圖片」後 Ctrl+V，或透過「圖片或檔案…」加入。';
  }
}

function handleDemoPasteText(payload, event) {
  if (!captureComposer || busy || composerSaving || !lightbox?.current) return;
  event.preventDefault();
  if (!captureComposer.expanded) openComposer(false);
  captureComposer.insertPayload(payload);
}

async function handleDemoDropFiles(transfer) {
  if (!captureComposer || busy || composerSaving || !lightbox?.current) return;
  try {
    const files = await captureComposer.droppedFiles(transfer);
    if (files.length) await addDemoFiles(files);
    else $('status').textContent = '沒有可加入的檔案；空資料夾不會成為素材。';
  } catch (error) {
    offerRetry(error.code === 'SOURCE_SELECTION_REQUIRED'
      ? '瀏覽器拖放無法取得資料夾的原始路徑，請從附件選單選「資料夾…」。'
      : (error.message || '無法讀取這個資料夾，請從附件選單選「資料夾…」。'), () => handleDemoDropFiles(transfer));
  }
}

const retry = el('button', 'primary', '重試');
retry.id = 'retry';
retry.hidden = true;
// What 重試 would do is about the state it failed in: `holds()` says whether that is still so. When it is not, the
// offer goes away with its message.
let offer;
function endStaleRetry() {
  if (!offer || offer.holds()) return;
  if (retry.onclick === offer.click) {
    retry.hidden = true;
    for (const node of [$('status'), $('reader-status')]) if (node.textContent === offer.message) node.textContent = '';
  }
  offer = null;
}
function offerRetry(message, action, holds = () => true) {
  $('status').textContent = message;
  const target = reader?.lightbox.active ? document.querySelector('.lightbox-status') : openCardId ? $('reader-status') : $('status');
  target.textContent = message;
  target.after(retry);
  retry.hidden = false;
  retry.onclick = () => {
    if (!holds()) return endStaleRetry();
    retry.hidden = true;
    void action();
  };
  offer = {message, holds, click: retry.onclick};
  retry.scrollIntoView?.({block:'nearest'});
}

let journal;
const draftKeys = new Map();
async function openJournal(fresh = false, path = lightbox.current.path) {
  const legacy = 'chet:' + path;
  const runtime = legacy + ':' + lightbox.draftEpoch;
  if (fresh || !draftKeys.has(runtime)) {
    let storage;
    try { storage = window.sessionStorage; } catch {}
    draftKeys.set(runtime, composerMod.tabDraftKey(runtime, {sessionStorage:storage, locks:navigator.locks, fresh}));
  }
  const store = new composerMod.BrowserDraftStore(await draftKeys.get(runtime));
  if (!fresh && !lightbox.draftEpoch) await store.adoptLegacy(legacy).catch(() => {});
  return new composerMod.DraftJournal(store);
}

// A draft an older build wrote here for a card of another Lightbox goes to that Lightbox's own drafts, so opening
// it brings the writing back. One that already waits there is not written over: then this one stays where it is.
async function moveDraft(draft, path) {
  try {
    const there = await openJournal(false, path);
    if (await there.load()) return false;
    there.schedule(draft, `moved:${draft.id}:${Date.now()}`);
    await there.flush();
    return true;
  } catch { return false; }
}

function rememberDraft() {
  if (!journal || !captureComposer?.expanded || busy || composerSaving) return;
  const draft = {
    id:openCardId, title:captureComposer.title, body:captureComposer.body(),
    tags:[...captureComposer.tags], autoTitle:composerAutoFolderTitle,
    // The Lightbox this was written in. A draft an older build left may name another one: see resumeDraft().
    box: lightbox.current.path,
    rows:captureComposer.rows.map(({file, path, kind, selected}) => ({file, path, kind, selected})),
  };
  if (!draft.id && !draft.title && !draft.body && !draft.tags.length && !draft.rows.length && !journal.lastKey) return;
  journal.schedule(draft, JSON.stringify(draft, (key, value) => key === 'file' && value ? [value.name,value.size,value.lastModified] : value));
  const current = journal;
  void current.flush().catch(error => {
    if (journal !== current || !captureComposer.expanded) return;
    const conflict = error.code === 'DRAFT_CONFLICT';
    offerRetry(conflict ? '另一分頁已變更草稿，重試會另存本頁內容。' : '草稿暫時無法保存，請確認瀏覽器有足夠空間。', async () => {
      const next = conflict ? await openJournal(true) : current;
      if (journal !== current) return;
      journal = next;
      rememberDraft();
    });
  });
}

async function resumeDraft() {
  if (!globalThis.indexedDB || list?.state === 'trashed') return setBusy(false);
  const next = await openJournal();
  const draft = await next.load().catch(() => null);
  setBusy(false);
  if (list && !draft?.id) {
    journal = next;
    return;
  }
  if (draft) {
    if (draft.id) {
      if (paging() && !lightbox.current.assets.some(a => a.id === draft.id)) {
        // The card being edited is further down than what is loaded.
        keptCard = draft.id;
        await post('lightbox/view', {lightbox: lightbox.current.path}).finally(() => { keptCard = null; });
        renderLightboxWorkspace();
      }
      const here = lightbox.current.assets.find(a => a.id === draft.id);
      if (!here || here.state === 'trashed') {
        // A draft for a card of another Lightbox is that Lightbox's: it is moved there, so opening it brings the
        // writing back, and nothing written here can be saved over it. Only a draft for a card of this one that is
        // gone or in the trash is cleared.
        const away = !here && draft.box && draft.box !== lightbox.current.path ? draft.box : null;
        if (away && await moveDraft(draft, away)) {
          journal = next;
          await next.remove().catch(() => {});
          $('status').textContent = `上次編輯的卡是「${boxName(away)}」的，寫的內容留在那裡。`;
          return;
        }
        if (away) {
          // It could not be moved: it stays where it is, and what one writes here goes somewhere else.
          journal = await openJournal(true);
          $('status').textContent = '上次編輯的卡不在這個 Lightbox 裡，寫的內容還留著。';
          return;
        }
        journal = next;
        const clear = () => next.remove().catch(() => offerRetry('無法清除失效的草稿。', clear));
        await clear();
        return;
      }
      openReader(draft.id);
      editCard(currentCard());
    } else openComposer(false);
    captureComposer.title = draft.title;
    captureComposer.setBody(draft.body);
    captureComposer.tags = draft.tags;
    composerAutoFolderTitle = draft.autoTitle;
    captureComposer.rows = draft.rows.map(row => row.file
      ? {...captureComposer.candidate(row.file, row.path), selected:row.selected}
      : {...row, id:crypto.randomUUID()});
    captureComposer.renderTags();
    captureComposer.renderRows();
    updateComposerUi();
  }
  journal = next;
}

async function initLightboxComposer() {
  if (captureComposer) return;
  composerMod = await import('./composer.bundle.mjs');
  if (captureComposer) return;
  mountCardReader();
  captureComposer = composerMod.createCaptureComposer({
    root: $('composer'),
    fileInput: $('file-input'),
    folderInput: $('folder-input'),
    dropHint: $('drop-hint'),
    texts: {
      composerLabel: '新增資產',
      openLabel: '新增資產…',
      toolbarLabel: '新增資產工具列',
      editorLabel: '資產內容',
      editorPlaceholder: '新增資產…',
      dropLabel: '放開以加入素材',
    },
    showImportStatus: false,
    isActive: () => Boolean(lightbox?.current) && (!list || Boolean(openCardId)) && (!openCardId || currentCard()?.state !== 'trashed') && !reader.lightbox.active && $('entry-page').hidden && $('tag-menu').hidden,
    isBusy: () => busy,
    isAdding: () => composerSaving,
    isLocked: () => busy || composerSaving,
    isTagDisabled: () => busy || composerSaving,
    canPaste: () => (busy || composerSaving)
      ? {ok: false, message: '請等待目前操作完成，再貼上內容。'}
      : {ok: true},
    canDrop: () => !(busy || composerSaving),
    getAvailableTags: () => lightbox?.current ? allLightboxCollections().map(c => c.name) : [],
    sameTag: (a, b) => nameKey(a) === nameKey(b),
    onNotice: msg => { $('status').textContent = msg; },
    onStateChange: () => { updateComposerUi(); rememberDraft(); },
    onOpenClick: () => openComposer(true),
    onTitleInput: () => { composerAutoFolderTitle = false; },
    onComplete: () => void closeComposer(),
    onAddFiles: incoming => addDemoFiles(incoming),
    onFolderPick: () => $('folder-input').click(),
    onPasteFiles: ({files, payload}) => handleDemoPasteFiles(files, payload),
    onPasteWebImages: ({payload}) => handleDemoWebContent(payload),
    onPasteText: ({payload, event}) => handleDemoPasteText(payload, event),
    onDropWeb: ({payload, files}) => files.length ? handleDemoPasteFiles(files, payload) : handleDemoWebContent(payload),
    onDropFiles: transfer => handleDemoDropFiles(transfer),
    onDropBlocked: () => { $('status').textContent = '請等待目前操作完成，再加入素材。'; },
  });
  $('folder-input').addEventListener('change', () => {
    const path = $('folder-input').files[0]?.webkitRelativePath?.split('/')[0];
    $('folder-input').value = '';
    if (!path) {
      $('status').textContent = '無法取得資料夾名稱（空資料夾或已取消）。';
      return;
    }
    if (!captureComposer.expanded) openComposer(false);
    if (!captureComposer.title.trim()) {
      captureComposer.title = path;
      composerAutoFolderTitle = true;
    }
    captureComposer.rows.push({id: crypto.randomUUID(), kind: 'folder', path, selected: true});
    captureComposer.renderRows();
    rememberDraft();
    updateComposerUi();
    $('status').textContent = `已加入資料夾「${path}」；關閉時保存。`;
  });
  updateComposerUi();
}

async function closeComposer() {
  if (!captureComposer?.expanded || busy || composerSaving) return;
  const selectedRows = captureComposer.rows.filter(r => r.selected && !r.error);
  const rawTitle = captureComposer.title.trim();
  const rawText = captureComposer.text().trim();
  const title = composerAutoFolderTitle && !selectedRows.length && !rawText ? '' : rawTitle;
  const body = rawText ? captureComposer.body().trim() : '';
  const tags = [...captureComposer.tags];
  if (!editorHome && !title && !body && !selectedRows.length) {
    resetComposer();
    return;
  }
  composerSaving = true;
  updateComposerUi();
  $('status').textContent = '正在整理素材並保存…';
  let materials = [];
  try {
    materials = await prepareDemoMaterials(selectedRows);
  } catch (error) {
    composerSaving = false;
    updateComposerUi();
    offerRetry(error.message || '無法讀取素材，請確認檔案仍可開啟。', closeComposer);
    return;
  }
  composerSaving = false;
  if (editorHome) {
    if (await saveCard(currentCard(), title, body, materials)) closeReader();
    else offerRetry($('status').textContent, closeComposer);
    return;
  }
  const saved = await changeLightbox('lightbox/add-asset', {title, body, tags, materials}, result => {
    const label = result.title || plainBodyLine(body).slice(0, 20) || materials[0]?.name || '未命名';
    return result.unsorted
      ? `已新增資產「${label}」（尚未加 tag，已放入待歸類）。`
      : `已新增資產「${label}」，已加入標籤：${result.tags.join('、')}。`;
  });
  if (saved) resetComposer();
  else offerRetry($('status').textContent, closeComposer);
}

function resetLightboxOverlays() {
  closeTagMenu({restoreFocus: false});
  closeReader({restoreFocus: false});
  resetComposer();
  clearSelection();
}

function renderLightboxPicker() {
  const boxes = lightbox.recent;
  if (!boxes.length) {
    $('vault-picker').replaceChildren(el('p', 'hint', '還沒有開過任何 Lightbox。用下方「新建 Lightbox」或「打開別的資料夾」。'));
    updateOpenButton();
    return;
  }
  const chosen = lightbox.current?.path || boxes[0].path;
  $('vault-picker').replaceChildren(...boxes.map(box => {
    const label = el('label', 'vault-choice');
    const input = el('input');
    input.type = 'radio';
    input.name = 'lightbox';
    input.value = box.path;
    input.checked = box.path === chosen;
    const body = el('span');
    body.append(el('strong', '', box.name), el('small', '', box.unavailable ? `現在打不開：${box.unavailable}` : `${box.tags} 個 tag · ${box.cards} 張卡`), el('small', 'vault-size', box.path));
    label.append(input, body);
    return label;
  }));
  updateOpenButton();
}

function renderLightboxNav() {
  const current = lightbox.current;
  const inside = Boolean(current) && $('entry-page').hidden;
  for (const id of ['home-link', 'unsorted-link', 'archive-link', 'trash-link', 'add-tag']) $(id).hidden = !inside;
  $('add-vault-form').hidden = true;
  $('filter-bar').hidden = !inside || unsortedView;
  const heading = $('vault-count').parentNode.firstChild;
  if (!inside) {
    heading.nodeValue = '最近開過的 Lightbox ';
    $('vault-count').textContent = String(lightbox.recent.length);
    $('vault-links').replaceChildren(...lightbox.recent.map(box => {
      const link = el('a', '', box.name);
      link.href = '#/home';
      link.title = box.path;
      link.append(el('span', '', box.unavailable ? '打不開' : `${box.cards} 張卡`));
      link.onclick = event => {
        event.preventDefault();
        void openLightbox('lightbox/open', {path: box.path});
      };
      return link;
    }));
    return;
  }
  // A chosen tag or a search narrows the sidebar to the tags the cards on screen carry, counted on screen;
  // chosen tags stay listed so they can be dropped.
  // Tags that search the whole Lightbox come back counted.
  const page = current.page, searched = Boolean(pickedThere() && tagFilter.length && !searchText());
  const narrowed = !searched && !unsortedView && Boolean(tagFilter.length || searchText());
  const onScreen = narrowed ? visibleCards() : [];
  const ordinary = current.tags.filter(t => t.name !== '垃圾桶' && t.name !== '封存');
  const onLine = onWall(), chosen = onLine ? wall.tags : tagFilter;
  const counts = onLine && wall.line && new Map(wall.line.tags.map(tag => [tag.path, tag.count]));
  // On the wall the sidebar keeps every tag, unless what one chose in the bar narrows what is there.
  const narrowedLine = onLine && !list && !unsortedView && Boolean(chosen.length || $('wall-name').value.trim());
  const shown = onLine ? (narrowedLine && counts ? ordinary.filter(tag => chosen.includes(tag.path) || counts.get(tag.path)) : ordinary) : narrowed
    ? ordinary.filter(tag => tagFilter.includes(tag.path) || onScreen.some(asset => tag.members.has(asset.id)))
    : searched ? ordinary.filter(tag => tagFilter.includes(tag.path) || tag.count) : ordinary;
  heading.nodeValue = 'Tag ';
  $('vault-count').textContent = String(shown.length);
  $('vault-links').replaceChildren(...shown.map(tag => {
    const row = el('div', 'tag-row');
    const toggle = el('button', 'tag-toggle', tag.name);
    toggle.type = 'button';
    toggle.setAttribute('aria-pressed', String(chosen.includes(tag.path)));
    // On the wall of home every count is of the cards one is looking at; 待歸類 and the lists count the tag itself.
    if (onLine) toggle.append(el('span', '', counts && !list && !unsortedView ? `${counts.get(tag.path) ?? 0} 筆` : `${tag.count} 筆`));
    else toggle.append(el('span', '', `${narrowed ? onScreen.filter(asset => tag.members.has(asset.id)).length : tag.count} 筆`));
    toggle.onclick = () => toggleTag(tag.path);
    const drop = el('button', 'tag-drop', '×');
    drop.type = 'button';
    drop.title = `從這個 Lightbox 拿掉「${tag.name}」（庫和卡都還在）`;
    drop.setAttribute('aria-label', `拿掉 tag「${tag.name}」`);
    drop.onclick = () => void changeLightbox('lightbox/unlayer', {collection: tag.path},
      result => `已拿掉 tag「${result.name}」：${result.left} 張只帶這個 tag 的卡離開了這個 Lightbox；庫和卡都還在。`);
    row.append(toggle, drop);
    return row;
  }));
  $('filter-summary').textContent = chosen.length
    ? `同時符合：${chosen.map(path => tagAt(path).name).join('、')}`
    : '點 tag 篩選；再點一個＝同時符合';
  $('clear-filters').hidden = !chosen.length;
  $('unsorted-count').textContent = `${page?.unsorted ?? current.unsorted.size} 筆`;
  for (const id of ['home-link', 'unsorted-link', 'archive-link', 'trash-link']) {
    if (id === (list?.link || (unsortedView ? 'unsorted-link' : 'home-link'))) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
}

// How many cards, and why there are none.
function renderCardSummary(query = searchText()) {
  const page = paging(), all = lightboxCards(), partly = page && page.loaded < page.total;
  const count = pickedThere() ? page.total : all.length;
  $('asset-count').textContent = (query
    ? `顯示 ${visibleCards(query).length} / ${all.length} 筆資產`
    : unsortedView
      ? `${count} 筆待歸類`
      : tagFilter.length
        ? `${count} 筆同時符合 ${tagFilter.length} 個 tag`
        : `${count} 筆資產 · ${lightbox.current.tags.length} 個 tag`) + (partly ? ` · 已載入 ${page.loaded} 筆` : '');
  $('empty-results').textContent = list ? list.label + '是空的。' : query
    ? '沒有符合的資產。試試其他名稱或 tag。'
    : tagFilter.length
      ? '沒有同時符合這些 tag 的卡。按左側「清除」看回全部。'
      : unsortedView ? '待歸類是空的。' : paging()?.hidden ? '這些卡的素材現在都看不到，可能是硬碟沒接上。勾選「顯示全部」就會列出來。' : '這個 Lightbox 還沒有卡。點上方「新增資產…」建立卡片，或用左側「＋ 加 tag」把庫疊進來。';
  $('empty-results').hidden = visibleCards(query).length > 0;
}

function renderLightboxCards() {
  // A backend that declares `find` lays the cards out as the wall, which reads them by place of its own.
  if (canLook()) {
    if (!wall.open) openWall();
    else syncWall();
    return;
  }
  renderCardSummary();
  $('assets').replaceChildren(...visibleCards().map(lightboxCard));
  renderPaging();
}

function lightboxCard(asset) {
  const cover = coverMaterial(asset);
  const hasArt = Boolean(cover);
  const materialCount = (asset.materials || []).length;
  const videoCount = (asset.materials || []).filter(m => m.kind === 'video').length;
  const card = el('article', `asset-card clickable${hasArt ? ' has-art' : ''}${selected.has(asset.id) ? ' selected' : ''}`);
  card.dataset.assetId = asset.id;
  card.tabIndex = 0;

  const check = el('button', 'card-check');
  check.type = 'button';
  check.hidden = asset.state === 'trashed';
  check.disabled = busy;
  check.setAttribute('aria-pressed', String(selected.has(asset.id)));
  check.setAttribute('aria-label', `選取 ${cardLabel(asset)}`);
  check.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.5 8.2 14.2 15.5 6.8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  check.addEventListener('click', event => {
    event.stopPropagation();
    if (busy) return;
    applyCardSelection(asset.id, {shift: event.shiftKey, fromCheck: true});
  });

  card.addEventListener('mousedown', event => {
    if (event.shiftKey) event.preventDefault();
  });
  card.addEventListener('click', event => {
    if (busy || event.target.closest('button,a,summary,details')) return;
    pressCard(event, asset.id, card);
  });
  card.addEventListener('keydown', event => {
    if (busy || event.target !== card) return;
    if (event.key === 'Enter' || event.key === ' ') {
      pressCard(event, asset.id, card);
    }
  });

  const tags = tagsOf(asset);
  const body = el('div', 'card-content');
  const title = el('h2', '', asset.title || '');
  if (!asset.title) title.hidden = true;
  body.append(title);
  if (!hasArt || !asset.title) {
    const caption = el('div', asset.title ? 'card-caption' : 'card-caption card-caption-only');
    renderBodyInto(caption, asset.body || '', {excerpt: true});
    if (!asset.body) caption.hidden = true;
    body.append(caption);
  }
  if (!hasArt && materialCount) {
    body.append(el('p', 'material-count', `${materialCount} 份素材`));
  }
  const chips = el('div', 'chips');
  for (const tag of tags) chips.append(el('span', 'chip', tag.name));
  if (isUnsorted(asset)) chips.append(el('span', 'chip unsorted', '待歸類'));
  body.append(
    chips,
    el('p', `source-badge${tags.length > 1 ? ' shared' : ''}`, isUnsorted(asset)
      ? '這個 Lightbox 裡還沒有 tag · 待歸類'
      : !tags.length ? '還沒有 tag'
      : tags.length > 1 ? `屬於 ${tags.length} 個 tag · 原檔一份` : `屬於：${tags[0].name}`),
  );
  if (hasArt) {
    card.append(cardArt(asset));
    const onlyFolder = materialCount === 1 && cover.kind === 'folder' && hasMedia(cover);
    const videos = videoCount && videoCount < materialCount ? `，${videoCount} 部影片` : '';
    if (materialCount && !onlyFolder) card.append(el('span', 'cover-count', `${materialCount} 份素材${videos}`));
  }
  card.append(check, body);
  return card;
}

// What the page says of itself: of the wall while it is on, else of home, a list or 待歸類.
function describeView() {
  const {current} = lightbox;
  $('view-kind').textContent = list || unsortedView ? `LIGHTBOX · ${current.name}` : (onWall() ? wall.tags : tagFilter).length ? 'LIGHTBOX · 同時符合' : 'LIGHTBOX';
  if (onWall() && !list && !unsortedView && !wall.tags.length) {
    $('view-description').textContent = '每張卡一格，照它的日子排，新的在上。拉右邊的時間軸，就到想看的那一天；點一張打開。';
    return;
  }
  $('view-description').textContent = list ? list.state === 'trashed' && onWall() ? '勾選幾張一起還原，或點開一張還原至首頁。' : '點開卡片即可還原至首頁。' : unsortedView
    ? '這個 Lightbox 裡還沒有 tag 的卡。點開卡片加標籤，或勾選多張後用上方工具列加上標籤，卡就會離開待歸類。'
    : (onWall() ? wall.tags : tagFilter).length
      ? `只顯示同時有${(onWall() ? wall.tags : tagFilter).map(path => `「${tagAt(path)?.name}」`).join('')}的卡。左側只留這些卡帶的 tag；按「清除」看回全部。`
      : current.tags.length
        ? `疊了 ${current.tags.length} 個 tag（庫）的卡，加上這個 Lightbox 的待歸類。點左側 tag 篩選，再點一個＝同時符合。`
        : '這個 Lightbox 還沒有 tag。點上方「新增資產…」建立卡片，或用左側「＋ 加 tag」把庫疊進來。';
}

function renderLightboxWorkspace(focus = false) {
  forgetFailedView();
  const current = lightbox.current;
  $('entry-page').hidden = true;
  $('workspace-page').hidden = false;
  $('composer').hidden = false;
  $('view-title').textContent = list?.label || (unsortedView ? '待歸類' : current.name);
  describeView();
  if (list && !editorHome) $('composer').hidden = true;
  $('back-stage').hidden = !unsortedView && !list;
  $('remove-vault').hidden = true;
  const rows = current.page?.rows ?? current.tags.reduce((sum, tag) => sum + tag.count, 0);
  const loose = current.page?.unsorted ?? current.unsorted.size;
  $('identity-summary').textContent = unsortedView
    ? `待歸類有 ${loose} 張卡；它們只在這個 Lightbox 裡，這裡沒有任何 tag。`
    : `${rows} 筆 tag 成員列＋${loose} 張待歸類 → ${current.activeCount} 個資產身分。相同 ID 合併為一張卡；原檔仍一份。`;
  pruneSelection();
  renderLightboxNav();
  renderLightboxCards();
  syncSelectionUi();
  captureComposer?.renderTags();
  if (editorHome) renderReaderTags(currentCard(), $('asset-tags'));
  else if (openCardId) { reader.render(currentCard(), true, {keepViewer:true, live:true}); }
  if (openCardId) refreshHistory();
  if (tagMenu) renderTagMenu();
  updateControls();
  followContent();
  if (focus) $('view-title').focus();
}

function toggleTag(path) {
  // The filter belongs to the Lightbox home; from a list or 待歸類 a tag goes there.
  if (onWall() && !list && !unsortedView) {
    closeTagMenu({restoreFocus: false});
    return chooseTags(wall.tags.includes(path) ? wall.tags.filter(p => p !== path) : [...wall.tags, path]);
  }
  if (onWall()) {
    closeTagMenu({restoreFocus: false});
    closeReader({restoreFocus: false});
    clearSelection();
    tagFilter = [path];
    location.hash = '#/home';
    return;
  }
  const next = tagFilter.includes(path) ? tagFilter.filter(p => p !== path) : [...tagFilter, path];
  const there = !list && !unsortedView && pickedThere();
  if (!there) tagFilter = next;
  closeTagMenu({restoreFocus: false});
  closeReader({restoreFocus: false});
  clearSelection();
  // The filter belongs to the Lightbox home; from 待歸類 a tag goes there.
  if (list || unsortedView) location.hash = '#/home';
  else if (there) void changeView({tagFilter: next});
  else renderLightboxWorkspace();
}

// ---- the wall: the cards of the Lightbox themselves, only where the backend declares `find`. ----
// Home, a tag, 待歸類, 封存 and 垃圾桶 are all one wall: a tile for each card, its cover at its own shape, by the day
// the card is of, the newest at the top. 時間待核 and 時間不明 come last.
// `wall.line` is what is laid out: one answer of find/timeline, which gives every card its place and size before any
// of them is read, and the cards read so far. Another answer is another line; what still comes for an earlier one is
// kept there and not shown. How far down one is, is the scroll of the page and nothing else.
// What is chosen is the name in the bar, and `wall.tags` for the sidebar. What is ticked is the page's own `selected`,
// the same set the cards always had.
const wall = {open: false, tags: [], turn: 0, sent: 0, loading: false, failure: null, line: null, back: null, cards: new Map()};
const onWall = () => wall.open;
const canLook = () => Boolean(lightbox?.find && lightbox.current && $('entry-page').hidden);
const root = document.documentElement;
const blockSize = 60, tileGap = 4, dayHeight = 48;
const wallAsks = () => ({
  lightbox: lightbox.current.path,
  query: {name: $('wall-name').value, tags: wall.tags, state: list?.state || 'active', unsorted: unsortedView, everything},
});
// A name that several Lightboxes have comes with the folder each is in.
function boxName(path) {
  const {name} = lightbox.recent.find(box => box.path === path) || lightbox.current;
  const shared = lightbox.recent.filter(box => nameKey(box.name) === nameKey(name)).length > 1;
  return shared ? `${name}（${path.replace(/[\\/][^\\/]*$/, '')}）` : name;
}
const focusLost = () => { const node = document.activeElement; return !node || node === document.body || node.disabled || Boolean(node.closest('[hidden]')); };

// The wall of the view one is in now. Opening a Lightbox, a tag, 待歸類, 封存 or 垃圾桶 all come here.
function openWall() {
  wall.open = true;
  wall.tags = tagFilter = list || unsortedView ? [] : [...tagFilter];
  void askWall();
  drawWall();
}

// The page is then as it was before the wall.
function leaveWall() {
  if (!wall.open) return;
  wall.open = false;
  wall.turn += 1;
  clearTimeout(wall.settling);
  Object.assign(wall, {tags: [], loading: false, failure: null, line: null, back: null, rest: null, point: null, drag: false});
  wall.cards.clear();
  clearTimeout(wall.again);
  $('wall-tools').reset();
  drawWall();
  renderWall();
}

// On the wall the chosen tags are the wall's own. The Lightbox is asked for the same ones, so every count it sends
// is of the cards one is looking at, and 清除 clears both.
function chooseTags(tags) {
  wall.tags = tagFilter = tags;
  void askWall({tag: true});
}

// Read the wall for something that someone did. A card of this Lightbox that it no longer lists and the wall no longer
// has is gone then: the open card goes with it, instead of staying as the one the wall read before. What the wall reads
// by itself never closes a card, as one may be writing in it.
async function askWall(options) {
  if (await readWall(options) && openCardId && !wall.line.places.has(openCardId)
    && !(lightbox.current?.assets || []).some(asset => asset.id === openCardId)) closeReader();
}

// Read the timeline for what is chosen now. What an earlier question still brings is not shown. One stays at the
// card, or else the day, one was at: `wall.back` keeps that while there is no line.
// `wait`: the user is still typing. `tag`: one was chosen. `again`: nobody asked, but times came in (askAgain).
// Answers true when another line is there.
async function readWall({wait = 0, tag = false, again = 0} = {}) {
  const turn = ++wall.turn;
  clearTimeout(wall.again);
  if (!again) {
    wall.loading = true;
    wall.failure = null;
    renderWall();
  }
  if (wait) await new Promise(done => setTimeout(done, wait));
  if (turn !== wall.turn) return;
  wall.sent = sent;
  const asks = wallAsks();
  let answer, failure;
  try {
    ({timeline: answer} = await post('find/timeline', asks));
  } catch (error) { failure = error; }
  if (turn !== wall.turn) return;
  if (again && (!answer || answer.version === wall.line.version)) {
    if (answer) Object.assign(wall.line, {unread: answer.unread, recheck: answer.recheck});
    askAgain(again * 2);
    return;
  }
  const next = answer ? lineOf(answer, asks) : null;
  // Where one is now may not be where one was when this was asked; from nothing, one goes back to before it.
  if (wall.line?.total) wall.back = whereNow(again && next.total ? firstStaying(wall.line, next) : undefined);
  // On a phone the tags are above the wall: who goes up to choose one is still at the day where the wall last rested.
  if (tag && wall.rest && wall.back && !wall.back.inside && window.innerWidth <= 650) Object.assign(wall.back, {inside: true, top: wall.rest});
  wall.loading = false;
  wall.failure = failure;
  forgetDrives(changedDrives(wall.line?.drives, next?.drives));
  wall.line = next;
  const {back} = wall;
  drawWall();
  renderWall();
  if (!answer) {
    if (focusLost()) $('wall-retry').focus({preventScroll: true});
    return;
  }
  if (answer.total) wall.back = null;
  const {places} = wall.line, now = ({id, pos}) => places.get(id) ?? Math.min(pos, answer.total - 1);
  if (back?.inside && answer.total) goTo(places.has(back.top.id) ? offsetOf({...back.top, pos: now(back.top)}) : nearestDay(back.top.day).top);
  else syncWall();
  if (focusLost() && (back?.mark || document.activeElement !== document.body)) {
    if (!back?.mark || !answer.total) barButton().focus({preventScroll: true});
    else if (places.has(back.mark.id)) focusTile(now(back.mark), back.mark.reveal);
    else focusTile(rowAt(wallAt()).first);  // it is not among these: the first in sight
  }
  if (!again) pruneSelection();
  syncSelectionUi();
  askAgain(again * 2);
  return true;
}

// The product reads when each file was taken while the wall is on: `unread` says how much is still to come, `recheck`
// how many files it read before it has yet to look at again. The wall is then asked for again now and then, and settles
// where one is. Few files changed since: for those alone each wait is twice the last one, however long that gets, so
// that even the largest Lightbox is asked for only a few times. The demo knows all its times and says neither.
function askAgain(wait) {
  clearTimeout(wall.again);
  const {unread, recheck} = wall.line || {};
  if (!unread && !recheck) return;
  wait = Math.max(wait, 2000);
  if (unread) wait = Math.min(wait, 30_000);
  wall.again = setTimeout(() => {
    // Not while a hand is on it, nor in a window that nobody sees.
    if (wall.drag || wall.loading || busy || document.hidden) askAgain(wait);
    else void readWall({again: wait});
  }, wait);
}

// ---- a drive that is connected or removed while the wall is on ----
// The product says with each line, and with the Lightbox, which volume every drive was then (`drives`). While the page
// is in sight it asks now and then which they are, which reads no card, and only when one is another does it read the
// Lightbox and the wall again, where one is. The demo has no drives.
const drivesEvery = 2000;
let drivesTimer, askingDrives = false;
// Nothing is under way that what is read now could get in the way of.
const undisturbed = () => Boolean(!document.hidden && wall.line?.drives && !wall.loading && !wall.drag && !busy && !composerSaving && !openingLightbox);
async function followDrives(wait = drivesEvery) {
  clearTimeout(drivesTimer);
  if (askingDrives) return;
  askingDrives = true;
  // Should it never help, as when the two ways of asking disagree or the Lightbox itself is on that drive, it is tried
  // less and less often. What went wrong is not said here: nobody asked, and what one does next will say it.
  let tried = false;
  if (undisturbed()) tried = await readChangedDrives().catch(() => true);
  wait = tried ? Math.min(wait * 2, 30_000) : drivesEvery;
  askingDrives = false;
  drivesTimer = setTimeout(() => void followDrives(wait), wait);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && wall.line?.drives) void followDrives(); });

// The answer brings the open card as another object. What shows it, down to each picture one can press, goes on with
// the object it was made of: that one takes the news and stays the open card.
function tellOpenCard(card) {
  const now = currentCard(), changed = new Set();
  if (!now || now === card) return;
  const become = (old, anew) => {
    for (const key of Object.keys(old)) if (!(key in anew)) delete old[key];
    return Object.assign(old, anew);
  };
  const materials = now.materials.map((anew, at) => {
    const old = card.materials[at];
    if (old?.locator !== anew.locator) return changed.add(anew), anew;
    if (JSON.stringify(old) !== JSON.stringify(anew)) changed.add(become(old, anew));
    if (told.has(anew)) told.add(old);
    return old;
  });
  const moved = materials.length !== card.materials.length || materials.some((material, at) => material !== card.materials[at]);
  const rewritten = moved || card.title !== now.title || card.body !== now.body;
  const {assets} = lightbox.current, at = assets.indexOf(now);
  become(card, {...now, materials: moved ? materials : card.materials});
  if (at >= 0) assets[at] = card;
  if (openRow()) openedRow.card = card;
  if (!changed.size && !rewritten) return;
  redraw(changed);
  if (!editorHome) {
    const place = node => [...reader.sheet.querySelectorAll('button, a, summary')].indexOf(node);
    const focused = document.activeElement, key = focused?.dataset?.mediaKey, was = reader.sheet.contains(focused) ? place(focused) : -1;
    reader.render(card, true, {keepViewer: true, live: true});
    if (!focused?.isConnected && was >= 0) {
      const nodes = [...reader.sheet.querySelectorAll('button, a, summary')];
      (nodes.find(node => key !== undefined && node.dataset.mediaKey === key) || nodes[was])?.focus({preventScroll: true});
    }
  }
  lookAtCard(card);
}

// Answers whether the cards were read again and the drives are still not what they were read with.
async function readChangedDrives() {
  const {line} = wall, card = openCardId, {drives} = await post('drives', {lightbox: line.asks.lightbox});
  const still = () => line === wall.line && card === openCardId && undisturbed();
  if (!still()) return false;
  // What the viewer shows stays, and what it could not show it asks for. The rest comes when it is closed, also when
  // the drive is then as it was at first: `current.drives` no longer says how that was.
  const {current} = lightbox;
  if (reader.lightbox.active) {
    const changed = changedDrives(current.viewerDrives || current.drives, drives);
    if (!changed.length) return false;
    current.viewerDrives = drives;
    for (const start of changed) current.drives[start] = undefined;
    lookAtCard(currentCard());
    return false;
  }
  if (!changedDrives(current.drives, drives).length && !changedDrives(line.drives, drives).length) return false;
  const opened = currentCard();
  if (!await post('lightbox/view', {lightbox: line.asks.lightbox}, {wanted: () => still() && !reader.lightbox.active})) return false;
  if (opened) tellOpenCard(opened);
  await readWall({again: drivesEvery});
  return [lightbox.current, wall.line].some(read => changedDrives(read?.drives, drives).length);
}

// A time that came in takes its card to another day. One stays with the first card in sight that is still of the same.
function firstStaying(line, next) {
  const dayOf = ({sections}, pos) => { const {day, left} = sections.findLast(({first}) => first <= pos); return day || left; };
  for (let pos = tileAt(wallAt()); pos <= line.inSight[1]; pos++) {
    const now = next.places.get(line.ids[pos]);
    if (now !== undefined && dayOf(line, pos) === dayOf(next, now)) return pos;
  }
}

// One answer of find/timeline with the cards read so far, `rows`, by place. `blocks` says what became of each run of
// `blockSize` of them that was asked for: 'asked', 'here' or 'failed'.
function lineOf(answer, asks) {
  let first = 0;
  const ids = answer.days.flatMap(({ids}) => ids), places = new Map(ids.map((id, pos) => [id, pos]));
  const sections = answer.days.map(({day, left, hours, ratios}) => ({day, left, hours, ratios, first: (first += ratios.length) - ratios.length}));
  const line = {...answer, asks, ids, places, sections, rows: [], blocks: new Map(),
    yearly: new Set(sections.filter(({day}) => day).map(({day}) => day.slice(0, 4))).size > 1};
  layOut(line);
  return line;
}

const blockOf = pos => Math.floor(pos / blockSize);
function readRows(line, first, last) {
  for (let block = blockOf(Math.max(0, first)); block <= blockOf(Math.min(last, line.total - 1)); block++) {
    if (!line.blocks.has(block)) void readBlock(line, block);
  }
}
async function readBlock(line, block) {
  const from = block * blockSize;
  line.blocks.set(block, 'asked');
  let stale = false;
  try {
    const {items} = await post('find/items', {...line.asks, version: line.version, from, count: blockSize});
    items.forEach((row, n) => {
      if (looks.size || looking.size) keepLooks(row.card);
      // A card that is as it was is not drawn anew.
      const before = wall.cards.get(row.key);
      if (JSON.stringify(before) === JSON.stringify(row)) row = before;
      line.rows[from + n] = row;
      wall.cards.set(row.key, row);
      if (row.key === openCardId) openedRow = row;
      // The card comes with the tags of the open Lightbox that list it, so the page says the same of it everywhere.
      for (const tag of lightbox.current.tags) row.tags.includes(tag.path) ? tag.members.add(row.key) : tag.members.delete(row.key);
      row.unsorted ? lightbox.current.unsorted.add(row.key) : lightbox.current.unsorted.delete(row.key);
    });
    line.blocks.set(block, 'here');
  } catch (error) {
    line.blocks.set(block, 'failed');
    stale = error.code === 'STALE';
  }
  if (line !== wall.line) return;
  if (stale) return wall.loading ? undefined : readWall();
  fillTiles();
  // These cards are now known: what the tag menu says of them is drawn anew.
  if (tagMenu && !busy) renderTagMenu();
  renderProblem();
}

// ---- where everything is on the wall ----
// What sticks to the top of the screen: the bar of the wall, and over it the selection bar of the header while cards
// are ticked. The wall begins under both, so both are taken off the height the middle area has.
const stuckHeader = () => {
  const head = document.querySelector('header');
  return head.classList.contains('selecting') ? head.getBoundingClientRect().height : 0;
};
const barHeight = () => $('wall-bar').getBoundingClientRect().height + stuckHeader();
// The last of `list` that starts at or above `offset`.
function lastFrom(list, offset) {
  let low = 0, high = list.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (list[middle].top <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}
// The first of the bands that begin at that same place, which in columns can be several days: a card of the earliest
// of them is as much in sight as one of the last.
function firstFrom(list, offset) {
  let index = lastFrom(list, offset);
  while (index > 0 && list[index - 1].top === list[index].top) index--;
  return index;
}

// The middle area is the window without the sidebar, the bar and the timeline. Wider than tall: rows, each exactly as
// wide as the wall. Taller than wide: columns of one width, each tile as high as its own picture makes it. Either way
// the days run on with one gap between all tiles, as on a wall of pictures, and a line of the bar says which day one
// is at. Only 時間待核 and 時間不明, which are of no day, start under a heading of their own.
// `reach` is how far down one can go: every day can come to the top.
function layOut(line) {
  $('wall-when').hidden = !line.total;
  // Ticking a card takes a slice off the screen, but does not turn columns into rows.
  const width = $('assets').clientWidth, view = window.innerHeight - barHeight(), columns = view + stuckHeader() > width;
  const narrow = width < 600, tall = narrow ? 112 : 196;
  $('assets').classList.toggle('narrow', narrow);
  $('assets').classList.toggle('in-columns', columns);
  const rows = [], tiles = [];
  const top = (columns ? layOutColumns : layOutRows)(line, {width, tall, title: dayHeight, tiles, rows});
  const reach = Math.max(top - view, line.sections.at(-1)?.top || 0);
  // How far down the bands up to each one go, which only grows: in columns a day runs on under the days after it, so
  // the earliest day a card of which can still be in sight is found by halving this, not by walking back.
  let deepest = -Infinity;
  const deep = rows.map(row => (deepest = Math.max(deepest, row.reach)));
  Object.assign(line, {width, view, columns, tiles, rowList: rows, deep, reach, height: reach + view});
}
// How many cards each row takes, so that every row fills the width and all are as near to `tall` as they can be.
// The last row is chosen with the others, so it is full as well. Only cards too few for one row leave a rest.
function rowsOf(shapes, {width, tall}) {
  const best = [{cost: 0}], most = tall * 2;
  for (let end = 1; end <= shapes.length; end++) {
    let sum = 0;
    for (let from = end - 1; from >= 0; from--) {
      sum += shapes[from];
      const full = (width - tileGap * (end - from - 1)) / sum;
      if (full < tall / 2 && from < end - 1) break;
      const cost = best[from].cost + Math.log(full / tall) ** 2 + (full > most ? 100 : 0);
      if (!best[end] || cost < best[end].cost) best[end] = {cost, from, height: Math.min(full, most)};
    }
  }
  const rows = [];
  for (let end = shapes.length; end; end = best[end].from) rows.unshift({from: best[end].from, end, height: best[end].height});
  return rows;
}
function layOutRows(line, {width, tall, title, tiles, rows}) {
  const dated = line.sections.filter(section => !section.left), runs = [dated, ...line.sections.filter(section => section.left).map(section => [section])];
  let top = 0;
  for (const run of runs) {
    const [{left} = {}] = run, shapes = run.flatMap(section => section.ratios.map(shapeOf));
    if (left) {
      run[0].top = top += rows.length ? 20 : 0;
      top += title;
    }
    for (const {from, end, height} of rowsOf(shapes, {width, tall})) {
      const first = tiles.length;
      let at = 0;
      for (const shape of shapes.slice(from, end)) {
        tiles.push({row: rows.length, left: at, top, width: shape * height, height});
        at += shape * height + tileGap;
      }
      rows.push({top, height, first, reach: top + height});
      top += height + tileGap;
    }
  }
  // A day begins at the row its first card is in, which can be the row the day before ends in.
  // `mark` is where the timeline marks it: as far down that row as its card is along it, so that every day has its own.
  for (const section of dated) {
    const tile = tiles[section.first];
    section.top = tile.top;
    section.mark = tile.top + tile.height * tile.left / width;
  }
  return top;
}
// Columns of one width, each card as high as its own picture: every dated card goes to the shortest column and the
// days run on, with no gap and no heading of their own; the label at the top left says which day one is at.
// 時間待核 and 時間不明 start again under a heading, as they are of no day.
function layOutColumns(line, {width, tall, title, tiles, rows}) {
  // On a phone two columns, so a tile is wide enough to show the name of its card.
  const count = Math.min(width < 600 ? 2 : 6, Math.max(1, Math.round((width + tileGap) / (tall + tileGap))));
  const span = (width - tileGap * (count - 1)) / count;
  let bottoms = Array(count).fill(0), reached = 0, bandTop = -Infinity;
  const place = hundredths => {
    let at = 0;
    for (let n = 1; n < count; n++) if (bottoms[n] < bottoms[at] - .5) at = n;
    const height = span / shapeOf(hundredths), top = bottoms[at];
    tiles.push({row: rows.length, left: at * (span + tileGap), top, width: span, height});
    bottoms[at] = top + height + tileGap;
    return top;
  };
  for (const section of line.sections) {
    const first = tiles.length;
    if (section.left) {
      section.top = reached = Math.max(...bottoms) + 20;
      bottoms = Array(count).fill(section.top + title);
    }
    const tops = section.ratios.map(place);
    // A day begins where its first card is, but never above the day before it. `reach` is how far its cards go down,
    // which in columns is past the days after it.
    if (!section.left) section.top = section.mark = reached = Math.max(reached, Math.min(...tops));
    // A day of many cards is as long as many screens. It is laid out in bands of a few rows, so that drawing what is
    // near the screen does not mean drawing the whole day.
    const band = Math.max(count * 3, 1);
    for (let from = 0; from < Math.max(tiles.length - first, 1); from += band) {
      const part = tiles.slice(first + from, first + from + band);
      // A band begins where its first card does, not where its last one does, or cards wholly on the screen would
      // fall outside what the wall calls in sight and the arrow keys would snap back. The places may only grow,
      // since they are searched by halving.
      bandTop = Math.max(bandTop, from ? Math.min(...part.map(tile => tile.top)) : section.top);
      rows.push({top: bandTop, height: 0, first: first + from,
        reach: Math.max(section.top, ...part.map(tile => tile.top + tile.height))});
      // Each card knows the band it is in, which is what says where it is and what is beside it on the way of Tab.
      for (const tile of part) tile.row = rows.length - 1;
    }
  }
  const end = Math.max(0, ...bottoms);
  rows.forEach((row, n) => { row.height = (rows[n + 1]?.top ?? end) - row.top; });
  return end;
}
const shapeOf = hundredths => Math.min(3, Math.max(.5, hundredths / 100));
// How far down one is with the card at `pos` at the top, that much under the edge, or that share of it above.
function offsetOf({pos, under, share}) {
  const {top, height} = wall.line.tiles[pos];
  return top - under + Math.min(share * height, height - 3);
}

// How far down the wall the top of the screen is; `from` is less than nothing while the wall starts further down.
const scrolled = () => barHeight() - $('assets').getBoundingClientRect().top;
const wallAt = () => Math.min(Math.max(scrolled(), 0), wall.line.reach);
function goTo(at, options) {
  wall.point = null;
  root.scrollTop += Math.min(Math.max(at, 0), wall.line.reach) - scrolled();
  syncWall(options);
}

// The first band one sees at `at`: not one of which only a hair is left, as a scroll is rounded.
function rowAt(at) {
  const {rowList} = wall.line, index = lastFrom(rowList, at), row = rowList[index];
  return row.top + row.height > at + 2 ? row : rowList[index + 1] || row;
}
// The first card one sees at `at`, in the order of the days. In columns a day runs on into the next, so a card of
// the day before can still be on the screen: the search begins a screen higher.
// The first band whose own cards reach past `at`, which in columns can be of an earlier day than the band at `at`.
function firstReaching(at) {
  const {deep} = wall.line;
  let low = 0, high = deep.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (deep[middle] > at) high = middle;
    else low = middle + 1;
  }
  return low;
}
function tileAt(at) {
  const {rowList, tiles, total, columns} = wall.line;
  let index = lastFrom(rowList, Math.max(at, 0));
  // A day before this one may still be on the screen, but never one from above what the wall draws: what it names
  // is a card that is there.
  if (columns) index = Math.min(index, Math.max(firstReaching(at + 2), firstFrom(rowList, at - wall.line.view)));
  const band = rowList[index], next = rowList[lastFrom(rowList, Math.max(at, 0)) + 1]?.first ?? total;
  const end = columns ? total : next, under = at + wall.line.view;
  for (let pos = band.first; pos < end; pos++) {
    const tile = tiles[pos];
    if (tile.top + tile.height > at + 2 && tile.top < under) return pos;
  }
  return Math.min(next, total - 1);
}
// Its date and hour. A row can hold the end of one day and the start of the next: `to` is the day of its last card,
// where that is another, and `count` how many cards those days have.
function whenAt(at) {
  const {sections, rowList, tiles, columns, total} = wall.line, first = tileAt(at), index = sections.findLastIndex(section => section.first <= first), section = sections[index];
  let left = first - section.first;
  const [hour] = section.hours.find(([, count]) => (left -= count) < 0) || [];
  const end = (rowList[tiles[first].row + 1]?.first ?? total) - 1, last = columns ? index : sections.findLastIndex(({first}) => first <= end);
  return {index, day: section.day, left: section.left, hour, ...last > index && {to: sections[last].day},
    count: sections.slice(index, last + 1).reduce((sum, {ratios}) => sum + ratios.length, 0)};
}
// Which day one has come to: the last whose first card is at or above the top edge. In columns a day runs on into
// the next, so this is not the day of the card one sees, which whenAt() gives.
function sectionAt(at) {
  const {sections} = wall.line;
  let index = 0;
  while (index + 1 < sections.length && sections[index + 1].top <= at + 2) index++;
  // Days can start at the same place. They are one place, and the earliest of them names it.
  while (index > 0 && sections[index - 1].top === sections[index].top) index--;
  return index;
}
function nearestDay(day) {
  const {sections} = wall.line;
  return sections.find(section => section.day === day) || day && sections.find(section => section.day && section.day < day)
    || sections.findLast(section => section.day) || sections[0];
}
const weekdays = '日一二三四五六';
function dayText(day, {weekday = false} = {}) {
  if (!day) return '時間不明';
  const [year, month, date] = day.split('-').map(Number);
  return `${wall.line.yearly ? `${year}年` : ''}${month}月${date}日${weekday ? ` 週${weekdays[new Date(day).getUTCDay()]}` : ''}`;
}
const hourText = hour => hour === undefined ? '' : hour % 12 ? ` ${hour < 12 ? '上午' : '下午'}${hour % 12}時` : hour ? ' 中午12時' : ' 午夜12時';

const whenText = ({day, left, hour, to}, options) => left || dayText(day, options) + (to ? `–${dayText(to, options)}` : hourText(hour));

// Where one is: the first card below the top edge and how far below, and the card with the focus.
function whereNow(pos = tileAt(wallAt())) {
  const {line} = wall;
  if (!line.total) return null;
  const at = wallAt(), place = pos => ({pos, id: line.ids[pos], day: line.sections.findLast(section => section.first <= pos).day});
  const {top, height} = line.tiles[pos];
  const focused = document.activeElement?.closest('.wall-tile')?.dataset.pos;
  const mark = focused ? place(Number(focused)) : null;
  return {inside: scrolled() >= -1, top: {...place(pos), under: Math.max(0, top - at), share: Math.max(0, at - top) / height}, mark};
}

// ---- the wall as it is seen ----
// Draws the tiles within a screen of what is in sight, and reads their files. After a leap it waits a moment, as the
// next leap may follow: on the way past, nothing is read. `now`: this is where one wants to be.
function syncWall({now = false} = {}) {
  const {line} = wall;
  if (!line?.total) return;
  if ($('assets').clientWidth !== line.width || window.innerHeight - barHeight() !== line.view) {
    // Size after size, as a window is dragged, it is the same photo that stays at the top.
    const {top, inside} = wall.held?.line === line && wall.held.scroll === root.scrollTop ? wall.held : whereNow();
    const {width, columns} = line;
    layOut(line);
    // Only the bar or the height of the window changed: every card is where it was, and so is the page.
    const same = width === line.width && columns === line.columns;
    // The same tiles in other places, so the one with the focus keeps it.
    $('assets').style.height = `${line.height}px`;
    for (const node of $('assets').children) {
      if (node.dataset.pos) placeTile(node, line);
      else node.style.top = `${line.sections[node.dataset.day.slice(4)].top}px`;
    }
    wall.at = wall.marked = undefined;
    if (inside && !same) root.scrollTop += offsetOf(top) - scrolled();
    wall.held = {line, top, inside, scroll: root.scrollTop};
  }
  const at = wallAt(), {view, rowList, sections} = line;
  const range = (from, to) => [rowList[firstFrom(rowList, from)].first, (rowList[lastFrom(rowList, to) + 1]?.first ?? line.total) - 1];
  const [first, last] = range(at - view, at + 2 * view);
  wall.leaping = wall.drag && (Math.abs(at - wall.at) > view || at === wall.at && wall.leaping);
  const had = new Map([...$('assets').children].map(node => [node.dataset.pos ?? node.dataset.day, node])), wanted = [];
  const kept = wall.keep ?? posOf(document.activeElement?.closest('.wall-tile'));
  const add = pos => {
    wanted.push(had.get(String(pos)) || wallTile(pos));
  };
  if (kept < first) add(kept);
  sections.forEach((section, index) => {
    const end = section.first + section.ratios.length, out = end <= first || section.first > last;
    if (!out && section.first >= first && section.left) wanted.push(had.get(`day-${index}`) || dayTitle(section, index));
    if (out) return;
    for (let pos = Math.max(first, section.first); pos < end && pos <= last; pos++) add(pos);
  });
  if (kept > last) add(kept);
  const keep = new Set(wanted);
  for (const node of had.values()) if (!keep.has(node)) node.remove();
  let next = $('assets').firstChild;
  for (const node of wanted) node === next ? next = next.nextSibling : $('assets').insertBefore(node, next);

  if (!wall.drag || at !== wall.at) {
    clearTimeout(wall.passing);
    wall.passing = wall.drag && setTimeout(() => { wall.passing = null; wall.leaping = false; if (wall.line) fillTiles(); }, 80);
  }
  fillTiles();
  if (at !== wall.at || now) {
    clearTimeout(wall.settling);
    const leap = !now && Math.abs(at - wall.at) > view;
    const read = () => {
      wall.settling = null;
      readRows(line, ...range(at, at + view));
      readRows(line, first, last);
    };
    wall.at = at;
    if (leap) wall.settling = setTimeout(read, 80);
    else read();
  }
  if (kept >= 0) readRows(line, kept, kept);
  line.inSight = range(at, at + view);
  tabStops(kept);
  renderProblem();
  syncTimeline(at);
}

// Tab goes from the timeline to the first card in sight, on through those after it, and Shift+Tab from the first back to
// the timeline, in the order of the days. What is drawn above and further below is not on the way, or the browser
// would move the wall to it.
function tabStops(focused) {
  const {line, at} = wall, {rowList, view, tiles, inSight: [, last]} = line, seen = rowAt(at), above = lastFrom(rowList, at - 1);
  const whole = rowList[rowList[above].top < at - 1 ? above + 1 : above] || seen;
  if (line.columns) {
    // The days run on, and their cards do not start together: begin at the first card wholly in sight.
    let stop = tileAt(at);
    while (stop < line.total - 1 && tiles[stop].top < at - 1) stop++;
    line.stop = stop;
  } else line.stop = (whole.top < at + view ? whole : seen).first;
  const end = rowList[tiles[Math.max(last, focused || 0)].row + 2]?.first ?? line.total;
  const tab = (node, on) => { node.tabIndex = on ? 0 : -1; };
  for (const node of $('assets').children) {
    const pos = posOf(node);
    if (!(pos >= 0)) continue;
    const on = pos >= line.stop && pos < end;
    tab(node, on);
    // The tick of a card that is not on the way is not either.
    for (const button of node.querySelectorAll('button')) tab(button, on);
  }
}
// The place of the card a tile of the wall is.
const posOf = node => Number(node?.dataset.pos ?? NaN);
// The card beside `pos`, or the one above or under it, by where they are on the screen.
function besides(key, pos) {
  const {tiles, total} = wall.line, step = {ArrowLeft: -1, ArrowRight: 1}[key];
  if (step) return Math.min(Math.max(pos + step, 0), total - 1);
  const here = tiles[pos], up = key === 'ArrowUp', middle = ({left, width}) => left + width / 2;
  // In columns a card has one above it and one below it in its own column: there, that is where Up and Down go.
  const column = wall.line.columns ? tile => Math.abs(tile.left - here.left) < 1 : () => true;
  for (const mine of [true, false]) {
    let nearest = -1;
    for (let n = 0; n < total; n++) {
      const tile = tiles[n];
      if (mine && !column(tile)) continue;
      if (up ? tile.top + tile.height > here.top + 2 : tile.top < here.top + here.height - 2) continue;
      if (nearest < 0) { nearest = n; continue; }
      const best = tiles[nearest];
      // The nearest band that way, and in it the one whose middle is nearest.
      const closer = up ? tile.top > best.top + 2 : tile.top < best.top - 2;
      const same = Math.abs(tile.top - best.top) <= 2;
      if (closer || (same && Math.abs(middle(tile) - middle(here)) < Math.abs(middle(best) - middle(here)))) nearest = n;
    }
    if (nearest >= 0) return nearest;
  }
  return pos;
}
$('assets').addEventListener('focusin', () => { if (onWall()) syncWall(); });
$('assets').addEventListener('keydown', event => {
  const {key} = event, {line} = wall;
  if (!onWall() || !line?.total || event.altKey || event.ctrlKey || event.metaKey || !/^Arrow(Up|Down|Left|Right)$/.test(key)) return;
  const tile = event.target.closest('.wall-tile');
  if (!tile || event.target !== tile) return;
  // Out of sight is what bringIn() calls so: in columns a high card of the band above still reaches into the screen.
  const pos = posOf(tile), {top, height} = line.tiles[pos], at = scrolled(), away = top + height <= at + 2 || top >= at + line.view - 2;
  event.preventDefault();
  focusTile(away ? line.stop : besides(key, pos), true);
});

// Another line, or none: nothing of the earlier one stays. But the product's answers take a while, and there (`unread`)
// the tiles of cards that the next line has too stay until those are read, or the wall would blink.
// The page ends where the wall does, which is as high as what is left of the screen under the bar even when there is
// nothing on it.
function drawWall() {
  for (const node of [...$('assets').children]) {
    const pos = wall.line?.unread === undefined ? undefined : wall.line.places.get(node.dataset.assetId);
    if (pos === undefined) { node.remove(); continue; }
    node.dataset.pos = pos;
    node.classList.add('waiting');
    placeTile(node, wall.line);
  }
  $('assets').style.height = onWall() ? `${wall.line?.height ?? window.innerHeight - barHeight()}px` : '';
  wall.at = wall.marked = undefined;
}

function dayTitle({day, left, ratios, top}, index) {
  const title = el('h2', 'wall-day', left || dayText(day, {weekday: true}));
  title.append(el('small', '', `${ratios.length} 張`));
  title.dataset.day = `day-${index}`;
  title.style.top = `${top}px`;
  return title;
}

function placeTile(tile, {tiles}) {
  const {left, top, width, height} = tiles[tile.dataset.pos];
  Object.assign(tile.style, {top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px`});
}

// One card of the wall. It is the same `.asset-card` the page has always had, with the same tick and the same
// click: the cover fills it, and the name is over the bottom while the pointer or the focus is on it.
function wallTile(pos) {
  const tile = el('article', 'asset-card clickable wall-tile waiting');
  tile.dataset.pos = pos;
  tile.tabIndex = -1;
  tile.setAttribute('aria-label', '還沒載入');
  placeTile(tile, wall.line);
  const id = () => tile.dataset.assetId;
  tile.addEventListener('mousedown', event => { if (event.shiftKey) event.preventDefault(); });
  tile.addEventListener('click', event => {
    if (busy || !id() || event.target.closest('button,a,summary,details')) return;
    pressCard(event, id(), tile);
  });
  tile.addEventListener('keydown', event => {
    if (busy || !id() || event.target !== tile || !['Enter', ' '].includes(event.key)) return;
    pressCard(event, id(), tile);
  });
  return tile;
}

const timeStates = {known: '時間有依據', unverified: '時間待核', unknown: '時間不明'};
// What is read is drawn, but nothing while one leaps from screen to screen.
function fillTiles() {
  for (const tile of $('assets').querySelectorAll('.wall-tile.waiting')) {
    const pos = Number(tile.dataset.pos), card = wall.line.rows[pos]?.card;
    // A clip is not started while a drag passes it, and nothing is drawn while one leaps from screen to screen.
    if (!wall.passing || !wall.leaping && card && coverMaterial(card)?.kind !== 'video') fillTile(tile, pos);
  }
}
const drawnFrom = new WeakMap();
function fillTile(tile, pos) {
  const item = wall.line.rows[pos];
  if (!item) return;
  const {card: asset, time, tags, unsorted} = item;
  tile.classList.remove('waiting');
  if (drawnFrom.get(tile) === item) return;
  drawnFrom.set(tile, item);
  tile.dataset.key = tile.dataset.assetId = asset.id;
  tile.replaceChildren(...tileFace(asset, item));
  // What is drawn now joins the way of Tab exactly where its tile is.
  for (const button of tile.querySelectorAll('button')) button.tabIndex = tile.tabIndex;
  const name = cardLabel(asset), materials = asset.materials || [], count = materials.length;
  const videos = materials.filter(m => m.kind === 'video').length;
  // Why the cover cannot be shown is told in words too, also when that is found out later.
  const note = () => tile.querySelector('.l1 .still-note')?.textContent || '';
  const describe = () => {
    tile.title = [name, [time.local, timeStates[time.state]].filter(Boolean).join(' · '), count > 1 ? `${count} 份素材` : '', note()].filter(Boolean).join('\n');
    tile.setAttribute('aria-label', [name, time.local, time.state === 'unverified' && timeStates.unverified,
      count && `${count} 份素材${videos && videos < count ? `，${videos} 部影片` : ''}`, note(), unsorted && '待歸類',
      ...tags.map(path => tagAt(path)?.name).filter(Boolean)].filter(Boolean).join('，'));
  };
  describe();
  views.set(tile, () => describe());
  tile.classList.toggle('selected', selected.has(asset.id));
}

// What is inside a tile: the cover at its own shape, a stack where the card has more than one picture,
// the name over the bottom, the tick at the top left, and what the card is besides.
function tileFace(asset, {time, unsorted}) {
  const materials = asset.materials || [], pictures = materials.filter(m => m.kind === 'image' || m.kind === 'video');
  const shown = [coverMaterial(asset), ...pictures].filter((m, n, all) => m && all.indexOf(m) === n);
  // The cover comes first, so it is the card's picture everywhere; the ones behind are turned a little and
  // spread when the pointer is on the card. A material that is no picture takes a layer with its name on it, so a
  // card of a photo and a document looks like the two it is.
  const covers = [...shown, ...materials.filter(m => !shown.includes(m))].slice(0, 3);
  const stage = el('div', `stack-stage${materials.length > 1 ? ' stacked' : ''}`);
  (covers.length ? covers : [null]).forEach((material, n) => {
    const layer = el('div', `stack-layer l${n + 1}`);
    if (material && shown.includes(material)) layer.append(cardArt(asset, material));
    else {
      // A card with no picture at all is its own title; where there are pictures, a material that is none says its name.
      layer.classList.add('no-picture');
      layer.textContent = shown.length ? material.name : n ? '' : cardLabel(asset);
    }
    stage.append(layer);
  });
  const nodes = [stage, el('span', 'wall-name', cardLabel(asset))];
  if (materials.length > 1) nodes.push(el('span', 'stack-count', `${materials.length}`));
  // At the top right, ? for a time that only a file's own clock says.
  if (time.state === 'unverified') nodes.push(el('span', 'wall-unsure', '?'));
  const title = el('h2', '', asset.title || '');
  if (!asset.title) title.hidden = true;
  // What the card says is in the open card and in the tile's own label; this stays for the sidebar's counting.
  const body = el('div', 'card-content');
  body.setAttribute('aria-hidden', 'true');
  body.append(title);
  if (!asset.title) {
    const caption = el('div', 'card-caption card-caption-only');
    renderBodyInto(caption, asset.body || '', {excerpt: true});
    if (!asset.body) caption.hidden = true;
    body.append(caption);
  }
  const chips = el('div', 'chips');
  for (const tag of tagsOf(asset)) chips.append(el('span', 'chip', tag.name));
  if (unsorted) chips.append(el('span', 'chip unsorted', '待歸類'));
  body.append(chips, el('p', 'source-badge', unsorted ? '這個 Lightbox 裡還沒有 tag · 待歸類'
    : !tagsOf(asset).length ? '還沒有 tag' : tagsOf(asset).length > 1 ? `屬於 ${tagsOf(asset).length} 個 tag · 原檔一份` : `屬於：${tagsOf(asset)[0].name}`));
  nodes.push(tileCheck(asset), body);
  return nodes;
}

// The tick at the top left. It picks the card, and the selection bar of the header acts on what is picked.
function tileCheck(asset) {
  const check = el('button', 'card-check');
  check.type = 'button';
  check.disabled = busy;
  check.setAttribute('aria-pressed', String(selected.has(asset.id)));
  check.setAttribute('aria-label', `選取 ${cardLabel(asset)}`);
  check.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.5 8.2 14.2 15.5 6.8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  check.addEventListener('click', event => {
    event.stopPropagation();
    if (busy) return;
    applyCardSelection(asset.id, {shift: event.shiftKey, fromCheck: true});
  });
  return check;
}

// The focus alone never moves the wall. What gets it comes in, by the least way, only when nothing of it is in sight.
function bringIn({top, height}) {
  const {view} = wall.line, at = scrolled(), above = top + height <= at + 2, below = top >= at + view - 2;
  if (!above && !below) return syncWall();
  wall.point = null;
  root.scrollTop += (above || height > view ? top : top + height - view) - at;  // not goTo(): the wall may start further down
  syncWall({now: true});
}
function focusTile(pos, reveal) {
  wall.keep = pos;
  if (reveal) bringIn(wall.line.tiles[pos]);
  else syncWall();
  $('assets').querySelector(`[data-pos="${pos}"]`)?.focus({preventScroll: true});
  wall.keep = undefined;
}

// ---- the timeline: the whole wall in the height of the screen ----
const shareOf = top => wall.line.reach ? top / wall.line.reach : 0;
function drawTimeline(height) {
  const {sections, rowList, tiles} = wall.line, dated = sections.filter(({day}) => day), left = sections.filter(({day}) => !day);
  const days = dated.length && (Date.parse(dated[0].day) - Date.parse(dated.at(-1).day)) / 86_400_000;
  // How much of 2026-07-19 a label stands for, and how much a tick. Between the labels of days are the hours.
  const [label, tick] = days <= 31 ? [10, 0] : wall.line.yearly ? [4, 7] : [7, 10];
  // An hour of the last screen, which cannot come to the top, has no place on the timeline and no tick.
  // Two of no day that are close together: the first moves up, so that both can be read.
  const y = ({mark, top}) => shareOf(Math.min(mark ?? top, wall.line.reach)) * height, leftAt = left.map((section, n) => Math.max(0, y(section) - Math.max(0, left[n + 1] ? 20 - y(left[n + 1]) + y(section) : 0)));
  const marks = [], end = left.length ? leftAt[0] : Infinity;
  const mark = (place, text = '', at = y(place)) => {
    const node = el('span', text && 'named', text);
    node.style.top = `${at / (height || 1) * 100}%`;
    marks.push(node);
  };
  let named = -Infinity, ticked = -Infinity, last = '';
  for (const section of dated) {
    const {day} = section, at = y(section), [year, month, date] = day.split('-').map(Number);
    const starts = day.slice(0, label) !== last.slice(0, label) && at - named >= 20 && end - at >= 20;
    if (starts) mark(section, {4: `${year}`, 7: `${month}月`, 10: `${month}/${date}`}[label]);
    else if ((!tick || day.slice(0, tick) !== last.slice(0, tick)) && at - ticked >= 4) mark(section);
    else continue;
    if (starts) named = at;
    ticked = at;
    last = day;
    let pos = section.first;
    for (const [, count] of tick ? [] : section.hours) {
      const row = rowList[tiles[pos].row];
      if (row.top <= wall.line.reach && y(row) - ticked >= 6 && end - y(row) >= 6) {
        mark(row);
        ticked = y(row);
      }
      pos += count;
    }
  }
  // 時間待核 and 時間不明 are two places of their own, and each mark says which.
  left.forEach((section, n) => mark(section, (section.left || '時間不明').replace(/^時間/, ''), leftAt[n]));
  $('timeline-marks').replaceChildren(...marks);
}

function syncTimeline(at = wallAt()) {
  const {line} = wall, bar = barHeight(), timeline = $('timeline');
  // Under the pointer that drags it, it keeps its place and size.
  const height = wall.drag ? parseFloat(timeline.style.height) : Math.max(0, window.innerHeight - Math.max(bar, $('assets').getBoundingClientRect().top));
  if (wall.marked !== height) {
    wall.marked = height;
    if (!wall.drag) Object.assign(timeline.style, {top: `${bar}px`, height: `${height}px`});
    drawTimeline(height);
  }
  const here = whenAt(at), pointed = wall.point ?? shareOf(at);
  // The days run on with no heading, so a line of the bar says which day one is at and how many cards it has.
  $('wall-when').textContent = `${whenText({...here, hour: undefined}, {weekday: true})} · ${here.count} 張`;
  $('timeline-now').style.top = `${shareOf(at) * 100}%`;
  $('timeline-label').style.top = `${pointed * 100}%`;
  $('timeline-label').textContent = whenText(wall.point == null ? here : whenAt(wall.point * line.reach));
  timeline.setAttribute('aria-valuemax', line.sections.length - 1);
  timeline.setAttribute('aria-valuenow', here.index);
  timeline.setAttribute('aria-valuetext', whenText(here, {weekday: true}));
}

const pointAt = ({clientY}) => { const {top, height} = $('timeline-track').getBoundingClientRect(); return Math.min(1, Math.max(0, (clientY - top) / (height || 1))); };
// The label is at the pointer until the wall itself moves, by a drag, the keys or the wheel: then it is where one is.
function pointTo(event, options) {
  const share = pointAt(event);
  if (wall.drag) return goTo(share * wall.line.reach, options);
  wall.point = share;
  syncTimeline();
}
// Only the finger that began a drag moves or ends it.
$('timeline').addEventListener('pointerdown', event => {
  if (event.button || wall.drag || !wall.line?.total) return;
  wall.finger = event.pointerId;
  $('timeline').setPointerCapture(event.pointerId);
  syncTimeline();  // the page above it may have changed without a scroll
  $('timeline').style.top = `${window.innerHeight - wall.marked}px`;  // where it is now, also when the wall has come up to the bar
  wall.drag = true;
  $('timeline').classList.add('dragging');
  pointTo(event, {now: true});
});
$('timeline').addEventListener('pointermove', event => { if (wall.line?.total && !(wall.drag && event.pointerId !== wall.finger)) pointTo(event); });
$('timeline').addEventListener('lostpointercapture', () => {
  wall.drag = false;
  wall.marked = undefined;
  $('timeline').classList.remove('dragging');
  syncWall({now: true});
});
// A finger that is gone leaves the timeline hovered.
$('timeline').addEventListener('pointerenter', event => $('timeline').classList.toggle('by-touch', event.pointerType === 'touch'));
$('timeline').addEventListener('pointerleave', () => {
  if (wall.drag) return;
  wall.point = null;
  if (wall.line?.total) syncTimeline();
});
$('timeline').addEventListener('keydown', event => {
  if (!wall.line?.total || event.altKey || event.ctrlKey || event.metaKey) return;
  const {sections} = wall.line, index = sectionAt(wallAt()), month = n => (sections[n]?.day || '').slice(0, 7);
  const monthOf = n => sections.findIndex((_, m) => month(m) === month(n)), start = monthOf(index), next = sections.findIndex((section, n) => n > index && month(n) !== month(n - 1) && section.top > sections[index].top);
  // The days run on, so some start at the same place: the next day one can go to is the next place.
  const below = sections.findIndex((section, n) => n > index && section.top > sections[index].top);
  const to = {ArrowDown: below < 0 ? sections.length : below, ArrowUp: index - 1, PageDown: next < 0 ? sections.length : next, PageUp: start < index ? start : monthOf(Math.max(start - 1, 0)), Home: 0, End: sections.length}[event.key];
  if (to === undefined) return;
  event.preventDefault();
  const top = sections[Math.max(to, 0)]?.top ?? wall.line.reach;  // after the last day comes the end of the wall
  if (!/Up$/.test(event.key) || top < scrolled()) goTo(top, {now: true});  // above the wall there is no earlier day
});
let wallFrame, stillMoving;
function wallMoved() {
  placeWallBar();
  if (!wall.line?.total) return;
  $('timeline').classList.add('moving');
  clearTimeout(stillMoving);
  stillMoving = setTimeout(() => {
    $('timeline').classList.remove('moving');
    if (wall.line?.total && scrolled() >= -1) wall.rest = whereNow().top;
  }, 1200);
  wallFrame ||= requestAnimationFrame(() => { wallFrame = 0; syncWall(); });
}
window.addEventListener('scroll', () => {
  wall.point = null;
  wallMoved();
}, {passive: true});
window.addEventListener('resize', wallMoved);

// A button that is there and on, for the focus when what had it is gone.
const barButton = () => {
  const node = $('wall-name');
  return !node.disabled && !node.closest('[hidden]') && !node.closest('[inert]') ? node : (openCardId && $('close-asset')) || $('view-title');
};
// ---- around the wall ----
function renderProblem() {
  const {line, failure} = wall, [first, last] = line?.inSight || [];
  const failed = [...line?.blocks || []].some(([block, state]) => state === 'failed' && block >= blockOf(first) && block <= blockOf(last));
  const text = failure ? `沒有讀到卡片：${failure.message}。選好的條件都還在。` : failed ? '這一段沒有載入成功。' : '';
  $('wall-problem').hidden = $('wall-retry').hidden = !text;
  if ($('wall-problem-text').textContent !== text) $('wall-problem-text').textContent = text;
}

function renderWall() {
  const {line, loading} = wall, on = onWall();
  const focused = document.activeElement?.closest('.tag-toggle, .tag-drop'), row = focused?.closest('.tag-row').querySelector('.tag-toggle').firstChild.textContent;
  root.classList.toggle('on-wall', on);
  $('wall-bar').hidden = !canLook();
  $('wall-page').setAttribute('aria-busy', String(loading));
  $('timeline').hidden = !line?.total;
  // Nothing found: the day goes with the cards it was the day of.
  if (!line?.total) $('wall-when').hidden = true;
  if (lightbox?.current && $('entry-page').hidden) {
    renderLightboxNav();
    describeView();
  }
  if (focused) {
    const again = [...$('vault-links').querySelectorAll('.tag-row')].find(node => node.querySelector('.tag-toggle').firstChild.textContent === row);
    (again?.querySelector(focused.matches('.tag-drop') ? '.tag-drop' : '.tag-toggle') || barButton()).focus({preventScroll: true});  // one that no file here carries is not listed
  }
  // 顯示全部 is a choice about what is listed: on the wall it sits in the bar, which .results-bar is not part of.
  const choice = $('show-all-choice');
  if (on && choice.parentNode !== $('wall-bar')) $('wall-tools').after(choice);
  if (!on && choice.parentNode === $('wall-bar')) $('asset-count').after(choice);
  $('show-all-choice').hidden = !on || (!line?.hidden && !everything);
  $('show-all').checked = everything;
  // The product also says how many that is while they are shown.
  if (on && (line?.hidden || line?.unseen >= 0)) $('show-all-count').textContent = `（有 ${line.unseen ?? line.hidden} 筆的素材現在看不到）`;
  endStaleRetry();
  renderProblem();
  $('wall-count').textContent = !on ? '' : loading ? '正在讀取…' : !line ? '' : !line.total ? '沒有符合的卡片。'
    : `${line.total.toLocaleString('en-US')} 張卡${line.yearly || !line.sections[0].day ? '' : ` · ${line.sections[0].day.slice(0, 4)}年`}`;
}

// A change to the open Lightbox came in: the wall is of its cards, so it is read again.
function followContent() {
  $('wall-bar').hidden = !canLook();
  if (wall.open && wall.sent !== sent) void askWall();
}

$('wall-tools').addEventListener('input', () => void askWall({wait: 250}));
$('wall-tools').addEventListener('submit', event => {
  event.preventDefault();
  void askWall();
});
$('wall-retry').addEventListener('click', () => {
  if (!wall.failure) {
    wall.line.blocks.forEach((state, block, blocks) => { if (state === 'failed') blocks.delete(block); });
    barButton().focus({preventScroll: true});
    return syncWall({now: true});
  }
  // The button goes away: go on from the file one was at.
  if (wall.back) wall.back.mark ??= wall.back.top;
  else wall.back = {mark: {pos: 0}};
  void askWall();
});

function runPendingRoute() {
  if (!pendingRoute) return;
  const nextFocus = pendingFocus;
  pendingRoute = pendingFocus = false;
  void route(nextFocus);
}

async function routeLightbox(hash, revision, focus) {
  journal = null;
  leaveWall();
  resetLightboxOverlays();
  list = lists[hash];
  unsortedView = hash === '#/unsorted';
  const path = lightbox.current?.path || lightbox.recent[0]?.path;
  if ((hash !== '#/home' && !unsortedView && !list) || !path) {
    if (hash !== '#/open') {
      location.hash = '#/open';
      return;
    }
    tagFilter = [];
    $('composer').hidden = true;
    $('entry-page').hidden = false;
    $('workspace-page').hidden = true;
    renderLightboxPicker();
    renderLightboxNav();
    syncSelectionUi();
    updateControls();
    document.title = '開啟 Lightbox · Chet — Zafkiel';
    if (focus) $('entry-title').focus();
    return;
  }
  if (list || unsortedView) tagFilter = [];
  cardCount = pageSize;
  setBusy(true);
  $('status').textContent = '正在讀取…';
  try {
    await post('lightbox/open', {path});
    if (revision !== requestId) return;
    renderLightboxWorkspace(focus);
    const {pending} = lightbox.current;  // only the product server counts these
    $('status').textContent = flash || (pending ? `有 ${pending} 張卡還在匯入，全部完成後才會出現。如果匯入已經停了，重跑同一次就會接續。` : '');
    await resumeDraft();
    document.title = `${$('view-title').textContent} · Chet — Zafkiel`;
  } catch (error) {
    $('composer').hidden = true;
    $('entry-page').hidden = false;
    $('workspace-page').hidden = true;
    renderLightboxPicker();
    renderLightboxNav();
    syncSelectionUi();
    $('status').textContent = error.message;
  } finally {
    flash = '';
    setBusy(false);
    runPendingRoute();
  }
}

// Open a recent Lightbox, a folder, or a new one, then show it at #/home.
async function openLightbox(action, data) {
  if (busy) return;
  setBusy(true);
  cardCount = pageSize;
  everything = false;
  openingLightbox = true;
  $('status').textContent = '正在開啟 Lightbox…';
  try {
    const result = await post(action, data).finally(() => { openingLightbox = false; });
    flash = result.created ? `已新建 Lightbox「${lightbox.current.name}」。用左側「加 tag」把庫疊進來。` : '';
    $('existing-path').value = '';
    $('new-lightbox-name').value = '';
    pendingRoute = pendingFocus = false;
    setBusy(false);
    if (location.hash === '#/home') void route(true);
    else location.hash = '#/home';
  } catch (error) {
    $('status').textContent = error.message;
    setBusy(false);
    runPendingRoute();
  }
}

// One change to the open Lightbox. Its answer carries the whole Lightbox, so the page re-renders from it.
async function changeLightbox(action, data, describe, {keepSelection = false, closeOnSave = false, ofSelection = false, retryAction} = {}) {
  if (busy) return false;
  // Another try is for the same Lightbox and open card and, when it is what was selected that changes, for that selection.
  const {path} = lightbox.current, card = openCardId;
  const holds = () => lightbox.current?.path === path && openCardId === card
    && (!ofSelection || [pickedCards(), data.members].map(ids => [...ids].sort().join()).reduce((a, b) => a === b));
  setBusy(true);
  $('status').textContent = '正在保存…';
  let message, saved = false;
  try {
    message = describe(await post(action, {lightbox: path, ...data}));
    if (!keepSelection) {
      selected.clear();
      selectionAnchor = null;
    }
    if (closeOnSave) closeReader();
    saved = true;
  } catch (error) {
    message = error.message;
  }
  setBusy(false);
  renderLightboxWorkspace();
  if (saved) retry.hidden = true;
  $('status').textContent = message;
  if (!saved) offerRetry(message, retryAction || (async () => {
    await changeLightbox(action, data, describe, {keepSelection, closeOnSave, ofSelection});
  }), holds);
  runPendingRoute();
  return saved;
}

$('home-link').addEventListener('click', () => { if (lightbox?.current) $('clear-filters').click(); });

$('clear-filters').addEventListener('click', () => {
  if (onWall()) {
    chooseTags([]);
    if (focusLost()) barButton().focus({preventScroll: true});  // the button goes away with the tags
    return;
  }
  const searched = pickedThere() && tagFilter.length;
  if (!searched) tagFilter = [];
  closeTagMenu({restoreFocus: false});
  clearSelection();
  if (searched) void changeView({tagFilter: []});
  else renderLightboxWorkspace();
});
$('load-more-button').addEventListener('click', () => void loadMore());
$('show-all').addEventListener('change', () => {
  if (!onWall()) return void changeView({everything: $('show-all').checked});
  everything = $('show-all').checked;
  void askWall();
});
$('add-tag').addEventListener('click', () => openTagMenu('layer', $('add-tag')));
$('selection-exit').addEventListener('click', clearSelection);
$('bulk-tag').addEventListener('click', () => openTagMenu('bulk', $('bulk-tag')));
$('bulk-trash').addEventListener('click', () => {
  if (busy || !lightbox?.current) return;
  const members = pickedCards();
  if (!members.length) return;
  closeTagMenu({restoreFocus: false});
  const trash = allLightboxCollections().find(c => c.trash);
  const payload = trash ? {collection: trash.path, members} : {name: '垃圾桶', members};
  void changeLightbox('lightbox/tag', payload, result => (result.added > 0
    ? `已將 ${result.added} 筆丟進「${result.name}」（垃圾桶是一般 tag，原檔仍在）。`
    : `所選資產已在「${result.name}」中。`)
    + (result.layered ? `「${result.name}」原本不在這個 Lightbox，已一起疊進來。` : ''), {ofSelection: true});
});
$('bulk-restore').addEventListener('click', () => {
  const members = pickedCards(), trash = allLightboxCollections().find(c => c.trash);
  if (busy || !members.length || !trash) return;
  void changeLightbox('lightbox/untag', {collection: trash.path, members}, () => `已還原 ${members.length} 筆。`, {ofSelection: true});
});
$('tag-menu-input').addEventListener('input', renderTagMenu);
$('tag-menu-input').addEventListener('keydown', async event => {
  if (event.key !== 'Enter' || event.isComposing || busy || !tagMenu || !lightbox?.current) return;
  event.preventDefault();
  const raw = $('tag-menu-input').value.trim();
  if (!raw) return;
  if (tagMenu.mode === 'layer') {
    const exactOther = lightbox.current.others.find(c => nameKey(c.name) === nameKey(raw));
    if (exactOther) return void submitLayerByPath(exactOther.path);
    if (lightbox.current.tags.some(t => nameKey(t.name) === nameKey(raw))) return;
    return void submitLayerByName(raw);
  }
  if (tagMenu.mode === 'card') {
    const asset = tagMenu.assetId === openCardId ? currentCard() : lightbox.current.assets.find(a => a.id === tagMenu.assetId);
    if (!asset) return;
    const exact = allLightboxCollections().find(c => nameKey(c.name) === nameKey(raw));
    const saved = await changeReaderTag(asset, exact?.name || raw, exact?.path);
    if (saved && tagMenu?.mode === 'card') {
      $('tag-menu-input').value = '';
      renderTagMenu();
      $('tag-menu-input').focus();
    }
    return;
  }
  if (tagMenu.mode === 'bulk') {
    const ids = pickedCards();
    if (!ids.length) return;
    const exact = allLightboxCollections().find(c => nameKey(c.name) === nameKey(raw));
    const payload = exact ? {collection: exact.path, members: ids} : {name: raw, members: ids};
    const saved = await changeLightbox('lightbox/tag', payload, describeTagAdd, {keepSelection: true, ofSelection: true});
    if (saved && tagMenu?.mode === 'bulk') {
      $('tag-menu-input').value = '';
      renderTagMenu();
      $('tag-menu-input').focus();
    }
    return;
  }
});
window.addEventListener('resize', positionTagMenu);
document.addEventListener('keydown', event => {
  if ((!lightbox && !openCardId) || reader?.lightbox.active || event.isComposing || busy || composerSaving) return;
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && captureComposer?.expanded && $('entry-page').hidden) {
    event.preventDefault();
    void closeComposer();
    return;
  }
  if (canChange() && !tagMenu && (event.ctrlKey || event.metaKey) && ['z','y'].includes(event.key.toLowerCase())) {
    event.preventDefault();
    void photoHistory.run(event.shiftKey || event.key.toLowerCase()==='y' ? 'redo' : 'undo');
    return;
  }
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  if (tagMenu) {
    event.preventDefault();
    closeTagMenu();
  } else if (openCardId && !captureComposer.hasOpenPopover()) {
    event.preventDefault();
    finishReader();
  } else if (captureComposer?.expanded) {
    if (captureComposer.hasOpenPopover()) {
      if (!event.target.closest?.('#attachment-menu, #more-menu')) {
        event.preventDefault();
        document.dispatchEvent(new Event('close-popovers'));
      }
      return;
    }
    event.preventDefault();
    void closeComposer();
  } else if (pickedCount() > 0 && $('entry-page').hidden) {
    event.preventDefault();
    clearSelection();
  }
});
$('new-lightbox-name').addEventListener('input', updateControls);
$('new-lightbox-form').addEventListener('submit', event => {
  event.preventDefault();
  const name = $('new-lightbox-name').value.trim();
  if (name) void openLightbox('lightbox/create', {name});
});

$('vault-picker').addEventListener('change', updateOpenButton);
$('open-form').addEventListener('submit', event => {
  event.preventDefault();
  updateOpenButton();
  if ($('open-submit').disabled) return;
  const checked = [...$('vault-picker').querySelectorAll('input:checked')].map(input => input.value);
  if (!checked.length || checked.length > maxSources) return;
  if (lightbox) return void openLightbox('lightbox/open', {path: checked[0]});
  const order = availableVaults().map(v => v.path);
  paths = [
    ...order.filter(p => checked.some(c => samePath(c, p))),
    ...checked.filter(c => !order.some(p => samePath(p, c))),
  ];
  remember();
  $('status').textContent = '';
  if (location.hash === '#/home') void route(true);
  else location.hash = '#/home';
});
$('existing-path').addEventListener('input', updateControls);
$('existing-form').addEventListener('submit', async event => {
  event.preventDefault();
  if ($('existing-submit').disabled) return;
  const folder = $('existing-path').value.trim();
  if (!folder) return;
  if (lightbox) return void openLightbox('lightbox/open-folder', {path: folder});
  setBusy(true);
  $('status').textContent = '正在讀取…';
  try {
    const result = await post('open', {path: folder});
    if (Array.isArray(result.discovered)) {
      for (const vault of result.discovered) {
        removedPaths = removedPaths.filter(p => !samePath(p, vault.path));
        if (!discoveredVaults.some(p => samePath(p, vault.path))) discoveredVaults = [...discoveredVaults, vault.path];
        noteVault(vault.path, vault);
      }
      if (result.root && !destination && !samples?.parent) {
        destination = result.root;
        $('destination').value = destination;
      }
      remember();
      renderPicker();
      renderNav();
      updateControls();
      $('existing-path').value = '';
      $('status').textContent = `已加入 ${result.discovered.length} 個資產庫；確認勾選後點「套用開啟狀態」。`;
      return;
    }
    prefetchedCollection = {folder, result};
    $('existing-path').value = '';
    const targetHash = '#/library/' + encodeURIComponent(folder);
    pendingRoute = false;
    pendingFocus = false;
    setBusy(false);
    if (location.hash === targetHash) void route(true);
    else location.hash = targetHash;
    return;
  } catch (error) {
    if (error.code === 'NOT_CLASSIFICATION') {
      registerSource(folder);
      $('existing-path').value = '';
      $('status').textContent = `已將來源庫「${folderName(folder)}」加入上方清單；確認勾選後點「套用開啟狀態」。`;
    } else {
      $('status').textContent = error.message;
    }
  } finally {
    if (busy) setBusy(false);
    if (pendingRoute) {
      const nextFocus = pendingFocus;
      pendingRoute = false;
      pendingFocus = false;
      void route(nextFocus);
    }
  }
});
$('vault-input').addEventListener('input', updateControls);
$('destination').addEventListener('input', () => {
  destination = $('destination').value.trim();
  remember();
  updateControls();
});
$('clear-selection').addEventListener('click', () => {
  selected.clear();
  renderCards();
  updateControls();
});
$('search').addEventListener('input', () => {
  if (lightbox?.current) {
    pruneSelection();
    renderLightboxNav();
    renderLightboxCards();
    syncSelectionUi();
    return;
  }
  renderCards();
});
$('remove-vault').addEventListener('click', async () => {
  const removed = collection || sourceView || vaultView;
  if (!removed || busy) return;
  setBusy(true);
  $('status').textContent = '正在移除資產庫…';
  try {
    await post('remove', {path: removed.path, knownPaths: availableVaults().map(v => v.path)});
    vaultInfo.delete(pathKey(removed.path));
    discoveredVaults = discoveredVaults.filter(p => !samePath(p, removed.path));
    if (samples?.sources) {
      samples = {
        ...samples,
        sources: samples.sources.filter(p => !samePath(p, removed.path)),
        vaults: (samples.vaults || []).filter(v => !samePath(v.path, removed.path)),
      };
    }
    if (!removedPaths.some(p => samePath(p, removed.path))) {
      removedPaths = [...removedPaths, removed.path].slice(-64);
    }
    recent = recent.filter(p => !samePath(p, removed.path));
    paths = paths.filter(p => !samePath(p, removed.path));
    knownSources = knownSources.filter(p => !samePath(p, removed.path));
    if (!paths.length) stage = null;
    collection = null;
    sourceView = null;
    vaultView = null;
    remember();
    if (!paths.length && availableVaults().length) await syncKnownMemberships(requestId);
    $('status').textContent = `已移除資產庫「${removed.name}」。資產與原檔仍在。`;
    const targetHash = paths.length ? '#/home' : '#/open';
    pendingRoute = false;
    pendingFocus = false;
    setBusy(false);
    if (location.hash === targetHash) void route(true);
    else location.hash = targetHash;
    return;
  } catch (error) {
    $('status').textContent = error.message;
  } finally {
    if (busy) setBusy(false);
    if (pendingRoute) {
      const nextFocus = pendingFocus;
      pendingRoute = false;
      pendingFocus = false;
      void route(nextFocus);
    }
  }
});
$('reset').addEventListener('click', async () => {
  if (busy || !syntheticMode || !token) return;
  setBusy(true);
  $('status').textContent = '正在重設合成示範…';
  try {
    const result = await post('reset', {paths: availableVaults().map(v => v.path)});
    samples = result.samples;
    syntheticMode = Boolean(result.synthetic);
    selected.clear();
    vaultInfo.clear();
    stage = null;
    collection = null;
    sourceView = null;
    vaultView = null;
    prefetchedCollection = null;
    paths = [];
    knownSources = [];
    recent = [];
    removedPaths = [];
    destination = samples?.parent || '';
    $('destination').value = destination;
    $('destination-wrap').hidden = Boolean(samples?.parent);
    for (const vault of samples?.vaults || []) noteVault(vault.path, vault);
    try { localStorage.removeItem(historyKey); } catch { /* ignore */ }
    remember();
    $('status').textContent = '已重設合成示範。';
    pendingRoute = false;
    pendingFocus = false;
    setBusy(false);
    if (location.hash === '#/open') void route(true);
    else location.hash = '#/open';
    return;
  } catch (error) {
    $('status').textContent = error.message;
  } finally {
    if (busy) setBusy(false);
    if (pendingRoute) {
      const nextFocus = pendingFocus;
      pendingRoute = false;
      pendingFocus = false;
      void route(nextFocus);
    }
  }
});
$('add-vault-form').addEventListener('submit', async event => {
  event.preventDefault();
  updateControls();
  if ($('add-vault').disabled) return;
  const name = $('vault-input').value.trim();
  const parent = $('destination').value.trim() || destination;
  const existingTarget = findVaultByName(name);
  const memberIds = selectedMemberIds();
  if (!memberIds.length) return;
  setBusy(true);
  $('status').textContent = '正在保存資產庫…';
  $('vault-error').textContent = '';
  let focusTarget = null;
  try {
    if (existingTarget) {
      const payload = {sources: paths, revision: stage.revision, members: memberIds, target: existingTarget.path};
      const result = await post('add', payload);
      noteVault(existingTarget.path, result);
      if (result.path && !samePath(result.path, existingTarget.path)) noteVault(result.path, result);
      if (result.added > 0 && paths.some(p => samePath(p, existingTarget.path))) {
        try {
          stage = await readStage(paths);
        } catch {
          // Keep membership update even if Stage refresh fails.
        }
      }
      selected.clear();
      $('vault-input').value = '';
      renderWorkspace();
      $('status').textContent = result.added > 0
        ? `已將 ${result.added} 筆加入「${result.name}」。`
        : `所選資產已在「${result.name}」中。`;
      focusTarget = $('vault-input');
    } else {
      const payload = {sources: paths, revision: stage.revision, members: memberIds, name, parent};
      const result = await post('create', payload);
      removedPaths = removedPaths.filter(p => !samePath(p, result.path));
      noteVault(result.path, {...result, memberIds: result.memberIds || payload.members});
      recent = [...recent.filter(p => !samePath(p, result.path)), result.path].slice(-maxSources);
      if (!paths.some(p => samePath(p, result.path)) && paths.length < maxSources) {
        const nextPaths = [...paths, result.path];
        try {
          stage = await readStage(nextPaths);
          paths = nextPaths;
        } catch {
          // Keep created vault in recent/picker even if Stage refresh fails.
        }
      }
      remember();
      selected.clear();
      $('vault-input').value = '';
      renderWorkspace();
      $('status').textContent = `已建立資產庫「${result.name}」並加入 ${result.members} 筆（未複製原檔）。`;
      focusTarget = $('vault-input');
    }
  } catch (error) {
    if (error.code === 'DESTINATION_EXISTS') {
      $('status').textContent = '目的庫名已存在。請換一個尚未使用的名稱。';
    } else {
      $('status').textContent = error.message;
    }
    if (['STALE_STAGE', 'DATABASE_CHANGED', 'UNAVAILABLE_SELECTION'].includes(error.code)) {
      selected.clear();
      stage = null;
      renderCards();
    }
  } finally {
    setBusy(false);
    focusTarget?.focus();
    if (pendingRoute) {
      const nextFocus = pendingFocus;
      pendingRoute = false;
      pendingFocus = false;
      void route(nextFocus);
    }
  }
});
document.addEventListener('click', event => {
  if (busy) {
    if (event.target.closest('a[href^="#/"]')) {
      event.preventDefault();
      $('status').textContent = '請等待目前操作完成。';
    }
    return;
  }
  if (!lightbox) return;
  if (tagMenu && !$('tag-menu').contains(event.target) && !tagMenu.anchor.contains(event.target)) {
    closeTagMenu({restoreFocus: false});
    if (event.target.closest('#complete, #close-asset, #selection-exit, #bulk-trash, #bulk-restore')) return;
    if ($('composer').contains(event.target) || reader.sheet.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (openCardId) return;
  if (captureComposer?.expanded && !$('composer').contains(event.target) && !event.target.closest('#file-input, #folder-input, #status, #retry')) {
    if (hasComposerContent()) {
      event.preventDefault();
      event.stopPropagation();
    }
    void closeComposer();
  }
}, true);
window.addEventListener('hashchange', () => {
  $('status').textContent = '';
  void route(true);
});

renderPicker();
renderNav();
try {
  if (document.documentElement.dataset.chetMode === 'demo' || new URLSearchParams(location.search).get('mode') === 'demo') {
    const {createDemoBackend} = await import('./demo-backend.mjs');
    window.fetch = createDemoBackend(localStorage);
  }
  const response = await fetch('/api/chet/bootstrap');
  if (!response.ok) throw Error('無法連接本機服務');
  const boot = await response.json();
  token = boot.token;
  noteUnsaved(boot);
  samples = boot.samples;
  syntheticMode = Boolean(boot.synthetic);
  prototypeMode = boot.prototype !== false && boot.mode !== 'vault';
  noteLightbox(boot);
  if (lightbox) {
    useLightboxWording();
    await initLightboxComposer();
  }
  if (boot.mode === 'demo') {
    document.querySelector('.demo-badge').textContent = 'Chet · demo（合成資料，只在瀏覽器）';
    document.querySelector('.demo-note').textContent = '路徑只在資產上；移庫只丟名單，不刪資產／檔案。本頁是 demo：合成資料只在瀏覽器裡，不讀寫硬碟。';
    document.querySelector('.sidebar-foot p').textContent = 'demo · 合成資料只在瀏覽器';
  }
  if (syntheticMode && samples?.root && savedSyntheticRoot && !samePath(savedSyntheticRoot, samples.root)) {
    paths = [];
    knownSources = [];
    recent = [];
    removedPaths = [];
    discoveredVaults = [];
    remember();
  }
  for (const vault of samples?.vaults || []) noteVault(vault.path, vault);
  // Keep localStorage discoveries across bootstrap; merge server-known vaults in.
  discoveredVaults = discoveredVaults.filter(p => !removedPaths.some(r => samePath(r, p)));
  for (const vault of boot.vaults || []) {
    if (!vault?.path) continue;
    removedPaths = removedPaths.filter(p => !samePath(p, vault.path));
    if (!discoveredVaults.some(p => samePath(p, vault.path))) discoveredVaults.push(vault.path);
    noteVault(vault.path, vault);
  }
  remember();
  if (!prototypeMode) {
    const badge = document.querySelector('.demo-badge');
    if (badge) badge.textContent = 'Chet · 資產庫與 Stage';
    $('search').placeholder = '搜尋標籤（庫名）';
    $('empty-results').textContent = '沒有符合的資產。請試試其他標籤（庫名）。';
  }
  if (samples?.parent) {
    destination = samples.parent;
    $('destination').value = samples.parent;
    $('destination-wrap').hidden = true;
  } else {
    if (!destination && typeof boot.parent === 'string' && boot.parent) destination = boot.parent;
    if (destination) $('destination').value = destination;
    $('destination-wrap').hidden = false;
  }
  $('status').textContent = '';
  if (discoveredVaults.length) await syncKnownMemberships(requestId);
  renderPicker();
  updateControls();
  await route();
  if (lightbox && !prototypeMode && boot.mode !== 'demo') void followDrives();
} catch (error) {
  $('status').textContent = error.message;
}
