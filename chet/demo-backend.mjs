/** In-memory Chet client for the same UI tree as the live prototype (Q14). */

const FIXTURES = [
  {id: '11111111-1111-4111-8111-111111111111', body: '日出前的北堤。霧把遠處的燈和堤線隔開。',
    material: '北堤照片.jpg', titles: {archive: '北堤，凌晨五點', coast: '北堤晨霧'}},
  {id: '22222222-2222-4222-8222-222222222222', body: '記錄漲退潮時間及觀察位置。',
    material: '潮位.txt', titles: {archive: '潮位觀測筆記'}},
  {id: '33333333-3333-4333-8333-333333333333', body: '舊測候站外牆與海側入口。',
    material: '測候站.jpg', titles: {archive: '舊測候站'}},
  {id: '44444444-4444-4444-8444-444444444444', body: '從漁港沿岸到防波堤的步行路線。',
    material: '路線圖.pdf', titles: {coast: '防波堤路線圖'}},
  {id: '55555555-5555-4555-8555-555555555555', body: '黎明時在岸邊錄下的環境聲。',
    material: '環境音.wav', titles: {archive: '岸邊環境音', coast: '岸邊環境音'}},
  {id: '66666666-6666-4666-8666-666666666666', body: '把北堤照片留在封面的版面提案。',
    material: '封面.pdf', titles: {picks: '展覽封面提案'}},
];

const SOURCE_TAGS = [
  {id: 'archive', name: '影像檔案', members: [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555',
  ]},
  {id: 'coast', name: '海岸計畫', members: [
    '11111111-1111-4111-8111-111111111111',
    '44444444-4444-4444-8444-444444444444',
    '55555555-5555-4555-8555-555555555555',
  ]},
  {id: 'picks', name: '展覽選件', members: [
    '11111111-1111-4111-8111-111111111111',
    '66666666-6666-4666-8666-666666666666',
  ]},
];

function fail(message, extra = {}) {
  throw Object.assign(new Error(message), extra);
}

function hash(n) {
  return n.toString(16).padStart(64, '0');
}

export function isDemoMode(doc = globalThis.document, loc = globalThis.location) {
  if (loc && new URLSearchParams(loc.search).has('demo')) return true;
  return doc?.documentElement?.dataset?.chetMode === 'demo';
}

