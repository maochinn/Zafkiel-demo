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

async function post(action, data) {
  if (lightbox?.paged && action.startsWith('lightbox/')) data = {...data, view: wantedView()};
  const response = await fetch('/api/chet/' + action, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-Zafkiel-Token': token},
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(Error(result.error || '操作未完成'), {code: result.code});
  // A Lightbox backend sends the open Lightbox with every answer; keeping it here means no handler can drop it.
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
  for (const node of document.querySelectorAll('.still, .folder-face, #asset-media .material-open')) {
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
const maxFileLooks = 50, maxFolderLooks = 4, folderPage = 100;
let looking = new Set();  // what the running request asks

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
      const entries = batch.map(([, entry]) => Object.assign(entry, {sent}));
      let answers;
      try {
        answers = (await post('look', {items: entries.map(({asset, material, from}) => ({asset: asset.id, path: material.locator, from}))})).items;
      } catch {
        answers = entries.map(() => ({available: true}));
      }
      const changed = new Set();
      entries.forEach((entry, at) => {
        const answer = isOutdated(entry) ? null : answers[at];
        if (!isOutdated(entry)) learnLook(entry, answer, changed);
        for (const resolve of entry.told) resolve(answer);
      });
      await null;  // who asked because of a failure notes that before the file is drawn again
      redraw(changed);
      refreshViewer();
    }
  } finally { looking = new Set(); }
}

// A file can be on a card twice, by itself and in a folder. What is known of it goes to every place that
// the open Lightbox has it in, never to an object that a save has since replaced.
function apply(assetId, locator, news, changed) {
  for (const material of lightbox.current?.assets.find(a => a.id === assetId)?.materials || []) {
    for (const each of [material, ...material.items || []]) {
      if (each?.locator === locator) { Object.assign(each, news); changed.add(each); }
    }
  }
}

const onCard = (asset, locator) => lightbox.current?.assets.find(a => a.id === asset.id)?.materials.find(m => m.locator === locator);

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
  for (const folder of lightbox.current?.assets.find(a => a.id === asset.id)?.materials || []) {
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

function cardArt(asset) {
  const material = coverMaterial(asset);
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
    offerRetry(failure, () => changeView(next));
    failedView = {action: retry.onclick, message: failure};
  }
  runPendingRoute();
}

async function loadMore() {
  const current = lightbox?.current, page = paging();
  if (busy || loadingMore || !page || page.loaded >= page.total) return;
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
    recent: boxes,
    current: current && {...current, tags: current.tags.map(t => ({...t, members: new Set(t.members)})), unsorted: new Set(current.unsorted)},
  };
  tagFilter = tagFilter.filter(path => lightbox.current?.tags.some(t => t.path === path));
  for (const asset of looks.size || looking.size ? lightbox.current?.assets || [] : []) {
    for (const material of asset.materials) {
      if (material.missing || (material.kind === 'image' && material.url)) told.add(material);
      // The server speaks anew of drives and pictures. It knows no more of the rest than it did.
      const known = looks.get(lookKey(asset, material));
      if (known && (isWaiting(material) || (material.available === undefined && known.available && (known.url || !material.url)))) Object.assign(material, known);
    }
  }
}

const tagAt = path => lightbox.current.tags.find(t => t.path === path);
const tagsOf = asset => lightbox.current.tags.filter(t => t.members.has(asset.id));
const isUnsorted = asset => lightbox.current.unsorted.has(asset.id);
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
// The cards on screen: lightboxCards() narrowed by the search box. The sidebar counts these same cards.
const visibleCards = (query = searchText()) => lightboxCards()
  .filter(asset => {
    const base = asset.title || asset.body || asset.materials?.[0]?.name || '';
    return `${base} ${tagsOf(asset).map(t => t.name).join(' ')}`.toLocaleLowerCase().includes(query);
  });

const visibleCardOrder = () => visibleCards().map(a => a.id);

function pruneSelection() {
  const shown = new Set(visibleCardOrder());
  for (const id of [...selected]) if (!shown.has(id)) selected.delete(id);
  if (selectionAnchor && !shown.has(selectionAnchor)) selectionAnchor = null;
}

