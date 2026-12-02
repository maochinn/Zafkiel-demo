import {importManifest} from './import.mjs';
import {createDemoBackend, isDemoMode} from './demo-backend.mjs';

const $ = id => document.getElementById(id);
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sortTitle = new Intl.Collator('zh-Hant');
const ALL = '#/home';
const PAGE = 100;
const QUICK_TAGS = 3;
const RECENT_LIMIT = 20;
const demoMode = isDemoMode();
const demoBackend = demoMode ? createDemoBackend() : null;
let token, snapshot, pendingNote, busy = false, directory = false, manager = false;
let draftKey, draftTags, draftStored = true, savingMembership = false, routeVersion = 0;
let initialRead;
let importing=false;
let recentTags = [], recentKey;
let filters = new Set(), selectedTag = '', amount = PAGE, pickAmount = PAGE;
let tags = new Map(), assets = new Map();
const name = id => tags.get(id)?.name ?? (id === 'work' ? '工作庫' : '來源');
const available = id => !!tags.get(id)?.available;
const title = asset => asset.title || (!asset.incomplete&&asset.opinions.length ? '（空標題）' : '來源無法讀取');
const includes = (asset,id) => asset.tags.includes(id);
const sorted = rows => rows.sort((a,b) => ($('sort').value === 'desc' ? -1 : 1) *
  sortTitle.compare(a.title,b.title) || a.id.localeCompare(b.id));
const status = message => { $('membership-status').textContent = message; };
const searchTerm = value => value.trim().toLocaleLowerCase();
const matchesQuery = (asset, query) => !query ||
  [title(asset),asset.body,...asset.tags.map(name)].join(' ').toLocaleLowerCase().includes(query);
const chip = (id,action='open-tag',suffix='') =>
  `<button type="button" class="tag-chip" data-action="${action}" data-id="${id}">${esc(name(id))}${suffix}</button>`;

function rememberTags(ids) {
  if(!ids.length)return;
  recentTags=[...new Set([...ids,...recentTags])].slice(0,RECENT_LIMIT);
  try {localStorage.setItem(recentKey,JSON.stringify(recentTags));} catch {}
}

async function request(operation,data) {
  if (demoBackend) return demoBackend.call(operation, data);
  let response, result;
  try {
    response = await fetch('/api/chet/'+operation, data === undefined ? undefined : {
      method:'POST', headers:{'Content-Type':'application/json','X-Zafkiel-Token':token},
      body:JSON.stringify(data)
    });
    result = await response.json();
  } catch {
    throw Object.assign(new Error('無法取得服務回覆，請重新整理頁面確認。'), {phase:'unknown'});
  }
  if (!response.ok) throw Object.assign(new Error(result.error),result);
  return result;
}
async function read(paint=true) {
  const result = await request('snapshot',{});
  snapshot = result;
  tags = new Map(result.tags.map(item=>[item.id,item]));
  assets = new Map(result.assets.map(item=>[item.id,item]));
  filters = new Set([...filters].filter(id=>tags.has(id)));
  if(paint)render();
}
async function run(action, onError) {
  if(busy)return;
  busy=true;
  try {await action();}
  catch(error){(onError|| (error=>status(error.message)))(error);}
  finally {busy=false;}
}
const mutate = (op,data) => request(op,{...data,revision:snapshot.revision});

$('open-import').onclick=()=>{
  if(!snapshot||busy)return;
  $('import-form').reset();
  $('import-tag-option').hidden=!filters.size;
  $('import-apply-tags').checked=!!filters.size;
  $('import-status').textContent='';
  $('import-dialog').showModal();
};
$('import-dialog').addEventListener('cancel',event=>{if(importing)event.preventDefault();});
$('close-import').onclick=()=>$('import-dialog').close();
$('import-form').onsubmit=event=>{
  event.preventDefault();
  const file=$('import-file').files[0];
  if(!file||busy)return;
  void run(async()=>{
    importing=true;
    const controls=['import-file','import-apply-tags','start-import','close-import'].map($);
    for(const control of controls)control.disabled=true;
    $('import-status').textContent='正在讀取檔案…';
    const applied=$('import-apply-tags').checked?[...filters].map(name).sort():[];
    try {
      const result=await importManifest(file,{applied,revision:snapshot.revision,
        send:payload=>request('import',payload),progress:({created,replayed})=>{
          $('import-status').textContent=`正在匯入… 已新增 ${created} 筆，略過已匯入的 ${replayed} 筆。`;
        }});
      $('import-status').textContent=`匯入完成。新增 ${result.created} 筆，略過已匯入的 ${result.replayed} 筆。`+
        (result.issues?` ${result.issues} 個素材描述有問題，已保留原值。`:'');
    } catch(error) {
      $('import-status').textContent=error.message;
    } finally {
      try {await read();} catch(error) {$('import-status').textContent+=' 清單尚未更新：'+error.message;}
      importing=false;
      for(const control of controls)control.disabled=false;
    }
  });
};

