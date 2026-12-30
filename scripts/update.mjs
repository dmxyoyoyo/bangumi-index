import {readJson,writeJson,saveCatalog,getJson,today,SourceError} from './shared.mjs';
import {clearRejectedMappings} from './mapping.mjs';
import {setTimeout as delay} from 'node:timers/promises';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{validate,countries}=require('../dist/catalog.js'),c=await readJson('dist/catalog.json'),day=today();
const excluded=new Set((await readJson('data/excluded-seasons.json',{items:[]})).items.map(x=>x.intlId));c.items=c.items.filter(x=>!excluded.has(x.intlId));
clearRejectedMappings(c.items,await readJson('data/mapping-exclusions.json'));
const byId=new Map(c.items.filter(x=>x.intlId).map(x=>[x.intlId,x])),chineseOnly=c.items.filter(x=>!x.intlId),found=new Map(),pages=[];
const regionHistory=await readJson('data/sea-region-history.json',{});
const linkedIntlIds=new Set((await readJson('data/user-links.json',[])).map(seed=>seed.intlId).filter(id=>Number.isSafeInteger(id)&&id>0&&!excluded.has(id)));
const missingLinked=id=>linkedIntlIds.has(id)&&!byId.has(id);
let metadata=await readJson('data/intl-metadata.json',{}),localized=await readJson('data/localized-metadata.json',{});
const age=value=>value?Math.floor((Date.parse(day)-Date.parse(value))/86400000):Infinity;
async function getInternational(url){
 const j=await getJson(url);
 if([-352,-412,-429].includes(j?.code))throw new SourceError('International source rate-limited (code '+j.code+')',{rateLimited:true});
 return j;
}
const lateIds=new Set();
let sitemapIds,latestSitemap,interrupted=false;
let cursor=0,done=0,failed=0,added=0,zhCount=0,metadataRequests=0;
try{
for(const locale of ['en_US','th_TH','id_ID','vi_VN','ms_MY']){let complete=false;for(let pn=1;pn<=250;pn++){const qs=new URLSearchParams({season_type:'1,4',pn:String(pn),ps:'50',order:'2',s_locale:locale,platform:'web'});const j=await getInternational('https://api.bilibili.tv/intl/gateway/web/v2/ogv/index/items_v2?'+qs);if(j.code!==0||!Array.isArray(j.data?.cards))throw new Error('Official anime index unavailable');for(const card of j.data.cards){const id=Number(card.season_id);if(id>0){const item=found.get(id)||{id,titles:[]};if(card.title&&!item.titles.includes(card.title))item.titles.push(card.title);item.cover=card.cover||item.cover;found.set(id,item);}}if(!j.data.has_next){complete=true;pages.push({locale,pages:pn,complete:true});break;}if(!j.data.cards.length)throw new Error('Incomplete pagination');await delay(1200);}if(!complete)throw new Error('Index pagination bound reached');console.log(JSON.stringify({phase:'index',locale,ids:found.size}));await delay(1200);}
async function readSitemap(){
 let xml;
 try{
  const response=await fetch('https://www.bilibili.tv/sitemap/ogv-media-0.xml',{cache:'no-cache',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new SourceError('Sitemap unavailable: HTTP '+response.status,{rateLimited:[412,429].includes(response.status)});
  xml=await response.text();
 }catch(error){
  if(['TimeoutError','AbortError'].includes(error.name)||error instanceof TypeError&&['fetch failed','terminated'].includes(error.message))throw new SourceError('International sitemap request failed');
  throw error;
 }
 const published=new Set([...xml.matchAll(/\/media\/(\d+)/g)].map(x=>Number(x[1])));
 if(!published.size)throw new SourceError('Sitemap empty');
 return published;
}
sitemapIds=await readSitemap();
const ids=[...new Set([...linkedIntlIds,...found.keys(),...sitemapIds,...byId.keys()])].filter(id=>!excluded.has(id));
const needsClassification=id=>byId.has(id)&&metadata[id]?.available!==false&&!Object.hasOwn(metadata[id]||{},'payPolicy');
const needsDiscovery=id=>!metadata[id]||!byId.has(id)&&metadata[id].available===false&&(found.has(id)||sitemapIds.has(id));
const needsMapping=id=>byId.has(id)&&(!byId.get(id).cnId||byId.get(id).mappingStatus?.preview===true);
ids.sort((a,b)=>Number(missingLinked(b))-Number(missingLinked(a))||Number(needsDiscovery(b))-Number(needsDiscovery(a))||Number(needsMapping(b))-Number(needsMapping(a))||Number(needsClassification(b))-Number(needsClassification(a))||Number(byId.has(b))-Number(byId.has(a))||String(metadata[a]?.checkedAt||'').localeCompare(String(metadata[b]?.checkedAt||'')));
function apply(meta){if(!meta)return;const id=meta.id;if(excluded.has(id)||meta.available===false)return;const anime=[1,4].includes(Number(meta.type));const valid=Array.isArray(meta.regions)&&meta.regions.every(x=>typeof x==='string'),sea=valid&&meta.regions.some(x=>Object.hasOwn(countries,x));let item=byId.get(id);if(!item&&anime&&sea){item={intlId:id,cnId:null,title:meta.title,regions:[],regionSource:'unknown',firstSeenAt:day};byId.set(id,item);added++;}if(item&&anime){item.officialTitle=meta.title;item.aliases=[...new Set([...(item.aliases||[]),...(found.get(id)?.titles||[]),meta.originName].filter(Boolean))];item.cover=found.get(id)?.cover||meta.cover||item.cover||'';item.catalogCheckedAt=meta.checkedAt;if(valid){item.regions=meta.regions;item.regionSource='official';item.regionCheckedAt=meta.regionCheckedAt||meta.checkedAt;}}}
async function worker(){while(cursor<ids.length){const id=ids[cursor++],previous=metadata[id],item=byId.get(id),pending=item&&(!item.cnId||item.release?.status!=='aired');const refresh=lateIds.has(id)||process.argv.includes('--refresh')||missingLinked(id)||needsDiscovery(id)||needsClassification(id)||age(previous?.checkedAt)>=7||pending;
 if(refresh&&metadataRequests<320+lateIds.size){metadataRequests++;const j=await getInternational('https://api.bilibili.tv/intl/gateway/web/v2/ogv/play/season_info?'+new URLSearchParams({season_id:String(id),platform:'web',s_locale:'en_US'})),s=j.data?.season;
 if(j.code===0&&Number(s?.season_id)===id){metadata[id]={id,title:s.title,description:s.description,originName:s.origin_name,cover:s.vertical_cover||s.horizontal_cover||previous?.cover||null,originAreas:s.area_names,styles:s.styles?.map(x=>x.title)||[],payPolicy:s.pay_policy||null,payPolicyEnum:s.pay_policy_enum??null,officialStart:s.player_date,officialEpisodeCount:s.total_episodes_text,contentCheckedAt:day,regions:s.limit_areas,type:s.season_type_enum,firstEpisode:s.first_episode?.episode_id||null,airDate:s.player_date,indexShow:s.index_show,isFinished:s.is_finished,totalEpisodes:s.total_episodes_text,checkedAt:day};}
 else{metadata[id]={...previous,id,available:false,errorCode:j.code,checkedAt:day};failed++;}await delay(1200);}
 apply(metadata[id]);const m=metadata[id];if(m?.available!==false&&[1,4].includes(Number(m?.type))&&byId.has(id)&&(!localized[id]||age(localized[id].checkedAt)>=7||pending||lateIds.has(id))&&zhCount<100+lateIds.size){zhCount++;const j=await getInternational('https://api.bilibili.tv/intl/gateway/web/v2/ogv/play/season_info?'+new URLSearchParams({season_id:String(id),platform:'web',s_locale:'zh_CN'})),s=j.data?.season;if(j.code===0&&Number(s?.season_id)===id)localized[id]={id,title:s.title,originName:s.origin_name,cover:s.vertical_cover||s.horizontal_cover||localized[id]?.cover||null,description:s.description,airDate:s.player_date,indexShow:s.index_show,isFinished:s.is_finished,totalEpisodes:s.total_episodes_text,originAreas:s.area_names,checkedAt:day};else localized[id]={...localized[id],id,available:false,code:j.code,checkedAt:day};await delay(1200);}
 done++;if(done%100===0)console.log(JSON.stringify({phase:'official-metadata',checked:done,total:ids.length,added,failed}));}}
await worker();
// Episodes can be public before their seasons appear in the sitemap.
try{latestSitemap=await readSitemap();}
catch(error){if(error.rateLimited||!(error instanceof SourceError))throw error;console.warn('国际版站点地图的第二次检查未完成，继续使用本轮已取得的目录。 '+error.message);}
if(latestSitemap){
 const alreadyListed=new Set(ids);
 for(const id of [...latestSitemap].filter(id=>!alreadyListed.has(id)&&!excluded.has(id)).slice(0,24))lateIds.add(id);
 if(lateIds.size){
  ids.push(...lateIds);
  await worker();
 }
}
}catch(error){
 if(!process.argv.includes('--allow-partial')||!(error instanceof SourceError)||!c.items.some(x=>x.intlId&&metadata[x.intlId]?.title))throw error;
 interrupted=true;
 console.warn('::warning::国际版请求中断，已保留已核实的条目，本轮停止访问国际版。'+error.message);
}
c.items=[...byId.values(),...chineseOnly];
for(const item of c.items){
 const historicalRegions=regionHistory[item.intlId];
 if(historicalRegions?.length&&!item.regions.some(code=>Object.hasOwn(countries,code)))item.historicalRegions=historicalRegions;
 else delete item.historicalRegions;
}
validate(c.items);c.meta.indexDiscovery={pages,uniqueIds:found.size,sitemapIds:(latestSitemap||sitemapIds)?.size??null,lateIds:lateIds.size,metadataChecked:done,metadataRequests,localizedRequests:zhCount,unavailable:failed,refreshStatus:interrupted?'partial':'updated',lastAttemptAt:day,checkedAt:interrupted?c.meta.indexDiscovery?.checkedAt:day};c.meta.updatedAt=day;c.meta.liveNote='持续检查官方五种语言动画目录与影视站点地图；仅新增官方动画类型且地区字段含东南亚国家的条目。保留历史数据，目录不保证所有地区绝对完整。';await writeJson('data/intl-metadata.json',metadata);await writeJson('data/localized-metadata.json',localized);await saveCatalog(c);console.log(JSON.stringify({phase:'official-update-complete',added,records:c.items.length,failed,localized:zhCount,lateIds:lateIds.size}));
