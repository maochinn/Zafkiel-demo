// Demo-only backend for the shared Chet shell (open index.html?mode=demo from any static server).
// It answers the shell's /api/chet/* calls in the browser from synthetic data; nothing touches disk.
// The first seven cards and five Collections mirror src/usd/chet_fixtures.py.
// Lightbox model (sessions/ZAF-SHISHI-STEP5-20261214/architect-lightbox-final.md): a Collection (tag) is a
// shared member list; a Lightbox layers some Collections and lists some cards itself (`own`). Its 待歸類 is
// derived, as in src/usd/chet.py `_unsorted`: the cards it lists itself that none of its Collections lists.
// The trash is an ordinary Collection. Cards added from the Lightbox's 新增資產 bar are text notes (`notes`),
// newest first, ahead of the sample cards.
const root = 'C:/ChetDemo';
const parent = `${root}/分類庫`;
const lightboxRoot = `${root}/Lightbox`;
const storageKey = 'zafkiel.chet.demo.v2';
const maxStorageChars = 4_000_000;
const maxImageUrlChars = 650_000;
const maxNoteMaterials = 50;
const maxFileBytes = 300 * 1024;

const art = drawing => 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">'
  + '<rect width="400" height="180" fill="#d8bc96"/><circle cx="325" cy="35" r="19" fill="#f6dfb5"/>'
  + drawing + '</svg>');

const ASSETS = [
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '海岸散步', '沿著海岸，記下傍晚的光。', 'coast.svg',
    '<path fill="#7ba5a0" d="M0 75 Q100 60 200 82 T400 70 V180 H0Z"/><path fill="#e9c498" d="M0 135 Q110 90 220 136 T400 115 V180 H0Z"/><path d="M0 103 Q100 80 210 107 T400 96" fill="none" stroke="#eef0d6" stroke-width="3"/>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '山間小屋', '留一個週末給山裡的安靜。', 'cabin.svg',
    '<path fill="#7a8b75" d="M0 155 100 36 205 155 295 47 400 150 V180 H0Z"/><path fill="#3b5e55" d="M0 180 160 60 305 180Z"/><path fill="#dfb281" d="M240 118 h65 v55 h-65Z"/><path fill="#6c3930" d="m226 120 47-37 47 37Z"/><path fill="#56392f" d="M264 140 h18 v33 h-18Z"/>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', '車窗風景', '下一站之前，經過一整片綠。', 'train.svg',
    '<path fill="#8c9a73" d="M0 110 Q100 25 200 105 T400 70 V180 H0Z"/><path fill="#466b5d" d="M0 140 Q100 75 230 130 T400 100 V180 H0Z"/><path d="M20 10 H380 V170 H20Z M200 10 V170" stroke="#543b32" stroke-width="13" fill="none"/>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', '午後咖啡', '日常裡的一小段空白。', 'coffee.svg',
    '<ellipse fill="#c79c75" cx="200" cy="145" rx="82" ry="15"/><path fill="#f6dfb5" d="M150 70 h90 v40 q0 37-45 37t-45-37Z"/><path d="M240 83h12q30 22-12 37" fill="none" stroke="#f6dfb5" stroke-width="12"/><ellipse fill="#754b32" cx="195" cy="72" rx="44" ry="10"/><path d="M180 48q-15-12 0-26m27 26q-15-12 0-26" stroke="#f6dfb5" stroke-width="4" fill="none"/>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5', '城市路線', '把想去的地方連成一條線。', 'route.svg',
    '<path d="M40 0 110 180M190 0 155 180M330 0 290 180M0 50 400 105M0 150 400 25" stroke="#f1dbb6" stroke-width="16"/><path d="m100 140 55-57 120 12 30-55" fill="none" stroke="#a14939" stroke-width="5" stroke-dasharray="8 6"/><g fill="#a14939"><circle cx="100" cy="140" r="9"/><circle cx="305" cy="40" r="9"/></g>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6', '色彩筆記', '紅、金與今天收集的靈感。', 'palette.svg',
    '<path fill="#7d302b" d="M62 35h88v110H62Z"/><path fill="#c79353" d="M158 35h88v110h-88Z"/><path fill="#6e8982" d="M254 35h88v110h-88Z"/>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7', '閱讀清單', '等一個適合翻開的下午。', 'reading.svg',
    '<path fill="#7c3934" d="M95 35h48v117H95Z"/><path fill="#748e7f" d="M148 45h45v107h-45Z"/><path fill="#bd9257" d="m205 43 45-12 31 110-45 12Z"/><path d="M75 154h230" stroke="#604435" stroke-width="9"/><path d="M105 55h28m25 10h25" stroke="#ecd1a4" stroke-width="3"/>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaab1', '雨天窗邊', '玻璃上的水痕，還沒想好放哪個庫。', 'rain.svg',
    '<path fill="#6e8982" d="M70 20h260v150H70Z"/><path d="M200 20v150M70 95h260" stroke="#543b32" stroke-width="10"/><path d="M110 35v25M150 50v30M250 40v22M290 60v28M130 110v26M270 115v24" stroke="#eef0d6" stroke-width="3" stroke-linecap="round"/>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaab2', '市場清單', '週末要買的東西，先記下來。', 'market.svg',
    '<path fill="#f6dfb5" d="M140 18h120v150H140Z"/><path d="M160 50h80M160 80h80M160 110h60M160 140h70" stroke="#7d302b" stroke-width="5"/>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaab3', '舊照片掃描', '剛匯入，還沒放進任何庫。', 'scan.svg',
    '<g transform="rotate(-6 160 90)"><path fill="#f6dfb5" d="M95 40h130v100H95Z"/><path fill="#7a8b75" d="M105 50h110v62H105Z"/></g><g transform="rotate(5 250 92)"><path fill="#f6dfb5" d="M190 45h120v95H190Z"/><path fill="#c79353" d="M200 55h100v58H200Z"/></g>'],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaab4', '模糊試拍', '對焦失敗的一張，已丟進垃圾桶。', 'blur.svg',
    '<circle cx="200" cy="95" r="60" fill="#a14939" opacity=".35"/><circle cx="215" cy="100" r="45" fill="#754b32" opacity=".35"/><circle cx="185" cy="88" r="30" fill="#eef0d6" opacity=".4"/>'],
].map(([id, title, body, file, drawing]) => ({id, title, body, locator: `${root}/originals/${file}`, url: art(drawing)}));
const assetById = new Map(ASSETS.map(asset => [asset.id, asset]));