function route() {
  const [pathname,query]=location.hash.slice(1).split('?');
  const params=new URLSearchParams(query);
  return {home:pathname==='/home'||pathname==='/tags',directory:pathname==='/tags',
    filters:params.getAll('tag'),query:params.get('q')||'',id:params.get('asset'),source:params.get('source')};
}
function navigate(changes, {replace=false,reader=false}={}) {
  const next={...route(),home:true,...changes};
  const params=new URLSearchParams();
  for(const id of next.filters)params.append('tag',id);
  if(next.query)params.set('q',next.query);
  if(next.id)params.set('asset',next.id);
  if(next.id&&next.source)params.set('source',next.source);
  const hash=(next.directory?'#/tags':ALL)+(params.size?'?'+params:'');
  if(hash===location.hash)return;
  history[replace?'replaceState':'pushState']({chetReader:reader},'',hash);
  void changeRoute();
}
async function changeRoute() {
  const version=++routeVersion;
  const {home,directory:nextDirectory,filters:nextFilters,query,id,source}=route();
  const page=$('asset-page');
  if(!home||!id){
    if(page.open)page.close();
  }
  $('launcher').hidden=home;
  $('workspace-shell').hidden=!home;
  if(!home)return;
  const changedView=directory!==nextDirectory||[...filters].join()!==nextFilters.join()||$('search').value!==query;
  if(changedView){amount=PAGE;manager=false;}
  directory=nextDirectory;
  filters=new Set(nextFilters.filter(tag=>!snapshot||tags.has(tag)));
  $('search').value=query;
  try {
    if(!snapshot){
      $('read-status').textContent='正在載入資產庫…';
      initialRead??=read(false).finally(()=>{initialRead=undefined;});
      await initialRead;
    }
    if(version!==routeVersion)return;
    render();
    if(id){
      const field=$(page.open?'reader-issues':'read-status');
      const previous=field.textContent;
      field.textContent='正在讀取資產…';
      await openAsset(id,source,version);
      if(version===routeVersion&&field===$('read-status'))field.textContent=previous;
    }
  } catch(error) {
    if(version!==routeVersion)return;
    if(page.open)$('reader-issues').textContent=error.message;
    else $('read-status').textContent=error.message;
  }
}
function filterTag(id, single=false) {
  const next=new Set(single?[]:filters);
  if(next.has(id))next.delete(id);
  else if(available(id))next.add(id);
  navigate({directory:false,filters:[...next],query:single?'':$('search').value,id:null},
    {replace:$('asset-page').open});
}
function chooseMember(asset,tag) {
  const member=includes(asset,tag), blocked=!available(tag);
  return `<div class="member-row"><span>${esc(member ? name(tag) : title(asset))}</span><button data-action="membership" type="button" data-tag="${tag}" data-id="${asset.id}" ${blocked?'disabled':''}>${member?'移出':'加入'}</button></div>`;
}
function renderManager() {
  $('tag-manager').hidden=!manager;
  $('add-to-tag').setAttribute('aria-expanded',String(manager));
  if(!manager)return;
  $('manage-tag').innerHTML='<option value="" disabled>請選擇一個目標 tag</option>'+[...filters].map(id=>
    `<option value="${id}" ${available(id)?'':'disabled'}>${esc(name(id))}</option>`).join('');
  $('manage-tag').value=selectedTag;
  const query=searchTerm($('candidate-query').value);
  const matches=selectedTag ? sorted([...assets.values()].filter(item=>!includes(item,selectedTag) &&
    matchesQuery(item,query))) : [];
  $('manager-rows').innerHTML=selectedTag ?
    matches.slice(0,pickAmount).map(item=>chooseMember(item,selectedTag)).join('')||
      '<p class="hint">沒有符合的既有資產。</p>' : '<p class="hint">請先選擇目標 tag。</p>';
  $('more-candidates').hidden=matches.length<=pickAmount;
}
function renderCard(asset) {
  return `<article class="asset-card" data-asset-id="${asset.id}"><div class="card-content">
    <h2><button class="asset-open" type="button" data-action="asset" data-id="${asset.id}">${esc(title(asset))}</button></h2>
    <p class="card-caption">${esc(asset.body)}</p>${asset.incomplete?'<p class="asset-issue">來源內容不完整</p>':''}
    <div class="chips">${asset.tags.map(id=>chip(id)).join('')}</div></div></article>`;
}
function sidebarTag(tag,count) {
  const label=!tag.available?'讀取失敗':count!==tag.count?`${count} / ${tag.count} 筆`:`${count} 筆`;
  return `<button type="button" class="tag-filter" data-action="filter" data-id="${tag.id}" aria-pressed="${filters.has(tag.id)}"><span>${esc(tag.name)}</span><span class="tag-count" ${tag.available&&count!==tag.count?'title="符合條件／全庫"':''}>${label}</span></button>`;
}
function render() {
  if(!snapshot)return;
  const focused=document.activeElement?.dataset;
  const focusKey=focused?.action&&[focused.action,focused.id,focused.tag];
  $('workspace-page').hidden=directory;
  $('tag-directory').hidden=!directory;
  const missing=[...tags.values()].filter(tag=>!tag.available);
  $('read-status').textContent=missing.length ? missing.map(t=>t.name).join('、')+
    ' 暫時無法讀取。可讀結果可能不完整。' : '';
  const paused=[...filters].some(id=>!available(id));
  const query=searchTerm($('search').value);
  const active=[...filters];
  const matches=paused?[]:sorted([...assets.values()].filter(asset=>active.every(id=>includes(asset,id)) &&
    matchesQuery(asset,query)));
  const counts=new Map();
  for(const asset of matches)for(const id of asset.tags)counts.set(id,(counts.get(id)||0)+1);
  const tagList=[...tags.values()];
  $('source-links').innerHTML=tagList
    .filter(tag=>counts.has(tag.id)||filters.has(tag.id)||(tag.available&&tag.count===0))
    .sort((a,b)=>(counts.get(b.id)||0)-(counts.get(a.id)||0)||sortTitle.compare(a.name,b.name))
    .map(tag=>sidebarTag(tag,counts.get(tag.id)||0)).join('');
  $('active-tags').innerHTML=[...filters].map(id=>chip(id,'filter',available(id)?' ×':'（讀取失敗） ×')).join('');
  $('view-title').textContent=[...filters].map(name).join(' ＋ ')||'首頁';
  $('asset-count').textContent=paused?'篩選已暫停':`${matches.length} 筆資產`;
  $('empty-state').hidden=!!matches.length;
  $('empty-results').textContent=paused?'所選 tag 暫時無法讀取。':filters.size||query?'沒有資產符合目前條件。':'工作庫目前沒有資產。';
  $('reset-view').hidden=!filters.size&&!query;
  $('more-assets').hidden=matches.length<=amount;
  $('add-to-tag').hidden=![...filters].some(available);
  $('assets').innerHTML=directory?'':matches.slice(0,amount).map(renderCard).join('');
  if(directory)$('directory-tags').innerHTML=tagList.map(tag=>
    `<button type="button" class="tag-chip" data-action="open-tag" data-id="${tag.id}" ${tag.available?'':'disabled'}>${esc(tag.name)} <span>${tag.count??'讀取失敗'}</span></button>`).join('');
  renderManager();
  renderDraftTags();
  renderMembershipBusy();
  if(focusKey)[...document.querySelectorAll('[data-action]')].find(el=>
    [el.dataset.action,el.dataset.id,el.dataset.tag].every((item,i)=>item===focusKey[i]))?.focus({preventScroll:true});
}

