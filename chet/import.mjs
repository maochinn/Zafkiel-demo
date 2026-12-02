const MAX_ROWS=5000;
const MAX_BYTES=8*1024*1024-1024;
const encoder=new TextEncoder();

async function* lines(file) {
  const stream=file.stream().pipeThrough(new TextDecoderStream('utf-8',{fatal:true}));
  let remaining='';
  for await(const chunk of stream){
    const parts=chunk.split('\n');
    if(parts.length===1){
      remaining+=chunk;
      if(remaining.length>MAX_BYTES)throw Error('單筆資料超過匯入大小上限。');
      continue;
    }
    parts[0]=remaining+parts[0];
    remaining=parts.pop();
    yield* parts;
  }
  if(remaining)yield remaining;
}

export async function importManifest(file,{applied=[],revision,send,progress=()=>{}}){
  let previous='chet-jsonl-v1', rows=[], bytes=0, lineNumber=0;
  let created=0, replayed=0, issues=0, firstLine=0, lastLine=0;
  async function commit(){
    if(!rows.length)return;
    const material=encoder.encode(JSON.stringify([previous,rows]));
    const batchId=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',material)),
      value=>value.toString(16).padStart(2,'0')).join('');
    try {
      const result=await send({batchId,revision,assets:rows});
      revision=result.revision;
      if(result.replayed)replayed+=result.count;
      else created+=result.count;
      issues+=result.issues;
      progress({created,replayed,issues});
    } catch(error) {
      throw Error(`第 ${firstLine}–${lastLine} 行：${error.message}`,{cause:error});
    }
    previous=batchId;rows=[];bytes=0;
  }
  try {
    for await(const line of lines(file)){
      lineNumber++;
      if(!line.trim())continue;
      if(line.length>MAX_BYTES)throw Error(`第 ${lineNumber} 行超過單筆大小上限。`);
      let row;
      try {row=JSON.parse(line);} catch {throw Error(`第 ${lineNumber} 行不是有效的 JSON。`);}
      if(!row||typeof row!=='object'||Array.isArray(row))throw Error(`第 ${lineNumber} 行必須是一筆資產。`);
      if(applied.length){
        if(row.tags!==undefined&&!Array.isArray(row.tags))throw Error(`第 ${lineNumber} 行的 tags 必須是陣列。`);
        row.tags=[...new Set([...(row.tags||[]),...applied])];
      }
      const size=encoder.encode(JSON.stringify(row)).length+1;
      if(size>MAX_BYTES)throw Error(`第 ${lineNumber} 行超過單筆大小上限。`);
      if(bytes+size>MAX_BYTES)await commit();
      if(!rows.length)firstLine=lineNumber;
      lastLine=lineNumber;rows.push(row);bytes+=size;
      if(rows.length===MAX_ROWS)await commit();
    }
    await commit();
    if(!created&&!replayed)throw Error('檔案沒有可匯入的資產。');
  } catch(error) {
    throw Error(`${error.message} 本次已確認新增 ${created} 筆，略過 ${replayed} 筆。可用相同檔案與 tag 選項重試。`,{cause:error});
  }
  return {created,replayed,issues};
}