function syncSelectionUi() {
  const header = document.querySelector('header');
  const active = Boolean(lightbox?.current) && $('entry-page').hidden && selected.size > 0;
  header.classList.toggle('selecting', active);
  for (const child of header.children) {
    if (child.id === 'selection-bar') child.hidden = !active;
    else child.hidden = active;
  }
  $('selection-title').textContent = active ? `已選取 ${selected.size} 筆資產` : '';
  $('assets').classList.toggle('has-selection', active);
  for (const card of $('assets').querySelectorAll('.asset-card')) {
    const isSel = selected.has(card.dataset.assetId);
    card.classList.toggle('selected', isSel);
    const check = card.querySelector('.card-check');
    if (check) check.setAttribute('aria-pressed', String(isSel));
  }
}

function clearSelection() {
  selected.clear();
  selectionAnchor = null;
  if (tagMenu?.mode === 'bulk') closeTagMenu({restoreFocus: false});
  syncSelectionUi();
}

function applyCardSelection(id, {shift = false, fromCheck = true} = {}) {
  if (list?.state === 'trashed') return;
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
  if (tagMenu?.mode === 'bulk' && selected.size === 0) closeTagMenu({restoreFocus: false});
  syncSelectionUi();
  if (tagMenu?.mode === 'bulk') renderTagMenu();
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
  if (restoreFocus && anchor?.isConnected && !anchor.closest('[hidden]')) anchor.focus();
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
    const asset = current.assets.find(a => a.id === tagMenu.assetId);
    if (!asset) {
      closeTagMenu({restoreFocus: false});
      return;
    }
    $('tag-menu-title').textContent = '變更標籤';
    input.placeholder = '搜尋或建立新標籤';
    const all = allLightboxCollections();
    const matches = all.filter(c => !q || c.name.toLocaleLowerCase().includes(q));
    for (const item of matches) {
      const has = item.layered && item.members.has(asset.id);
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
    const ids = visibleCardOrder().filter(id => selected.has(id));
    if (!ids.length) {
      closeTagMenu({restoreFocus: false});
      return;
    }
    $('tag-menu-title').textContent = `新增標籤（已選 ${ids.length} 筆）`;
    input.placeholder = '搜尋或建立新標籤';
    const all = allLightboxCollections();
    const matches = all.filter(c => !q || c.name.toLocaleLowerCase().includes(q));
    for (const item of matches) {
      const hits = item.layered ? ids.filter(id => item.members.has(id)).length : 0;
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
            : `已從「${result.name}」移除 ${result.removed} 筆。`), {keepSelection: true});
        } else {
          void changeLightbox('lightbox/tag', {collection: item.path, members: ids}, describeTagAdd, {keepSelection: true});
        }
      });
      label.append(box, el('span', '', item.name));
      if (state === 'some') label.append(el('span', 'tag-menu-meta', `${hits}/${ids.length}`));
      else if (!item.layered) label.append(el('span', 'tag-menu-meta', '其他庫'));
      rows.push(label);
    }
    const exact = raw && all.find(c => nameKey(c.name) === nameKey(raw));
    if (raw && !exact) {
      const create = el('button', 'tag-menu-create', `＋ 建立「${raw}」`);
      create.type = 'button';
      create.disabled = busy;
      create.addEventListener('click', async () => {
        const saved = await changeLightbox('lightbox/tag', {name: raw, members: ids}, describeTagAdd, {keepSelection: true});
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
const currentCard = () => (lightbox?.current?.assets || scopedAssets()).find(a => a.id === openCardId);

function openReader(assetId, returnFocus) {
  if (busy || composerSaving || captureComposer.expanded) return;
  closeTagMenu({restoreFocus: false});
  $('reader-status').textContent = '';
  openCardId = assetId;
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
  cardReturnFocus = photoHistory = null;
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

function inViewer({owner, index, source, folder, previewKind, url}) {
  const asset = currentCard();
  const material = asset?.materials[index];
  if (!material || owner !== asset || (folder ? folder !== material : source !== material)) return false;
  if (previewKind === 'file') return Boolean(blockedReason(source, url)) || (isWaiting(source) && ['image', 'video'].includes(source.kind));
  if (!url || url !== materialUrl(asset, source)) return false;
  if (!lightbox) return previewKind === 'image';
  return ['image', 'video'].includes(previewKind) && source.kind === previewKind &&
    (url.startsWith(`data:${previewKind}/`) || /^(blob:|\/api\/chet\/material\?)/.test(url));
}

async function changePicture(item, remove) {
  const history = photoHistory;
  const {id, materials, coverIndex} = currentCard();
  const next = remove ? materials.filter((_, i) => i !== item.index) : materials;
  const cover = remove ? next.indexOf(materials[coverIndex]) : item.index;
  const apply = async (materials, coverIndex, retryAction) => {
    const saved = await changeLightbox('lightbox/update-asset', {id, materials:materials.map(toSave), coverIndex},
      () => '資產已保存。', {keepSelection:true, retryAction});
    if (!saved && history.busy) throw Error($('status').textContent);
    return saved;
  };
  const action = {
    undo:()=>apply(materials, coverIndex, () => history.run('undo')),
    redo:()=>apply(next, cover, () => history.run('redo')),
  };
  const save = async () => {
    const saved = await apply(next, cover, save);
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
    const {source, url, previewKind} = item, looked = source.kind === 'image' && source.available === true;
    const shown = hasMedia(source) || looked;
    open.dataset.unavailable = String(!shown);
    open.disabled = busy || !shown;
    if (shown && !open.querySelector('.still')) open.replaceChildren(still(item), number);
    const reason = blockedReason(source, url);
    open.setAttribute('aria-label', `${previewKind === 'video' ? '放大播放影片' : looked && previewKind === 'image' ? '放大圖片' : '預覽檔案'} ${item.material.name}${reason && '，' + reason}`);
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
          decorateFile(item, open);
          void couldNotShow(item, url);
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
function offerRetry(message, action) {
  $('status').textContent = message;
  const target = reader?.lightbox.active ? document.querySelector('.lightbox-status') : openCardId ? $('reader-status') : $('status');
  target.textContent = message;
  target.after(retry);
  retry.hidden = false;
  retry.onclick = () => {
    retry.hidden = true;
    void action();
  };
  retry.scrollIntoView?.({block:'nearest'});
}

let journal;
const draftKeys = new Map();
async function openJournal(fresh = false) {
  const legacy = 'chet:' + lightbox.current.path;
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

function rememberDraft() {
  if (!journal || !captureComposer?.expanded || busy || composerSaving) return;
  const draft = {
    id:openCardId, title:captureComposer.title, body:captureComposer.body(),
    tags:[...captureComposer.tags], autoTitle:composerAutoFolderTitle,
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
      if (!lightbox.current.assets.some(a => a.id === draft.id && a.state !== 'trashed')) {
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
    body.append(el('strong', '', box.name), el('small', '', `${box.tags} 個 tag · ${box.cards} 張卡`), el('small', 'vault-size', box.path));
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
      link.append(el('span', '', `${box.cards} 張卡`));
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
  const shown = narrowed
    ? ordinary.filter(tag => tagFilter.includes(tag.path) || onScreen.some(asset => tag.members.has(asset.id)))
    : searched ? ordinary.filter(tag => tagFilter.includes(tag.path) || tag.count) : ordinary;
  heading.nodeValue = 'Tag ';
  $('vault-count').textContent = String(shown.length);
  $('vault-links').replaceChildren(...shown.map(tag => {
    const row = el('div', 'tag-row');
    const toggle = el('button', 'tag-toggle', tag.name);
    toggle.type = 'button';
    toggle.setAttribute('aria-pressed', String(tagFilter.includes(tag.path)));
    toggle.append(el('span', '', `${narrowed ? onScreen.filter(asset => tag.members.has(asset.id)).length : tag.count} 筆`));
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
  $('filter-summary').textContent = tagFilter.length
    ? `同時符合：${tagFilter.map(path => tagAt(path).name).join('、')}`
    : '點 tag 篩選；再點一個＝同時符合';
  $('clear-filters').hidden = !tagFilter.length;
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
    if (event.shiftKey) {
      event.preventDefault();
      applyCardSelection(asset.id, {shift: true, fromCheck: false});
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      applyCardSelection(asset.id, {shift: false, fromCheck: true});
      return;
    }
    openReader(asset.id, card);
  });
  card.addEventListener('keydown', event => {
    if (busy || event.target !== card) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openReader(asset.id, card);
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

function renderLightboxWorkspace(focus = false) {
  forgetFailedView();
  const current = lightbox.current;
  $('entry-page').hidden = true;
  $('workspace-page').hidden = false;
  $('composer').hidden = false;
  $('view-title').textContent = list?.label || (unsortedView ? '待歸類' : current.name);
  $('view-kind').textContent = list || unsortedView ? `LIGHTBOX · ${current.name}` : tagFilter.length ? 'LIGHTBOX · 同時符合' : 'LIGHTBOX';
  $('view-description').textContent = list ? '點開卡片即可還原至首頁。' : unsortedView
    ? '這個 Lightbox 裡還沒有 tag 的卡。點開卡片加標籤，或勾選多張後用上方工具列加上標籤，卡就會離開待歸類。'
    : tagFilter.length
      ? `只顯示同時有${tagFilter.map(path => `「${tagAt(path).name}」`).join('')}的卡。左側只留這些卡帶的 tag；按「清除」看回全部。`
      : current.tags.length
        ? `疊了 ${current.tags.length} 個 tag（庫）的卡，加上這個 Lightbox 的待歸類。點左側 tag 篩選，再點一個＝同時符合。`
        : '這個 Lightbox 還沒有 tag。點上方「新增資產…」建立卡片，或用左側「＋ 加 tag」把庫疊進來。';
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
  else if (openCardId) reader.render(currentCard(), true, {keepViewer:true, live:true});
  if (openCardId) refreshHistory();
  if (tagMenu) renderTagMenu();
  updateControls();
  if (focus) $('view-title').focus();
}

function toggleTag(path) {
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

function runPendingRoute() {
  if (!pendingRoute) return;
  const nextFocus = pendingFocus;
  pendingRoute = pendingFocus = false;
  void route(nextFocus);
}

async function routeLightbox(hash, revision, focus) {
  journal = null;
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
async function changeLightbox(action, data, describe, {keepSelection = false, closeOnSave = false, retryAction} = {}) {
  if (busy) return false;
  setBusy(true);
  $('status').textContent = '正在保存…';
  let message, saved = false;
  try {
    message = describe(await post(action, {lightbox: lightbox.current.path, ...data}));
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
    await changeLightbox(action, data, describe, {keepSelection, closeOnSave});
  }));
  runPendingRoute();
  return saved;
}

$('home-link').addEventListener('click', () => {
  if (lightbox?.current) $('clear-filters').click();
});

$('clear-filters').addEventListener('click', () => {
  const searched = pickedThere() && tagFilter.length;
  if (!searched) tagFilter = [];
  closeTagMenu({restoreFocus: false});
  clearSelection();
  if (searched) void changeView({tagFilter: []});
  else renderLightboxWorkspace();
});
$('load-more-button').addEventListener('click', () => void loadMore());
$('show-all').addEventListener('change', () => {
  void changeView({everything: $('show-all').checked});
});
$('add-tag').addEventListener('click', () => openTagMenu('layer', $('add-tag')));
$('selection-exit').addEventListener('click', clearSelection);
$('bulk-tag').addEventListener('click', () => openTagMenu('bulk', $('bulk-tag')));
$('bulk-trash').addEventListener('click', () => {
  if (busy || !lightbox?.current) return;
  const members = visibleCardOrder().filter(id => selected.has(id));
  if (!members.length) return;
  closeTagMenu({restoreFocus: false});
  const trash = allLightboxCollections().find(c => c.trash);
  const payload = trash ? {collection: trash.path, members} : {name: '垃圾桶', members};
  void changeLightbox('lightbox/tag', payload, result => (result.added > 0
    ? `已將 ${result.added} 筆丟進「${result.name}」（垃圾桶是一般 tag，原檔仍在）。`
    : `所選資產已在「${result.name}」中。`)
    + (result.layered ? `「${result.name}」原本不在這個 Lightbox，已一起疊進來。` : ''));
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
    const asset = lightbox.current.assets.find(a => a.id === tagMenu.assetId);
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
    const ids = visibleCardOrder().filter(id => selected.has(id));
    if (!ids.length) return;
    const exact = allLightboxCollections().find(c => nameKey(c.name) === nameKey(raw));
    const payload = exact ? {collection: exact.path, members: ids} : {name: raw, members: ids};
    const saved = await changeLightbox('lightbox/tag', payload, describeTagAdd, {keepSelection: true});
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
  } else if (selected.size > 0 && $('entry-page').hidden) {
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
    if (tagMenu?.mode === 'bulk') {
      if (selected.size) renderTagMenu();
      else closeTagMenu({restoreFocus: false});
    }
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
    if (event.target.closest('#complete, #close-asset, #selection-exit, #bulk-trash')) return;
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
} catch (error) {
  $('status').textContent = error.message;
}