function renderTagChoices(asset) {
  const ranks=new Map(recentTags.map((id,index)=>[id,index]));
  const choices=[...tags.values()].filter(tag=>tag.available&&!includes(asset,tag.id)).sort((a,b)=>
    (ranks.get(a.id)??RECENT_LIMIT)-(ranks.get(b.id)??RECENT_LIMIT)||b.count-a.count||sortTitle.compare(a.name,b.name));
  const button=tag=>`<button type="button" class="tag-choice" data-action="membership" data-id="${asset.id}" data-tag="${tag.id}" aria-label="加入 ${esc(tag.name)}"><span aria-hidden="true">＋</span> ${esc(tag.name)}</button>`;
  $('reader-quick-tags').innerHTML=asset.incomplete?'':choices.slice(0,QUICK_TAGS).map(button).join('');
  const picker=$('reader-tag-picker');
  picker.hidden=!!asset.incomplete||choices.length<=QUICK_TAGS;
  if(picker.hidden){picker.open=false;$('reader-tag-query').value='';}
  const query=$('reader-tag-query').value.trim().toLocaleLowerCase();
  const more=query?choices.filter(tag=>tag.name.toLocaleLowerCase().includes(query)):choices.slice(QUICK_TAGS);
  $('reader-tag-choices').innerHTML=more.map(button).join('')||'<p class="hint">沒有符合的 tag。</p>';
}