// Cards 8–10 (雨天窗邊、市場清單、舊照片掃描) are in no Collection.
const COLLECTIONS = [
  ['日常素材', false, [0, 1, 2, 3]],
  ['靈感收藏', false, [0, 4, 5, 6]],
  ['旅行', false, [0, 1, 2, 4]],
  ['日常', false, [3, 6]],
  ['設計', false, [5]],
  ['垃圾桶', true, [4, 10]],
  ['封存', false, []],
].map(([name, trash, indices]) => ({path: `${root}/${name}`, name, trash, members: indices.map(i => ASSETS[i].id)}));

// Most recently opened first. 我的 Lightbox layers every Collection and lists cards 8–10 itself (its 待歸類);
// 旅行企劃 layers only 旅行. Each lives in a folder named after it, as 新建 Lightbox makes one.
const LIGHTBOXES = [
  ['我的 Lightbox', ['日常素材', '靈感收藏', '旅行', '日常', '設計', '垃圾桶', '封存'], [7, 8, 9]],
  ['旅行企劃', ['旅行'], []],
].map(([name, layers, own]) => ({
  path: `${lightboxRoot}/${name}`, name, layers: layers.map(n => `${root}/${n}`), own: own.map(i => ASSETS[i].id),
}));

const fail = (code, message, status = 409) => { throw Object.assign(Error(message), {code, status}); };
const key = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLocaleLowerCase();
const nameKey = value => value.trim().toLocaleLowerCase();
const sorted = ids => [...ids].sort();
const seed = () => ({
  collections: COLLECTIONS.map(c => ({...c, members: new Set(c.members)})),
  lightboxes: LIGHTBOXES.map(b => ({...b, layers: [...b.layers], own: new Set(b.own)})),
  notes: [],
});