export function createDemoBackend() {
  let revision = 1;
  let noteSequence = 0;
  let nextTag = 1;
  let assets = [];
  let tags = [];
  const membership = new Map();
  const unavailable = new Set();

  function bump() {
    revision += 1;
    return hash(revision);
  }

  function currentRevision() {
    return hash(revision);
  }

  function requireFresh(payload) {
    if (!payload || payload.revision !== currentRevision()) {
      fail('工作庫或來源已變動，請重新整理頁面', {code: 'STALE_STAGE', status: 409});
    }
  }

  function tagRow(tag) {
    const available = !unavailable.has(tag.id);
    const count = available
      ? assets.filter(asset => membership.get(tag.id)?.has(asset.id)).length
      : null;
    return {id: tag.id, name: tag.name, available, count};
  }

  function opinionsFor(asset) {
    if (asset.local) {
      return [{tag: 'work', value: asset.title || '（空標題）'}];
    }
    return SOURCE_TAGS.flatMap(tag => {
      if (unavailable.has(tag.id) || !Object.hasOwn(asset.titles, tag.id)) return [];
      return [{tag: tag.id, value: asset.titles[tag.id]}];
    });
  }

  function resolvedTitle(asset) {
    return opinionsFor(asset)[0]?.value ?? '';
  }

  function snapshotAsset(asset) {
    const tagsForAsset = tags
      .filter(tag => !unavailable.has(tag.id) && membership.get(tag.id)?.has(asset.id))
      .map(tag => tag.id);
    return {
      id: asset.id,
      title: resolvedTitle(asset),
      body: asset.body.slice(0, 512),
      tags: tagsForAsset,
      local: !!asset.local,
      opinions: opinionsFor(asset),
      incomplete: false,
    };
  }

  function reset() {
    revision = 1;
    noteSequence = 0;
    nextTag = 1;
    unavailable.clear();
    assets = FIXTURES.map(item => ({...item, local: false, title: ''}));
    tags = SOURCE_TAGS.map(tag => ({id: tag.id, name: tag.name}));
    membership.clear();
    for (const tag of SOURCE_TAGS) membership.set(tag.id, new Set(tag.members));
  }

  reset();

  return {
    async call(operation, data) {
      if (operation === 'bootstrap') {
        return {
          token: 'demo',
          engine: 'demo',
          integrated: false,
          samples: true,
          workspace: '示範工作庫',
        };
      }
      if (operation === 'snapshot') {
        return {
          assets: assets.map(snapshotAsset).sort((a, b) => a.id.localeCompare(b.id)),
          tags: tags.map(tagRow),
          revision: currentRevision(),
        };
      }
      if (operation === 'asset') {
        const asset = assets.find(row => row.id === data?.id);
        if (!asset) fail('找不到資產', {code: 'MISSING_ASSET', status: 404});
        const source = data?.source;
        const materials = asset.material
          ? [{path: '/demo/' + asset.material, locator: asset.material, displayName: asset.material, kind: 'file'}]
          : [];
        let title = resolvedTitle(asset);
        let body = asset.body;
        if (source) {
          const opinion = opinionsFor(asset).find(item => item.tag === source);
          if (!opinion) fail('找不到來源版本', {code: 'BAD_SOURCE', status: 400});
          title = opinion.value;
        }
        return {
          asset: {
            id: asset.id,
            title,
            body,
            tags: snapshotAsset(asset).tags,
            local: !!asset.local,
            opinions: opinionsFor(asset),
            materials,
          },
          revision: currentRevision(),
          issues: [],
        };
      }
      if (operation === 'tag') {
        requireFresh(data);
        const name = String(data?.name || '').trim();
        if (!name) fail('請輸入 tag 名稱。', {status: 400});
        if (tags.some(tag => tag.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          fail('已有同名 tag。', {status: 409});
        }
        const id = 'new-' + nextTag++;
        tags.push({id, name});
        membership.set(id, new Set());
        return {tag: id, revision: bump()};
      }
      if (operation === 'membership') {
        requireFresh(data);
        const tag = tags.find(row => row.id === data?.tag);
        const asset = assets.find(row => row.id === data?.id);
        if (!tag || !asset) fail('找不到 tag 或資產', {status: 404});
        if (unavailable.has(tag.id)) fail('暫時無法讀取這個 tag。', {status: 400});
        const members = membership.get(tag.id);
        if (data.include) members.add(asset.id);
        else {
          const remaining = tags.filter(row =>
            !unavailable.has(row.id) && membership.get(row.id)?.has(asset.id)).length;
          if (!asset.local && remaining <= 1 && members.has(asset.id)) {
            fail('來源資產至少需要一個 tag。', {status: 400});
          }
          members.delete(asset.id);
        }
        return {revision: bump()};
      }
      if (operation === 'note') {
        requireFresh(data);
        const noteTags = Array.isArray(data?.tags) ? data.tags : [];
        if (noteTags.some(id => unavailable.has(id) || !tags.some(tag => tag.id === id))) {
          fail('選取的 tag 暫時無法讀取。請恢復讀取或移除該篩選後再儲存。', {status: 400});
        }
        const id = '77777777-7777-4777-8777-' + String(++noteSequence).padStart(12, '0');
        const title = String(data?.title || '');
        const body = String(data?.body || '');
        assets.push({id, title, body, material: '', local: true, titles: {}});
        for (const tagId of noteTags) membership.get(tagId)?.add(id);
        return {id, revision: bump()};
      }
      if (operation === 'import') {
        fail('示範模式不寫入 JSONL 匯入。請用工作庫原型伺服器。', {
          code: 'DEMO_IMPORT_UNSUPPORTED',
          status: 400,
        });
      }
      if (operation === 'media') {
        fail('示範模式沒有真實素材檔。', {code: 'DEMO_MEDIA', status: 400});
      }
      fail('找不到操作', {status: 404});
    },
    /** Test helper: mark a source tag unread, then clear with reload via snapshot only. */
    setUnavailable(tagId, on) {
      if (on) unavailable.add(tagId);
      else unavailable.delete(tagId);
    },
    reset,
  };
}