function renderReaderTags(asset) {
  $('reader-tags').innerHTML=asset.tags.map(id=>{
    const reason=!available(id)?'此 tag 暫時無法使用':!asset.local&&asset.tags.length===1?'來源資產至少需要一個 tag':'';
    return `<span class="editable-tag" ${reason?`title="${reason}"`:''}>${chip(id)}<button type="button" class="tag-remove" data-action="membership" data-id="${asset.id}" data-tag="${id}" aria-label="移除 ${esc(name(id))}" ${reason?'disabled':''}>×</button></span>`;
  }).join('');
  renderTagChoices(asset);
}

function renderReaderSources(asset, source) {
  const opinions=asset.opinions.filter(item=>item.tag!=='work');
  $('reader-sources').hidden=!source&&asset.opinions.length<2;
  $('reader-opinions').innerHTML=new Set(asset.opinions.map(item=>item.value)).size>1
    ? asset.opinions.map(item=>`<p><strong>${esc(name(item.tag))}</strong> ${esc(item.value||'（空標題）')}</p>`).join('') : '';
  $('reader-source-actions').innerHTML=(source
    ? `<button type="button" data-action="asset" data-id="${asset.id}">查看合成版本</button>` : '')+
    opinions.filter(item=>item.tag!==source).map(item=>
      `<button type="button" data-action="asset" data-id="${asset.id}" data-tag="${item.tag}">來源版本 · ${esc(name(item.tag))}</button>`).join('');
}

async function openAsset(id, source, version) {
  const result=await request('asset',{id,source:source||undefined});
  if(version!==routeVersion)return;
  const {asset,revision,issues}=result;
  const statusEl=$('reader-issues');
  $('reader-context').textContent=source?'來源版本 · '+name(source):'合成版本';
  $('reader-title').textContent=title(asset);
  $('reader-body').textContent=asset.body;
  $('asset-page').dataset.assetId=id;
  $('reader-tag-picker').open=false;
  $('reader-tag-query').value='';
  $('reader-tag-status').textContent='';
  renderReaderTags({...asset,incomplete:assets.get(id)?.incomplete});
  renderMembershipBusy();
  renderReaderSources(asset,source);
  $('reader-preview').hidden=!asset.materials.length;
  $('reader-preview-title').textContent='檔案預覽（'+asset.materials.length+'）';
  $('reader-materials').replaceChildren();
  statusEl.textContent=issues.length?'讀取不完整：'+[...new Set(issues.map(i=>i.code))].join('、'):'';
  for(const material of asset.materials.slice(0,100)){
    const b=document.createElement('button');
    b.type='button';b.className='material-button';
    const filename=material.displayName || material.locator?.split(/[\\/]/).pop() || '來源無法定位';
    const extension=filename.match(/\.([a-z0-9]{1,6})$/i)?.[1];
    const badge=document.createElement('span');
    badge.className='reader-file-type';badge.textContent=extension?.toUpperCase() || '檔案';
    badge.setAttribute('aria-hidden','true');
    const label=document.createElement('span');label.textContent=filename;
    b.append(badge,label);
    b.disabled=!material.locator || !!issues.length;
    b.onclick=()=>void run(async()=>{
      const ticket=await request('media',{assetId:id,source,revision,materialPath:material.path});
      const link=document.createElement('a');
      link.href=ticket.url;link.target='_blank';link.rel='noopener';link.textContent='開啟／下載 '+ticket.name;
      const preview=$('material-result');preview.replaceChildren(link);
      const kind=ticket.mime.startsWith('image/')?'img':ticket.mime.startsWith('video/')?'video':
        ticket.mime.startsWith('audio/')?'audio':null;
      if(kind){const node=document.createElement(kind);node.className='material-preview';node.src=ticket.url;
        if(kind==='img')node.alt=ticket.name;else {node.controls=true;node.preload='metadata';}
        preview.prepend(node);}
    },e=>{statusEl.textContent=e.message;});
    $('reader-materials').append(b);
  }
  if(asset.materials.length>100)statusEl.textContent+=' 此 prototype 顯示前 100 份素材。';
  $('material-result').replaceChildren();
  if(!$('asset-page').open)$('asset-page').showModal();
  $('reader-title').focus();
}