export function createDemoBackend(storage = null) {
  let {collections, lightboxes, notes, draftEpoch = ''} = load();

  function sanitizeMaterial(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = ['image', 'file', 'folder'].includes(raw.kind) ? raw.kind : null;
    const name = String(raw.name || '').trim().slice(0, 300);
    if (!kind || !name) return null;
    if (kind === 'image') {
      const url = typeof raw.url === 'string' && raw.url.startsWith('data:image/') ? raw.url : '';
      if (!url || url.length > maxImageUrlChars) return null;
      return {
        kind: 'image',
        name,
        locator: typeof raw.locator === 'string' && raw.locator ? raw.locator : `${root}/media/${name}`,
        url,
        size: Number.isFinite(raw.size) && raw.size >= 0 ? Math.floor(raw.size) : 0,
        mime: typeof raw.mime === 'string' && raw.mime ? raw.mime : 'image/png',
        linked: Boolean(raw.linked),
      };
    }
    if (kind === 'folder') return {kind, name};
    // Older notes have file metadata only. Keep the name without offering a download.
    const size = Number.isSafeInteger(raw.size) && raw.size >= 0 ? raw.size : 0;
    const match = typeof raw.url === 'string' && size <= maxFileBytes
      && /^data:[^,]*;base64,([A-Za-z0-9+/]*)(={0,2})$/.exec(raw.url);
    const hasContent = match && match[1].length === Math.ceil(size * 4 / 3)
      && (match[1].length + match[2].length) % 4 === 0;
    return {
      kind: 'file',
      name,
      size,
      url: hasContent ? raw.url : '',
      mime: typeof raw.mime === 'string' && raw.mime ? raw.mime : 'application/octet-stream',
    };
  }

  function load() {
    try {
      const saved = JSON.parse(storage?.getItem(storageKey) || 'null');
      const texts = list => Array.isArray(list) && list.every(x => typeof x === 'string');
      const named = x => typeof x?.path === 'string' && typeof x.name === 'string';
      // An earlier demo save kept each Lightbox's 待歸類 as `unsorted`: those are the cards it
      // listed itself, so they become its `own`.
      const own = b => b.own ?? b.unsorted;
      // Saves from before 新增資產 have no notes.
      const savedNotes = saved?.notes ?? [];
      if (Array.isArray(saved?.collections) && saved.collections.every(c => named(c) && texts(c.members))
        && Array.isArray(saved.lightboxes) && saved.lightboxes.every(b => named(b) && texts(b.layers) && texts(own(b)))
        && Array.isArray(savedNotes) && savedNotes.every(n => typeof n?.id === 'string' && typeof n.title === 'string' && typeof n.body === 'string')) {
        const ids = new Set([...assetById.keys(), ...savedNotes.map(n => n.id)]);
        const known = list => new Set(list.filter(id => ids.has(id)));
        for (const c of COLLECTIONS.filter(c => c.trash || c.name === '封存')) {
          if (!saved.collections.some(item => item.name === c.name)) saved.collections.push({...c, members: []});
        }
        return {
          draftEpoch: saved.draftEpoch,
          collections: saved.collections.map(c => ({path: c.path, name: c.name, trash: c.trash === true, members: known(c.members)})),
          lightboxes: saved.lightboxes.map(b => ({path: b.path, name: b.name, layers: b.layers, own: known(own(b))})),
          notes: savedNotes.map(({id, title, body, materials, coverIndex}) => ({
            id,
            title,
            body,
            coverIndex: Number.isInteger(coverIndex) ? coverIndex : undefined,
            materials: Array.isArray(materials) ? materials.map(sanitizeMaterial).filter(Boolean).slice(0, maxNoteMaterials) : [],
          })),
        };
      }
    } catch { /* fall back to the seed */ }
    return seed();
  }

  // Like lightbox.reconcile: no Lightbox lists itself a card one of its Collections lists. Every write saves,
  // so this holds after every write, for every Lightbox, whichever Lightbox the write came from.
  function reconcile() {
    for (const box of lightboxes) for (const id of tagged(box)) box.own.delete(id);
  }

  function snapshot() {
    return {
      draftEpoch,
      collections: collections.map(c => ({...c, members: new Set(c.members)})),
      lightboxes: lightboxes.map(b => ({...b, layers: [...b.layers], own: new Set(b.own)})),
      notes: notes.map(n => ({...n, materials: [...(n.materials || [])]})),
    };
  }

  function restore(prev) {
    ({collections, lightboxes, notes, draftEpoch} = prev);
  }

  function save({strict = false} = {}) {
    reconcile();
    const json = JSON.stringify({
      draftEpoch,
      collections: collections.map(c => ({...c, members: [...c.members]})),
      lightboxes: lightboxes.map(b => ({...b, own: [...b.own]})),
      notes,
    });
    if (strict && json.length > maxStorageChars) {
      fail('STORAGE_FULL', '瀏覽器示範儲存空間接近上限，無法保存這份內容。請減少素材或換較小的檔案。', 413);
    }
    try {
      storage?.setItem(storageKey, json);
    } catch {
      if (strict) fail('STORAGE_FULL', '瀏覽器示範儲存空間不足，無法保存這份內容。請減少素材或換較小的檔案。', 413);
    }
  }

  const collectionAt = path => collections.find(c => key(c.path) === key(path));
  const lightboxAt = path => lightboxes.find(b => key(b.path) === key(path));
  const layered = (box, c) => box.layers.some(p => key(p) === key(c.path));
  const layersOf = box => box.layers.map(collectionAt).filter(Boolean);
  const tagged = box => new Set(layersOf(box).flatMap(c => [...c.members]));
  // A Lightbox's cards: every member of a layered Collection, plus the cards it lists itself.
  const cardIds = box => new Set([...tagged(box), ...box.own]);
  // 待歸類, derived on every answer, so a Collection changed from another Lightbox shows here too.
  const unsorted = box => { const held = tagged(box); return [...box.own].filter(id => !held.has(id)); };
  const noteAt = id => notes.find(n => n.id === id);
  const known = id => assetById.has(id) || Boolean(noteAt(id));
  const nextNoteId = () => {
    let n = notes.length + 1;
    let id;
    do { id = `cccccccc-cccc-4ccc-8ccc-${String(n++).padStart(12, '0')}`; } while (known(id));
    return id;
  };
  // Sample assets have one synthetic art material; notes hold images, files, or folder names.
  const card = id => {
    const note = noteAt(id);
    if (!note) {
      const {title, body, locator, url} = assetById.get(id);
      return {id, title, body, primPath: `/Assets/i_${id.replaceAll('-', '')}`, materials: [{kind: 'image', name: locator.split('/').pop(), locator, url, linked: true}], issues: [], archived: false};
    }
    return {...note, primPath: `/Assets/i_${id.replaceAll('-', '')}`, materials: note.materials || [], issues: [], archived: false};
  };
  // A sample's saved edits shadow it in place, preserving the original card order.
  const ordered = ids => [...notes.filter(n => !assetById.has(n.id)).map(n => n.id), ...ASSETS.map(a => a.id)].filter(id => ids.has(id));
  const stateOf = (box, id) => {
    const tags = layersOf(box).filter(c => c.members.has(id));
    if (tags.some(c => c.name === '垃圾桶')) return 'trashed';
    return tags.some(c => c.name === '封存') ? 'archived' : 'active';
  };
  const activeCount = box => [...cardIds(box)].filter(id => stateOf(box, id) === 'active').length;
  const view = box => ({
    path: box.path,
    name: box.name,
    tags: layersOf(box).map(c => ({path: c.path, name: c.name, trash: c.trash, members: sorted(c.members)})),
    unsorted: sorted(unsorted(box)),
    assets: ordered(cardIds(box)).map(id => ({...card(id), state: stateOf(box, id)})),
    // Collections this Lightbox does not layer yet: what 加 tag offers.
    others: collections.filter(c => !layered(box, c)).map(c => ({path: c.path, name: c.name, trash: c.trash, members: c.members.size})),
  });
  // Every answer carries the recent list and the Lightbox it touched; the shell renders only from the latest one.
  const answer = (box, extra = {}) => ({...extra, lightbox: {
    draftEpoch,
    recent: lightboxes.map(b => ({path: b.path, name: b.name, tags: layersOf(b).length, cards: activeCount(b)})),
    current: box ? view(box) : null,
  }});
  const boxOrFail = path => lightboxAt(path) || fail('NO_LIGHTBOX', '找不到這個 Lightbox', 404);
  const collectionOrFail = path => collectionAt(path) || fail('NO_LIBRARY', '找不到這個資產庫', 404);
  const memberIds = data => (Array.isArray(data.members) ? data.members : []).filter(known);
  // The Collection with this name, or a new empty one.
  const collectionNamed = value => {
    const name = String(value || '').trim();
    if (!name || name.length > 60) fail('BAD_NAME', '請輸入 1 至 60 字的庫名', 400);
    const found = collections.find(other => nameKey(other.name) === nameKey(name));
    if (found) return {c: found, created: false};
    if (collectionAt(`${parent}/${name}`)) fail('DESTINATION_EXISTS', '目的庫名已存在');
    const c = {path: `${parent}/${name}`, name, trash: false, members: new Set()};
    collections.push(c);
    return {c, created: true};
  };
  // Opening a Lightbox moves it to the front of the recent list.
  const bump = box => { lightboxes = [box, ...lightboxes.filter(b => b !== box)]; save(); return box; };
  // A Lightbox is its folder: two folders with the same name are two Lightboxes.
  const newLightbox = (path, name) => {
    if (!name || name.length > 60) fail('BAD_NAME', '請輸入 1 至 60 字的 Lightbox 名稱', 400);
    if (lightboxAt(path)) fail('DESTINATION_EXISTS', '已經有同名的 Lightbox');
    return bump({path, name, layers: [], own: new Set()});
  };
  const layer = (box, c) => { if (!layered(box, c)) box.layers.push(c.path); };
  // An older save may predate the rule; bring it in line before the first answer.
  reconcile();

  function checkedMaterials(rawMaterials, existing = []) {
    if (!Array.isArray(rawMaterials)) fail('BAD_MATERIAL', '素材資料格式無效，無法保存', 400);
    if (rawMaterials.length > maxNoteMaterials) fail('TOO_MANY_MATERIALS', `單次示範最多加入 ${maxNoteMaterials} 份素材`, 400);
    const materials = [];
    for (const raw of rawMaterials) {
      if (raw?.kind === 'image' && typeof raw.url === 'string' && raw.url.length > maxImageUrlChars) {
        fail('IMAGE_TOO_LARGE', `圖片「${raw.name || '圖片'}」過大，示範模式存於瀏覽器 localStorage，請換較小的圖片。`, 413);
      }
      const clean = sanitizeMaterial(raw);
      if (!clean) fail('BAD_MATERIAL', '素材資料格式無效，無法保存', 400);
      if (clean.kind === 'file' && !clean.url) {
        const legacy = existing.some(m => m.kind === 'file' && !m.url && m.name === clean.name && m.size === clean.size);
        if (!legacy) fail('BAD_MATERIAL', '無法保存檔案內容，請重新選擇檔案。', 400);
      }
      materials.push(clean);
    }
    return materials;
  }

  function requireEditable(box, ids) {
    if (ids.some(id => stateOf(box, id) === 'trashed')) fail('IN_TRASH', '請先還原垃圾桶中的資產。');
  }

  const handlers = {
    bootstrap: () => ({token: 'demo', engine: 'demo', prototype: true, mode: 'demo', synthetic: true, samples: {root, parent}, ...answer(null)}),
    reset: () => {
      ({collections, lightboxes, notes} = seed());
      draftEpoch = crypto.randomUUID();
      save({strict: true});
      return {samples: {root, parent}, synthetic: true, ...answer(null)};
    },
    'lightbox/open': data => answer(bump(boxOrFail(data.path))),
    'lightbox/create': data => {
      const name = String(data.name || '').trim();
      return answer(newLightbox(`${lightboxRoot}/${name}`, name), {created: true});
    },
    // Like Obsidian's "open folder as vault": a folder that holds no Lightbox becomes a new, empty one.
    'lightbox/open-folder': data => {
      const folder = String(data.path || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
      const name = folder.split('/').pop().trim();
      if (!name) fail('BAD_PATH', '請輸入資料夾路徑', 400);
      const box = lightboxAt(folder);
      if (box) return answer(bump(box), {created: false});
      return answer(newLightbox(folder, name), {created: true});
    },
    'lightbox/layer': data => {
      const box = boxOrFail(data.lightbox);
      const {c, created} = data.collection ? {c: collectionOrFail(data.collection), created: false} : collectionNamed(data.name);
      const alreadyLayered = layered(box, c);
      const before = cardIds(box).size;
      layer(box, c);
      save();
      return answer(box, {name: c.name, created, alreadyLayered, added: cardIds(box).size - before});
    },
    // The Collection and its cards stay; cards with no other tag here leave this Lightbox (not to 待歸類).
    'lightbox/unlayer': data => {
      const box = boxOrFail(data.lightbox), c = collectionOrFail(data.collection);
      const before = cardIds(box).size;
      box.layers = box.layers.filter(p => key(p) !== key(c.path));
      save();
      return answer(box, {name: c.name, left: before - cardIds(box).size});
    },
    // Tag cards with a Collection (its path, or a name: found, or a new one); either way this Lightbox layers it.
    // With no cards it only layers the Collection: 加 tag with a typed name.
    'lightbox/tag': data => {
      const box = boxOrFail(data.lightbox);
      const ids = memberIds(data);
      requireEditable(box, ids);
      const {c, created} = data.collection ? {c: collectionOrFail(data.collection), created: false} : collectionNamed(data.name);
      const wasLayered = layered(box, c);
      const before = c.members.size;
      for (const id of ids) c.members.add(id);
      layer(box, c);
      save({strict: true});
      return answer(box, {name: c.name, created, layered: !created && !wasLayered, added: c.members.size - before});
    },
    // Untag: a card left with no tag in this Lightbox lands in its 待歸類, never in the trash.
    'lightbox/untag': data => {
      const box = boxOrFail(data.lightbox), c = collectionOrFail(data.collection);
      if (!layered(box, c)) fail('NOT_IN_LIGHTBOX', '這個 tag 不在這個 Lightbox 裡');
      const ids = memberIds(data);
      if (c.name !== '垃圾桶') requireEditable(box, ids);
      const removed = ids.filter(id => c.members.delete(id));
      const held = tagged(box);
      const caught = removed.filter(id => !held.has(id));
      for (const id of caught) box.own.add(id);
      save({strict: true});
      return answer(box, {name: c.name, removed: removed.length, unsorted: caught});
    },
    'lightbox/update-asset': data => {
      const box = boxOrFail(data.lightbox);
      const {id} = data;
      if (!cardIds(box).has(id)) fail('NO_ASSET', '找不到這份資產', 404);
      requireEditable(box, [id]);
      const current = card(id);
      const title = String(data.title ?? current.title).trim(), body = String(data.body ?? current.body).trim();
      const materials = checkedMaterials(data.materials ?? current.materials, current.materials);
      if (!title && !body && !materials.length) fail('EMPTY_NOTE', '標題、內容與素材都是空的，沒有保存', 400);
      if (title.length > 200 || body.length > 10000) fail('BAD_NOTE', '標題最多 200 字，內容最多 10000 字', 400);
      const {coverIndex = data.materials ? undefined : current.coverIndex} = data;
      const next = {id, title, body, materials};
      if (Number.isInteger(coverIndex) && materials[coverIndex]?.kind === 'image') next.coverIndex = coverIndex;
      const prev = snapshot();
      try {
        const index = notes.findIndex(n => n.id === id);
        if (index < 0) notes.push(next);
        else notes[index] = next;
        save({strict: true});
        return answer(box, {id, title});
      } catch (error) {
        restore(prev);
        throw error;
      }
    },
    // A new card with no tag waits in the Lightbox's 待歸類.
    'lightbox/add-asset': data => {
      const box = boxOrFail(data.lightbox);
      const title = String(data.title || '').trim(), body = String(data.body || '').trim();
      const materials = checkedMaterials(data.materials ?? []);
      if (!title && !body && !materials.length) fail('EMPTY_NOTE', '標題、內容與素材都是空的，沒有新增', 400);
      if (title.length > 200 || body.length > 10000) fail('BAD_NOTE', '標題最多 200 字，內容最多 10000 字', 400);
      const rawTags = Array.isArray(data.tags) ? data.tags : [];
      const uniqueNames = [];
      const seen = new Set();
      for (const raw of rawTags) {
        const trimmed = String(raw || '').trim();
        if (!trimmed) continue;
        if (trimmed.length > 60) fail('BAD_NAME', '請輸入 1 至 60 字的庫名', 400);
        const k = nameKey(trimmed);
        if (seen.has(k)) continue;
        seen.add(k);
        uniqueNames.push(trimmed);
      }
      const prev = snapshot();
      try {
        const tags = uniqueNames.map(collectionNamed);
        const id = nextNoteId();
        notes.unshift({id, title, body, materials});
        for (const {c} of tags) { c.members.add(id); layer(box, c); }
        if (!tags.length) box.own.add(id);
        save({strict: true});
        return answer(box, {id, title, tags: tags.map(({c}) => c.name), unsorted: !tags.length});
      } catch (error) {
        restore(prev);
        throw error;
      }
    },
  };

  return async function demoFetch(url, init = {}) {
    const action = new URL(url, 'http://demo.invalid').pathname.replace(/^\/api\/chet\//, '');
    let status = 200, body;
    try {
      if (!Object.hasOwn(handlers, action)) fail('NOT_FOUND', '找不到操作', 404);
      const before = ['lightbox/tag', 'lightbox/untag', 'reset'].includes(action) && snapshot();
      try {
        body = handlers[action](init.body ? JSON.parse(init.body) : {});
      } catch (error) {
        if (before) restore(before);
        throw error;
      }
    } catch (error) {
      status = error.status || 409;
      body = {error: error.message, code: error.code || 'CHET_ERROR'};
    }
    return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json; charset=utf-8'}});
  };
}
