import {setTimeout as delay} from 'node:timers/promises';
import {getJson,SourceError,today} from './shared.mjs';
import {previewAssets,isPreviewPage,nameKey,synopsisKey,coverAsset,matchesReleaseDate,editionVersion} from './mapping.mjs';
import {episodeIds} from './content-recheck.mjs';
import {normalizePremiereDate,classifyRelease} from './release.mjs';
import SeaFilters from '../dist/sea-filters.js';

const mid=2108362413,validBV=value=>/^BV[0-9A-Za-z]{10}$/.test(value);
export const postLimit=30;
export function mergePublisherSeeds(cache,seeds){
 for(const seed of seeds){
  const id=seed.season_id,old=cache[id];
  if(old?.available===false)continue;
  if(!old||!old.episodeCount&&!old.previews?.length&&old.checkedAt<=seed.checkedAt)cache[id]={...old,...seed};
  else if(!old.seaUpload&&old.previews?.some(p=>p.id===seed.seaUpload.epId&&p.bvid===seed.seaUpload.bvid))cache[id]={...old,seaUpload:seed.seaUpload};
 }
}

// A space entry is only a lead. Check the uploader, redirect and the exact episode on the season.
export async function collectPublisher({cache,known,day=today(),request=getJson,pause=delay}){
 const report={checked:0,added:0,listed:null},updated=new Set(),seen=new Set(Object.values(cache).map(s=>s.seaUpload?.bvid).filter(Boolean));
 let stage,code;
 async function fetchPublic(url){
  stage=url.startsWith('x/space/')?'投稿列表':url.startsWith('pgc/')?'季页':'视频详情';
  code=null;
  const j=await request('https://api.bilibili.com/'+url);
  if(Number.isInteger(j?.code)&&j.code!==0)code=j.code;
  if(code===-101)throw new SourceError('未登录');
  if([-352,-412,-429].includes(j?.code))throw new SourceError('投稿接口暂时受限',{rateLimited:true});
  await pause(1500);
  return j?.code===0?j:null;
 }
 async function verify(bvid,candidate){
  if(!validBV(bvid)||seen.has(bvid))return;
  seen.add(bvid);report.checked++;
  const v=(await fetchPublic('x/web-interface/view?bvid='+bvid))?.data;
  if(!v||v.bvid!==bvid||Number(v.owner?.mid)!==mid)return;
  const epId=Number(v.redirect_url?.match(/^https?:\/\/(?:www\.)?bilibili\.com\/bangumi\/play\/ep(\d+)\/?(?:[?#]|$)/)?.[1]);
  if(!Number.isSafeInteger(epId)||epId<=0)return;
  const upload={mid,epId,bvid,publishedAt:v.pubdate,verifiedAt:day};
  if(candidate){
   if(candidate.id!==epId)return;
   const old=cache[candidate.seasonId];
   cache[candidate.seasonId]={...old,seaUpload:upload};updated.add(candidate.seasonId);
  }else{
   const s=(await fetchPublic('pgc/view/web/season?ep_id='+epId))?.result;
   if(!Number.isSafeInteger(s?.season_id)||s.season_id<=0||![1,4].includes(s.type)||!s.title||!Array.isArray(s.episodes))return;
   const id=s.season_id,old=cache[id],previews=previewAssets(s.section);
   if(updated.has(id)||![...s.episodes,...previews].some(e=>e.id===epId&&e.bvid===bvid)||old?.episodeCount>s.episodes.length)return;
   const first=s.episodes[0];updated.add(id);
   cache[id]={...old,season_id:id,title:s.title,evaluate:s.evaluate,cover:s.cover,type:s.type,publish:s.publish,
    total:s.total,available:true,code:0,checkedAt:day,episodeCount:s.episodes.length,firstEpisode:first?.id||null,
    firstEpisodePublishedAt:first?.pub_time?first.pub_time*1000:null,mainEpisodeIds:episodeIds(s.episodes),previews,
    seaUpload:{...old?.seaUpload,...upload}};
  }
  report.added++;
 }
 try{
  // Independent of listing availability, verify new seasons found by the ordinary public catalog scan.
  const candidates=Object.values(cache).filter(s=>s.season_id>=272000&&s.available!==false&&[1,4].includes(s.type)&&
   !s.seaUpload&&!known.has(s.season_id)&&(s.previews?.some(p=>p.bvid)||s.firstBvid))
   .sort((a,b)=>(a.publisherCheckedAt||'').localeCompare(b.publisherCheckedAt||'')||b.season_id-a.season_id).slice(0,16);
  for(const s of candidates){
   const ep=s.previews?.find(p=>p.bvid)||{id:s.firstEpisode,bvid:s.firstBvid};
   await verify(ep.bvid,{seasonId:s.season_id,id:ep.id});
   cache[s.season_id]={...cache[s.season_id],publisherCheckedAt:day};
  }
  const listing=await fetchPublic('x/space/arc/search?mid='+mid+'&pn=1&ps='+postLimit+'&order=pubdate');
  const rows=listing?.data?.list?.vlist;
  if(!Array.isArray(rows)||!rows.length)throw new SourceError('投稿列表未返回有效记录');
  report.listed=rows.length;
  for(const row of rows.slice(0,postLimit))if(Number(row.mid)===mid)await verify(row.bvid);
 }catch(error){
  if(!(error instanceof SourceError))throw error;
  const status=code?'code '+code:error.message.match(/\bHTTP \d{3}\b/)?.[0];
  report.warning=stage+(error.rateLimited?'受限':code===-101?'提示未登录':'检查未完成')+(status?'（'+status+'）':'');
 }
 return report;
}

// A publisher PV can precede the international listing, which sometimes adds a subtitle.
export function publisherPreviewMatches(official,candidate,release){
 const upload=candidate.seaUpload,evidence=official.episodeEvidence;
 if(upload?.mid!==mid||!validBV(upload.bvid)||!Number.isSafeInteger(upload.epId)||upload.epId<=0||candidate.available===false||official.available===false||
    !evidence?.available||!Number.isInteger(evidence.mainCount)||evidence.mainCount!==candidate.episodeCount||
    ![1,4].includes(candidate.type)||Number(official.type)!==candidate.type||!matchesReleaseDate(candidate,release))return false;
 const poster=coverAsset(official.cover),description=synopsisKey(official.description);
 if(!poster||poster!==coverAsset(candidate.cover)||description.length<25||description!==synopsisKey(candidate.evaluate))return false;
 const label=candidate.seasons?.find(s=>s.id===candidate.season_id)?.title||'';
 const [a,b]=[official.title,candidate.title].map(t=>String(t||'').normalize('NFKC'));
 if(!a||!b||SeaFilters.classify({title:a}).dub!==SeaFilters.classify({title:b+' '+label}).dub)return false;
 const version=editionVersion({title:a}),other=editionVersion({title:b+' '+label});
 if(version?.special!==other?.special||(version?.season||1)!==(other?.season||1)||/drama|真人|电视剧/i.test(label))return false;
 if(nameKey(a)!==nameKey(b)){
  const [short,long]=a.length<b.length?[a,b]:[b,a],colon=long.indexOf(':');
  if(colon<=0||nameKey(short)!==nameKey(long.slice(0,colon))||
     /\b(?:s\d+|season|part|special|sp|ova|movie|dub(?:bed)?|ii+|iv|\d+)\b|第.+[季期]|剧场版|特别篇|配音/i.test(long.slice(colon+1)))return false;
 }
 return candidate.previews?.some(p=>p.id===upload.epId&&p.bvid===upload.bvid&&p.asset&&evidence.previews?.some(q=>q.asset===p.asset))||false;
}

// Rebuild these rows after normal matching so the verified international record takes over automatically.
export function publisherRows(seasons,used,day){
 const rows=[];
 for(const s of seasons){
  const u=s.seaUpload;
  if(u?.mid!==mid||!validBV(u.bvid)||![1,4].includes(s.type)||s.available===false||used.has(s.season_id))continue;
  const date=normalizePremiereDate(s.publish?.pub_time?.slice(0,10)),preview=isPreviewPage(s);
  const release=classifyRelease({date,day,started:!preview&&s.publish?.is_started===1,officialUpcoming:preview});
  rows.push({intlId:null,cnId:s.season_id,publisherOnly:true,firstSeenAt:u.verifiedAt,title:u.title||s.title,seaTitle:s.title,officialTitle:s.title,
   originalName:u.original||null,japaneseTitle:u.original||null,originalNameStatus:u.original?'japanese':'unknown',
   bangumiId:u.subjectId||null,aliases:[],cover:s.cover,contentType:'animation',regions:[],regionSource:'unknown',
   originCategory:u.original?'japan':s.type===4?'china':'other',originCategorySource:u.original?'Bangumi 番组计划':'B站番剧分类',
   classification:SeaFilters.classify({title:s.title},date),release:{...release,date,source:'B站中国版',checkedAt:day},
   mappingEvidence:{publisherId:mid,epId:u.epId,bvid:u.bvid,checkedAt:u.verifiedAt}});
 }
 return rows;
}