function closeReader() {
  if(history.state?.chetReader)history.back();
  else navigate({id:null,source:null},{replace:true});
}
function renderMembershipBusy() {
  for(const button of document.querySelectorAll('button[data-action=membership]')){
    if(savingMembership&&!button.disabled){button.disabled=true;button.dataset.saving='';}
    else if(!savingMembership&&'saving' in button.dataset){button.disabled=false;delete button.dataset.saving;}
  }
}
$('asset-page').addEventListener('cancel',event=>{event.preventDefault();closeReader();});
$('asset-page').addEventListener('close',()=>{
  if($('workspace-shell').hidden||directory)return;
  const button=$('assets').querySelector(`.asset-open[data-id="${$('asset-page').dataset.assetId}"]`);
  (button||$('view-title')).focus({preventScroll:true});
});
document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-action]');
  if(!button){
    const card=event.target.closest('.asset-card');
    if(card&&!event.target.closest('button,a,input,label,details')&&!String(getSelection()))card.querySelector('.asset-open').click();
    if(event.target===$('asset-page'))closeReader();
    return;
  }
  const {action,id,tag}=button.dataset;
  if(action==='filter')filterTag(id);
  if(action==='open-tag')filterTag(id,true);
  if(action==='asset'){
    const current=route();
    navigate({id,source:tag},{replace:!!current.id,reader:current.id?!!history.state?.chetReader:true});
  }
  if(action==='membership'&&!busy)void run(async()=>{
    const inReader=$('asset-page').open;
    const include=!includes(assets.get(id),tag);
    const label=title(assets.get(id));
    const field=$(inReader?'reader-tag-status':'manager-status');
    savingMembership=true;renderMembershipBusy();
    field.textContent='正在儲存「'+label+'」的 tag…';
    try {
      await mutate('membership',{id,tag,include});
      if(include)rememberTags([tag]);
      await read();
      field.textContent=include?'已將「'+label+'」加入 '+name(tag)+'。':'已從「'+label+'」移除 '+name(tag)+'。';
      if(inReader&&route().id===id&&assets.has(id)){
        renderReaderTags(assets.get(id));
      }else if(!inReader&&manager){
        ($('manager-rows').querySelector('button')||$('candidate-query')).focus();
      }
    } catch(error) {
      field.textContent=error.message;
    } finally {
      savingMembership=false;renderMembershipBusy();
    }
    if(inReader&&route().id===id&&$('asset-page').open){
      const edited=$('reader-tags').querySelector(`button[data-tag="${tag}"]:enabled`)||
        $('reader-quick-tags').querySelector(`button[data-tag="${tag}"]`);
      (edited||($('reader-tag-picker').open?$('reader-tag-query'):$('reader-title'))).focus();
    }
  });
});

$('open-vault').onsubmit=event=>{event.preventDefault();location.hash=ALL;};
$('home-link').onclick=event=>{event.preventDefault();navigate({directory:false,filters:[],query:'',id:null});};
$('reset-view').onclick=()=>navigate({directory:false,filters:[],query:'',id:null});
$('show-tags').onclick=()=>{navigate({directory:true,id:null});$('directory-title').focus();};
$('search').oninput=()=>{amount=PAGE;navigate({directory:false,query:$('search').value,id:null},{replace:!directory});};
$('sort').onchange=()=>{amount=PAGE;render();};
$('more-assets').onclick=()=>{amount+=PAGE;render();};
$('add-to-tag').onclick=()=>{
  manager=true;selectedTag=filters.size===1?[...filters][0]:'';
  pickAmount=PAGE;$('candidate-query').value='';$('manager-status').textContent='';
  renderManager();renderMembershipBusy();$('manage-tag').focus();
};
$('manage-tag').onchange=event=>{selectedTag=event.target.value;pickAmount=PAGE;renderManager();renderMembershipBusy();};
$('candidate-query').oninput=()=>{pickAmount=PAGE;renderManager();renderMembershipBusy();};
$('more-candidates').onclick=()=>{pickAmount+=PAGE;renderManager();renderMembershipBusy();};
$('close-manager').onclick=()=>{manager=false;renderManager();$('add-to-tag').focus();};
$('close-asset').onclick=closeReader;
$('reader-tag-query').oninput=()=>{
  const asset=assets.get($('asset-page').dataset.assetId);
  if(asset)renderTagChoices(asset);
};
$('create-empty').onclick=()=>{
  if(!snapshot||busy)return;
  $('create-form').reset();$('name-error').textContent='';$('new-tag-dialog').showModal();$('collection-name').focus();
};
$('cancel-tag').onclick=()=>$('new-tag-dialog').close();
$('create-form').onsubmit=event=>{
  event.preventDefault();
  void run(async()=>{
    const result=await mutate('tag',{name:$('collection-name').value});
    $('new-tag-dialog').close();await read();filterTag(result.tag,true);$('view-title').focus();
  },error=>{($('new-tag-dialog').open?$('name-error'):$('membership-status')).textContent=error.message;});
};
function renderDraftTags() {
  $('note-title').readOnly=$('note-body').readOnly=!!pendingNote;
  if(!draftTags)return;
  $('note-tags').innerHTML=draftTags.map(id=>`<button type="button" class="tag-chip" data-draft-remove="${id}" aria-label="移除記事 tag ${esc(name(id))}">${esc(name(id))} ×</button>`).join('');
  const choices=[...tags.values()].filter(tag=>tag.available&&!draftTags.includes(tag.id));
  $('note-add-tag').innerHTML='<option value="">＋ 加入 tag</option>'+choices.map(tag=>
    `<option value="${tag.id}">${esc(tag.name)}</option>`).join('');
  $('note-add-tag').hidden=!choices.length||!!pendingNote;
  for(const button of $('note-tags').querySelectorAll('button'))button.disabled=!!pendingNote;
}
function storeDraft() {
  if(!draftTags)return;
  try {
    sessionStorage.setItem(draftKey,JSON.stringify({title:$('note-title').value,
      body:$('note-body').value,tags:draftTags,pendingNote}));
    draftStored=true;
  } catch {draftStored=false;}
}
function showNote(open) {
  if(!snapshot||busy)return;
  if(open&&directory)navigate({directory:false,id:null});
  if(open&&!draftTags){draftTags=[...filters];storeDraft();}
  renderDraftTags();
  $('open').hidden=open;$('open').setAttribute('aria-expanded',String(open));$('expanded').hidden=!open;
  (open?$('note-title'):$('open')).focus();
}
function finishNote() {
  pendingNote=undefined;draftTags=undefined;draftStored=true;
  renderDraftTags();
  try {sessionStorage.removeItem(draftKey);} catch {}
  $('expanded').reset();$('expanded').hidden=true;$('open').hidden=false;
  $('open').setAttribute('aria-expanded','false');$('note-status').textContent='';
  $('note-recheck').hidden=true;$('complete').disabled=false;$('open').focus();
}
$('open').onclick=$('new').onclick=()=>showNote(true);
$('cancel-note').onclick=()=>{if(!busy)finishNote();};
$('expanded').oninput=storeDraft;
$('note-title').onkeydown=event=>{
  if(event.key==='Enter'&&!event.isComposing){event.preventDefault();$('note-body').focus();}
};
$('note-add-tag').onchange=event=>{
  if(!event.target.value||pendingNote)return;
  draftTags.push(event.target.value);renderDraftTags();storeDraft();
};
$('note-tags').onclick=event=>{
  const id=event.target.closest('button')?.dataset.draftRemove;
  if(!id||pendingNote)return;
  draftTags=draftTags.filter(tag=>tag!==id);renderDraftTags();storeDraft();
  ($('note-add-tag').hidden?$('note-body'):$('note-add-tag')).focus();
};
$('expanded').onsubmit=event=>{
  event.preventDefault();
  if(!snapshot||pendingNote)return;
  const noteTitle=$('note-title').value, body=$('note-body').value;
  const noteTags=[...draftTags];
  if(!noteTitle.trim()&&!body.trim()){finishNote();return;}
  void run(async()=>{
    pendingNote={title:noteTitle,body,tags:noteTags};
    $('complete').disabled=true;renderDraftTags();storeDraft();
    await mutate('note',{title:noteTitle,body,tags:noteTags});
    rememberTags(noteTags);
    finishNote();status('已保存至工作庫。');await read();
  },error=>{
    if($('expanded').hidden){status('已保存，請重新整理頁面。');return;}
    $('note-status').textContent=error.message;
    if(['unknown','saved-unverified'].includes(error.phase)){
      pendingNote={id:error.assetId,title:noteTitle,body,tags:noteTags};
      $('complete').disabled=true;$('note-recheck').hidden=false;
      $('note-status').textContent+=' 保存結果未確認，請先核對。';
    }else{pendingNote=undefined;$('complete').disabled=false;}
    renderDraftTags();storeDraft();
  });
};
$('note-recheck').onclick=()=>void run(async()=>{
  await read();
  const pending=pendingNote;
  if(pending?.id&&assets.has(pending.id)){
    const {asset,issues}=await request('asset',{id:pending.id});
    if(!issues.length&&asset.title===pending.title&&asset.body===pending.body&&
       asset.tags.length===pending.tags.length&&pending.tags.every(id=>asset.tags.includes(id))){
      finishNote();status('已重新核對這筆記事和全部 tag。');return;
    }
  }
  $('note-status').textContent='仍無法確認這次發布，請勿直接重送。';
},error=>{$('note-status').textContent=error.message;});
window.addEventListener('hashchange',changeRoute);
window.addEventListener('beforeunload',event=>{
  if(importing||!draftStored||(pendingNote&&$('note-recheck').hidden)){event.preventDefault();event.returnValue='';}
});
try {
  const info=await request('bootstrap');
  token=info.token;
  recentKey='chet:recent-tags:'+info.workspace;
  draftKey='chet:draft:'+info.workspace;
  try {
    const saved=JSON.parse(localStorage.getItem(recentKey));
    if(Array.isArray(saved))recentTags=saved.filter(id=>typeof id==='string').slice(0,RECENT_LIMIT);
  } catch {}
  try {
    const restored=JSON.parse(sessionStorage.getItem(draftKey));
    if(restored){
      draftTags=restored.tags;pendingNote=restored.pendingNote;
      $('note-title').value=restored.title;$('note-body').value=restored.body;
      $('open').hidden=true;$('open').setAttribute('aria-expanded','true');$('expanded').hidden=false;
      $('note-status').textContent=pendingNote?'上次保存結果未確認，請先核對。':'已恢復未儲存的記事。';
      $('complete').disabled=!!pendingNote;$('note-recheck').hidden=!pendingNote;
    }
  } catch {}
  $('work-name').textContent=info.workspace;
  $('work-selection').textContent='目前選取：'+info.workspace;
  if(demoMode){
    document.documentElement.dataset.chetMode='demo';
    const intro=document.querySelector('#open-vault .form-intro');
    if(intro)intro.textContent='Chet · 示範模式（與原型同一份 UI）';
    $('open-import').hidden=true;
  }
  changeRoute();
} catch(error) {$('launch-status').textContent=error.message;}
