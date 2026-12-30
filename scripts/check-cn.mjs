import assert from 'node:assert/strict';
import Catalog from '../dist/catalog.js';
import {readFile} from 'node:fs/promises';
import {collectChinese,collectIndexSeeds} from './refresh-cn.mjs';
import {normalizeOfficialDate,normalizePremiereDate,classifyRelease} from './release.mjs';
import {collectEpisodeEvidence} from './episode-evidence.mjs';
import {selectMapping,matchesReleaseDate,candidatesFor,matchesEpisodes,verifiedOriginalMapping,unavailableAssociatedCandidate,isPreviewPage,matchesPreviews} from './mapping.mjs';
const indexItems=[{title:'命运拳台',seaTitle:'Ringing Fate',aliases:[],originCategory:'china'}],indexRequests=[];
const directory=await collectIndexSeeds({items:indexItems,pause:async()=>{},request:async url=>{
 indexRequests.push(url);return new URL(url).searchParams.get('page')==='1'?{code:0,data:{list:[{season_id:39668,title:'命运拳台'}],has_next:1}}:{code:0,data:{list:[{season_id:123,title:'Unrelated anime'}],has_next:0}};
}});
assert.deepEqual(directory,[39668],'Older public directory IDs must be discovered without probing a large numeric range');assert.equal(indexRequests.length,2);
await assert.rejects(collectIndexSeeds({items:indexItems,pause:async()=>{},request:async()=>({code:0,data:{list:[],has_next:1}})}),/incomplete/);
await assert.rejects(collectIndexSeeds({items:indexItems,pause:async()=>{},request:async()=>{throw new Error('Source HTTP 412');}}),/412/);
const day='2026-10-10',seeds=[{id:326551},{id:324859}],original={323926:{season_id:323926,checkedAt:day,richCheckedAt:day}},before=structuredClone(original),seen=[];
const first=await collectChinese({cache:original,discovery:{backfillNext:288511},catalog:{items:[{cnId:323926}]},seeds,day,pause:async()=>{},request:async url=>{
 if(url.includes('/season/index/result'))return {code:0,data:{list:[],has_next:0}};
 const id=Number(new URL(url).searchParams.get('season_id'));seen.push(id);
 return seeds.some(x=>x.id===id)?{code:0,result:{season_id:id,title:'Example '+id,evaluate:'Official complete description for this animation.',episodes:[],seasons:[]}}:{code:-404};
}});
assert.deepEqual(original,before,'A refresh must not mutate the previous cache');
assert(seen.includes(326551)&&seen.includes(324859),'User links beyond the former frontier must be checked');
assert.equal(first.cache[326551].season_id,326551);assert.equal(first.cache[324859].season_id,324859);
assert.equal(first.discovery.range[0],326451);assert.equal(first.discovery.forwardNext,326952);
const second=await collectChinese({cache:first.cache,discovery:first.discovery,catalog:{items:[{cnId:323926}]},seeds,day,pause:async()=>{},request:async url=>url.includes('/season/index/result')?{code:0,data:{list:[],has_next:0}}:{code:-404}});
assert(second.discovery.range[0]>first.discovery.range[1],'The next scan must advance even when no new mapping was made');
const pairedId=326551,latePreviewId=326580;
const latePreview=await collectChinese({
 cache:{[pairedId]:{season_id:pairedId,title:'Recent Thai Dub',checkedAt:day,richCheckedAt:day,publish:{pub_time:day+' 21:00:00'}}},
 discovery:{forwardNext:374565,backfillNext:374064},catalog:{items:[]},seeds:[{id:pairedId,intlId:2453746}],day,pause:async()=>{},
 request:async url=>Number(new URL(url).searchParams.get('season_id'))===latePreviewId?{code:0,result:{season_id:latePreviewId,title:'Upcoming Thai Dub',type:1,episodes:[],publish:{is_started:0,pub_time:'2026-10-11 21:00:00'}}}:{code:-404},
});
assert.equal(latePreview.cache[latePreviewId]?.episodeCount,0,'Late previews near recent paired titles must be found behind both numeric cursors');
assert.equal(latePreview.cache[latePreviewId].publish.is_started,0);
assert.equal(latePreview.discovery.range[0],374565);
const newDub={intlId:2453958,title:'New Anime (Thai Dub)',release:{status:'aired',date:'2026-11-25'}},dubRequests=[];
const dubDiscovery=await collectChinese({
 cache:{
  368550:{season_id:368550,type:1,title:'Recent Anime (Thai Dub)',publish:{pub_time:'2026-11-18 21:00:00'},checkedAt:'2026-11-26',richCheckedAt:'2026-11-26'},
  370626:{season_id:370626,type:4,title:'Latest Anime',publish:{pub_time:'2026-11-23 10:00:00'},checkedAt:'2026-11-26',richCheckedAt:'2026-11-26'}
 },
 discovery:{forwardNext:379074,backfillNext:378573},catalog:{items:[newDub]},metadata:{2453958:{title:newDub.title,type:1,airDate:'Nov 25, 2026'}},
 day:'2026-11-26',pause:async()=>{},request:async value=>{
  const url=new URL(value);
  if(url.pathname.endsWith('/index/result'))return {code:0,data:{list:[],has_next:0}};
  const id=Number(url.searchParams.get('season_id'));dubRequests.push(id);
  return id===368111?{code:0,result:{season_id:id,title:newDub.title,type:1,publish:{is_started:1,pub_time:'2026-11-25 21:00:00'},episodes:[{id:7972032}]}}:{code:-404};
 }
});
assert.equal(dubDiscovery.cache[368111]?.firstEpisode,7972032,'A recently premiered dub must be found behind both numeric cursors without a user link');
assert.equal(dubDiscovery.discovery.publicationRange,null,'The dub must be discoverable after it has already aired');
assert(dubRequests.length<=4000,'The dub recheck stays within the normal candidate budget');
const delayedSeasonId=381208,historicalSeasonId=272000,retryRequests=[];
const newlyListed={intlId:2471756,title:'Newly listed anime',firstSeenAt:'2026-11-26'};
const delayedScan={
 catalog:{items:[newlyListed]},
 day:'2026-11-26',pause:async()=>{},request:async value=>{
  const url=new URL(value);
  if(url.pathname.endsWith('/index/result'))return {code:0,data:{list:[],has_next:0}};
  const id=Number(url.searchParams.get('season_id'));retryRequests.push(id);
  if(id===historicalSeasonId)return {code:0,result:{season_id:id,title:'Older newly visible season',type:1,episodes:[]}};
  return id===delayedSeasonId?{code:0,result:{season_id:id,title:newlyListed.title,type:1,publish:{is_started:1,pub_time:'2026-11-25 21:00:00'},episodes:[{id:8390563}]}}:{code:-404};
 }
};
const beforeDelayed=await collectChinese({...delayedScan,cache:{},discovery:{forwardNext:388092,backfillNext:388090}});
assert(!retryRequests.includes(delayedSeasonId)&&!retryRequests.includes(historicalSeasonId));
assert.equal(beforeDelayed.discovery.recentRecheck.offset,1200,'New titles without a release date or dub tag must start a retry sweep');
assert.equal(beforeDelayed.discovery.backfillNext,beforeDelayed.discovery.backfillThrough+1);
retryRequests.length=0;
const afterDelayed=await collectChinese({...delayedScan,cache:beforeDelayed.cache,discovery:beforeDelayed.discovery});
assert.equal(afterDelayed.cache[delayedSeasonId]?.firstEpisode,8390563,'Resume the retry sweep and find a season without a manual ID');
assert.equal(afterDelayed.cache[historicalSeasonId]?.season_id,historicalSeasonId,'A historical pass must wrap to older IDs even as the forward scan advances');
assert(retryRequests.length<=4000&&retryRequests.length===new Set(retryRequests).size);
// Newly listed seasons can have an old SS ID, or a PV beyond the next regular batch.
const gapRequests=[],gapScan=await collectChinese({
 cache:{396371:{season_id:396371,type:4,title:'Older animation'}},
 discovery:{forwardNext:400617,backfillNext:307802},day,pause:async()=>{},
 catalog:{items:[
  {intlId:1006910,cnId:277046},{intlId:1006662,title:'Rakshasa Street',firstSeenAt:day},
  {intlId:1006548,cnId:277040},{intlId:2477844,title:'The Artificer',firstSeenAt:day}
 ]},metadata:{2477844:{type:4,indexShow:'Coming Soon'}},
 request:async value=>{
  const url=new URL(value);
  if(url.pathname.endsWith('/index/result'))return {code:0,data:{list:[],has_next:0}};
  const id=Number(url.searchParams.get('season_id'));gapRequests.push(id);
  if(id===277044)return {code:0,result:{season_id:id,title:'Rakshasa Street',type:4,episodes:[{id:8473516}]}};
  if(id===401185)return {code:0,result:{season_id:id,title:'The Artificer',type:4,episodes:[],section:[{title:'PV',episodes:[{id:8949596}]}]}};
  return {code:-404};
 }
});
assert.equal(gapScan.cache[277044]?.firstEpisode,8473516,'Check missing IDs between nearby international mappings below the history scan floor');
assert.equal(gapScan.cache[401185]?.previews?.[0]?.id,8949596,'Look further ahead for new previews when the old preview window is behind the cursor');
assert.equal(gapScan.discovery.recentRecheckChecked,1200);
assert.equal(gapScan.discovery.forwardNext,gapScan.discovery.range[1]+1);
assert(gapRequests.length<=4000&&new Set(gapRequests).size===gapRequests.length);
// A batch of trailers can appear thousands of IDs beyond the ongoing scan.
const futureRequests=[],firstFuture=389120,secondFuture=389201;
const farBatch={cache:{370000:{season_id:370000,title:'Older anime',type:1}},day,pause:async()=>{},
 catalog:{items:[{intlId:73,firstSeenAt:day,title:'New anime',release:{status:'upcoming'}}]},metadata:{73:{title:'New anime'}},
 request:async value=>{
  if(value.includes('/index/result'))return {code:0,data:{list:[],has_next:0}};
  const id=Number(new URL(value).searchParams.get('season_id'));futureRequests.push(id);
  return [firstFuture,secondFuture].includes(id)?{code:0,result:{season_id:id,type:1,title:'New anime',episodes:[],section:[{title:'PV',episodes:[{id:56789}]}]}}:{code:-404};
 }};
const far=await collectChinese({...farBatch,discovery:{forwardNext:380000}});
assert(far.cache[firstFuture]&&far.cache[secondFuture],'A distant public preview leads to nearby releases without a manual entry');
assert(far.discovery.lookaheadChecked>0&&far.discovery.neighboursChecked>0);
assert(futureRequests.length===far.discovery.requested&&futureRequests.length<=4000&&new Set(futureRequests).size===futureRequests.length);
const nextFar=await collectChinese({...farBatch,cache:far.cache,discovery:far.discovery});
assert.equal(nextFar.discovery.range[0],far.discovery.range[1]+1,'A distant preview must not skip the intervening seasons');
assert.notEqual(nextFar.discovery.lookaheadOffset,far.discovery.lookaheadOffset);
const airedFar=await collectChinese({...farBatch,discovery:{forwardNext:380000},
 catalog:{items:[{intlId:73,firstSeenAt:day,title:'New anime',release:{status:'aired'}}]},
 request:async value=>{
  const result=await farBatch.request(value);
  if(result.result){delete result.result.section;result.result.episodes=[{id:56790}];}
  return result;
 }});
assert(!!airedFar.cache[firstFuture]&&!!airedFar.cache[secondFuture]&&airedFar.discovery.requested<=4000,'A newly listed complete season must trigger bounded neighbouring checks without a PV');
const existingSeason={title:'Existing',cnId:22,mappingStatus:{episodeIds:[5011,5012],previewEpisodes:[{id:3001},{id:3000,bvid:'BV1AbCdEfGhJ'}]}};
for(const q of ['ep3000','https://www.bilibili.com/bangumi/play/ep3000?from=x','BV1AbCdEfGhJ','https://www.bilibili.com/video/BV1AbCdEfGhJ/?from=x']){
 assert.deepEqual(Catalog.filter([existingSeason],{query:q}),[existingSeason]);
 assert.equal(Catalog.previewFor(existingSeason,q).id,3000,'The exact requested PV wins over a newer trailer on the same page');
}
assert.equal(Catalog.previewFor(existingSeason,'ss22').id,3001);
assert.equal(Catalog.filter([existingSeason],{query:'ep300'}).length,0);
for(const query of ['ep5011','https://www.bilibili.com/bangumi/play/ep5012?from=x']){
 assert.deepEqual(Catalog.filter([existingSeason],{query}),[existingSeason]);
 assert.equal(Catalog.previewFor(existingSeason,query),undefined);
}
const previewTime=Date.parse('2026-10-10T10:00:00+08:00'),asset='0123456789abcdef0123456789abcdef';
const intlPreview={intlId:90,title:'New Original Anime',release:{status:'upcoming'}},previewId=370626;
const previewScan=await collectChinese({
 cache:{369663:{season_id:369663,title:'Most recently allocated anime',type:1,checkedAt:day,richCheckedAt:day}},
 discovery:{forwardNext:375567,backfillNext:375066},catalog:{items:[intlPreview]},
 metadata:{90:{type:4}},day,pause:async()=>{},
 request:async url=>{
  const endpoint=new URL(url);
  if(endpoint.pathname.endsWith('/index/result')){
   assert.equal(endpoint.searchParams.get('season_type'),'4','A newly discovered original Chinese anime must use the corresponding public index');
   return {code:0,data:{list:[],has_next:0}};
  }
  return Number(endpoint.searchParams.get('season_id'))===previewId?{code:0,result:{season_id:previewId,title:intlPreview.title,type:4,
   episodes:[],publish:{is_started:1,pub_time:day+' 10:00:00'},
   section:[{title:'预告片',episodes:[{title:'PV',cover:'https://i0.hdslb.com/bfs/bangumi/'+asset+'.png',pub_time:previewTime/1000}]}]
  }}:{code:-404};
 },
});
assert(isPreviewPage(previewScan.cache[previewId]),'The collector must find a PV-only page behind both cursors without a manual seed');
assert.equal(previewScan.cache[previewId].publish.is_started,1,'Publishing a trailer can set the official started flag');
assert.deepEqual(previewScan.cache[previewId].previews,[{asset,publishedAt:previewTime}]);
const sourcePreviews=await collectEpisodeEvidence({
 catalog:{items:[intlPreview]},chinese:previewScan.cache,day,pause:async()=>{},
 request:async url=>url.includes('api.bilibili.tv')?
  {code:0,data:{sections:[{ep_list_title:'PV&More',episodes:[{title_display:'PV',cover:'https://pic.bstarstatic.com/ogv/'+asset+'.png',publish_time:'2026-10-10T10:00:00+08:00'}]}]}}:
  {code:0,result:{section:[{title:'预告片',episodes:[{}]}]}},
});
assert(matchesPreviews(previewScan.cache[previewId].previews,sourcePreviews.intl[90].previews));
assert.equal(sourcePreviews.cn[previewId].mainCount,0);
assert.equal(sourcePreviews.intl[90].mainCount,0);
for(const placeholder of ['Jan 1, 2099','Dec 31, 2098','2099/01/01']){
 assert.equal(normalizePremiereDate(placeholder),'');
 assert.deepEqual(classifyRelease({date:placeholder,day,officialUpcoming:true}),{status:'upcoming',confirmed:true});
}
const premiereDay='2026-10-11';
const premiered=await collectChinese({
 cache:{[latePreviewId]:{...latePreview.cache[latePreviewId],checkedAt:premiereDay,richCheckedAt:premiereDay}},
 discovery:latePreview.discovery,catalog:{items:[{cnId:latePreviewId,mappingStatus:{preview:true}}]},day:premiereDay,pause:async()=>{},
 request:async url=>Number(new URL(url).searchParams.get('season_id'))===latePreviewId?{code:0,result:{season_id:latePreviewId,title:'Upcoming Thai Dub',type:1,episodes:[{id:10}],publish:{is_started:1,pub_time:premiereDay+' 21:00:00'}}}:{code:-404},
});
assert.equal(premiered.cache[latePreviewId].episodeCount,1,'A mapped preview must be checked again on its premiere day even after a morning refresh');
const discovered=await collectChinese({cache:{323926:{season_id:323926,checkedAt:day,richCheckedAt:day}},discovery:{backfillNext:288511},catalog:{items:indexItems},day,pause:async()=>{},request:async url=>{
 if(url.includes('/season/index/result'))return {code:0,data:{list:[{season_id:39668,title:'命运拳台'}],has_next:0}};
 const id=Number(new URL(url).searchParams.get('season_id'));return id===39668?{code:0,result:{season_id:id,title:'命运拳台',episodes:[],seasons:[{season_id:39669,season_title:'S2'}]}}:id===39669?{code:0,result:{season_id:id,title:'Example sequel',episodes:[],seasons:[]}}:{code:-404};
}});
assert.equal(discovered.cache[39668].title,'命运拳台','Public-directory IDs must feed the actual metadata collector');
assert.equal(discovered.cache[39669].title,'Example sequel','Official related-season IDs must be followed outside the numeric window');
const secondBefore=structuredClone(second);
const stopped=await collectChinese({cache:second.cache,discovery:second.discovery,catalog:{items:[]},seeds,day,pause:async()=>{},request:async url=>url.includes('/season/index/result')?{code:0,data:{list:[],has_next:0}}:({code:-412})});
assert.deepEqual(stopped.cache,second.cache);assert.equal(stopped.discovery.refreshStatus,'cached');assert.equal(stopped.discovery.forwardNext,second.discovery.forwardNext);assert.equal(stopped.discovery.backfillNext,second.discovery.backfillNext);assert.equal(stopped.discovery.checkedAt,second.discovery.checkedAt);
await assert.rejects(collectChinese({cache:second.cache,discovery:second.discovery,catalog:{items:[]},seeds,day,pause:async()=>{},request:async()=>{throw new Error('Source HTTP 429');}}),/429/);
const invalidSeason=await collectChinese({cache:second.cache,discovery:second.discovery,catalog:{items:[]},seeds,day,pause:async()=>{},request:async url=>url.includes('/season/index/result')?{code:0,data:{list:[],has_next:0}}:({code:0,result:{season_id:1}})});
assert.deepEqual(invalidSeason.cache,second.cache);assert.equal(invalidSeason.discovery.refreshStatus,'cached');assert.match(invalidSeason.discovery.refreshWarning,/invalid season/);
await assert.rejects(collectChinese({cache:{},discovery:{},catalog:{items:[]},day,pause:async()=>{},request:async()=>({code:-412})}),/rate-limited/,'Without a usable cache a source failure must still fail');
assert.deepEqual(second,secondBefore,'Source failures must leave the previous cache and scan progress unchanged');
assert.equal(normalizeOfficialDate('May 22, 2026'),'2026-05-22');assert.equal(normalizeOfficialDate('Apr 7, 2023'),'2023-04-07');
assert.equal(normalizeOfficialDate('2026/10/05'),'2026-10-05');assert.equal(normalizeOfficialDate('2026-10'),'2026-10');
assert.equal(normalizeOfficialDate('Feb 30, 2026'),'Feb 30, 2026');
const editions=[{season_id:278104,publish:{pub_time:'2023-04-07 01:00:00'}},{season_id:278126,publish:{pub_time:'2023-04-21 01:00:00'}}];
assert.equal(selectMapping(editions,{source:'B站国际版',date:'Apr 6, 2023'}).season_id,278104);
assert.equal(selectMapping(editions,{source:'B站国际版',date:'Apr 7, 2023'}).season_id,278104);
assert.equal(selectMapping(editions,{source:'B站国际版',date:'Apr 20, 2023'}).season_id,278126);
assert.equal(selectMapping(editions,{source:'Bangumi',date:'Apr 6, 2023'}),null);
assert.equal(selectMapping([{publish:{pub_time:'2026-05-22'}},{publish:{pub_time:'2026-05-23'}}],{source:'B站国际版',date:'May 22, 2026'}),null,'Nearby editions must remain ambiguous');
assert.equal(matchesReleaseDate(editions[0],{source:'B站国际版',date:'2023-02-30'}),false);
const longSynopsis='阿明是山海城图书馆的学徒，他每天整理旧地图，却发现城市的道路总在夜里改变。为了寻找失踪的老师，他和修补机械的小林、熟悉星象的小夏组成调查小队。他们沿着地图留下的标记走遍不同街区，帮助居民找回遗失的物品，也逐渐发现古老钟楼与城市变化之间的联系。旅途让三人学会合作，最终决定一起保护这座城市的秘密。';
const intro='故事发生在一座漂浮于云海之上的城市。这里的居民通过旧地图寻找回家的道路，而那些地图有时会隐藏重要线索。';
assert.equal(candidatesFor({seaTitle:'Example',title:'示例动画'},null,{title:'示例动画',description:intro+longSynopsis},[{season_id:43370,title:'示例动画',evaluate:longSynopsis}]).length,1);
assert.equal(candidatesFor({seaTitle:'Different title',title:'其他',aliases:['示例动画']},null,{title:'Different title',description:intro+longSynopsis},[{season_id:43370,title:'示例动画',evaluate:longSynopsis}]).length,0,'Shared synopsis alone must not match an alias from a different official title');
assert.equal(candidatesFor({seaTitle:'Example',title:'例子'},null,{title:'例子',description:'少年展开冒险之旅，这是一个关于梦想与成长的故事。'},[{season_id:1,title:'例子',evaluate:'少年展开冒险之旅'}]).length,0,'Short generic synopsis fragments must not produce a mapping');
const storedRelated=await collectChinese({cache:{323926:{season_id:323926,checkedAt:day,richCheckedAt:day,seasons:[{id:39669,title:'S2'}]}},discovery:{backfillNext:288511},catalog:{items:[]},day,pause:async()=>{},request:async url=>url.includes('/season/index/result')?{code:0,data:{list:[],has_next:0}}:Number(new URL(url).searchParams.get('season_id'))===39669?{code:0,result:{season_id:39669,title:'Related missing season',episodes:[],seasons:[]}}:{code:-404}});
assert.equal(storedRelated.cache[39669].title,'Related missing season','Cached official relations must be inspected even when their parent is already fresh');
const pendingFresh=await collectChinese({cache:{39668:{season_id:39668,title:'命运拳台',checkedAt:day,richCheckedAt:day,firstEpisodePublishedAt:null}},discovery:{backfillNext:288511},catalog:{items:indexItems},day,pause:async()=>{},request:async url=>url.includes('/season/index/result')?{code:0,data:{list:[],has_next:0}}:Number(new URL(url).searchParams.get('season_id'))===39668?{code:0,result:{season_id:39668,title:'命运拳台',type:4,episodes:[{id:10,pub_time:1697504400}],seasons:[]}}:{code:-404}});
assert.equal(pendingFresh.cache[39668].firstEpisodePublishedAt,1697504400000,'Pending entries need the exact official episode time even when the prior metadata is fresh');assert.equal(pendingFresh.cache[39668].type,4);
const unavailable=await collectChinese({cache:{39668:{season_id:39668,title:'命运拳台',checkedAt:day,richCheckedAt:day}},discovery:{backfillNext:288511},catalog:{items:indexItems},day,pause:async()=>{},request:async url=>url.includes('/season/index/result')?{code:0,data:{list:[],has_next:0}}:{code:-404}});
assert.equal(unavailable.cache[39668].available,false,'A missing source response must not leave an old candidate available for a new mapping');
const episodeTitle='Example Animation: A Separate Official Special',published=Date.parse('2026-09-15T23:00:00+08:00');
const episodeCatalog={items:[{intlId:1,cnId:null,title:episodeTitle,seaTitle:episodeTitle}]},episodeChinese={2:{season_id:2,title:episodeTitle,firstEpisodePublishedAt:published,publish:{is_started:1},episodeCount:2}},episodeCache={intl:{},cn:{}},episodeCacheBefore=structuredClone(episodeCache);
const episodeResult=await collectEpisodeEvidence({catalog:episodeCatalog,chinese:episodeChinese,cache:episodeCache,day,pause:async()=>{},request:async url=>url.includes('api.bilibili.tv')?{code:0,data:{sections:[{ep_list_title:'1-2',episodes:[{episode_id:'10',publish_time:'2026-09-15T23:00:00+08:00'},{episode_id:'11',publish_time:'2026-09-22T23:00:00+08:00'}]},{ep_list_title:'PV&More',episodes:[{episode_id:'12',publish_time:'2026-09-01T00:00:00+08:00'}]}]}}:{code:0,result:{main_section:{episodes:[{},{}]},section:[{episodes:[{}]}]}}});
assert.deepEqual(episodeCache,episodeCacheBefore,'Optional evidence collection must not mutate the stored snapshot');
assert.deepEqual(episodeResult.intl[1],{available:true,mainCount:2,extraCount:1,firstPublishedAt:published,mainEpisodeIds:[10,11],checkedAt:day,contentAttemptAt:day,contentCheckedAt:day});assert(matchesEpisodes(episodeResult.cn[2],episodeResult.intl[1]));
assert.equal(matchesEpisodes({...episodeResult.cn[2],extraCount:0},episodeResult.intl[1]),false);assert.equal(matchesEpisodes({...episodeResult.cn[2],firstPublishedAt:published+1000},episodeResult.intl[1]),false);
const eveningEpisodes=await collectEpisodeEvidence({catalog:episodeCatalog,chinese:episodeChinese,cache:episodeResult,day,pause:async()=>{},request:async url=>url.includes('api.bilibili.tv')?{code:0,data:{sections:[{episodes:[{publish_time:'2026-09-15T23:00:00+08:00'},{},{}]}]}}:{code:0,result:{main_section:{episodes:[{},{},{}]},section:[]}}});
assert.equal(eveningEpisodes.intl[1].mainCount,3);assert.equal(eveningEpisodes.cn[2].mainCount,3,'The evening run must refresh pending episode data even after a morning check');assert.equal(episodeResult.intl[1].mainCount,2,'A repeated refresh preserves its input cache');
assert.deepEqual(eveningEpisodes.intlContentReview.changes,[{id:1,episodes:1,previews:0}],'International additions are reported even while the Chinese ID is still unknown');
const infoCandidate={season_id:2,title:episodeTitle,evaluate:'No info available',episodeEvidence:episodeResult.cn[2]},infoMetadata={title:episodeTitle,description:'No info available',episodeEvidence:episodeResult.intl[1]};
assert.deepEqual(candidatesFor({seaTitle:episodeTitle},infoMetadata,null,[infoCandidate]).map(x=>x.season_id),[2],'A long exact official title and matching episode structure/publication time can identify missing-synopsis entries');
assert.equal(candidatesFor({seaTitle:episodeTitle},{...infoMetadata,episodeEvidence:{...infoMetadata.episodeEvidence,firstPublishedAt:published+1000}},null,[infoCandidate]).length,0);
assert.equal(candidatesFor({seaTitle:episodeTitle},{...infoMetadata,available:false},null,[infoCandidate]).length,0,'Unavailable international metadata must not create a new mapping');
assert.equal(candidatesFor({seaTitle:'OVA'},{...infoMetadata,title:'OVA'},null,[{...infoCandidate,title:'OVA'}]).length,0,'Generic labels must not identify an episode version');
const episodeEditions=[{season_id:1,episodeEvidence:{...episodeResult.cn[2],extraCount:1}},{season_id:2,episodeEvidence:{...episodeResult.cn[2],extraCount:0}}];
assert.equal(selectMapping(episodeEditions,null,null,episodeResult.intl[1]).season_id,1);assert.equal(selectMapping(episodeEditions,null,null,{...episodeResult.intl[1],extraCount:0}).season_id,2);assert.equal(selectMapping([episodeEditions[0],{...episodeEditions[0],season_id:3}],null,null,episodeResult.intl[1]),null);
const previewResult=await collectEpisodeEvidence({catalog:episodeCatalog,chinese:{2:{...episodeChinese[2],publish:{is_started:0},episodeCount:0,firstEpisodePublishedAt:null}},day,pause:async()=>{},request:async url=>url.includes('api.bilibili.tv')?{code:0,data:{sections:[{ep_list_title:'PV&More',episodes:[{publish_time:'2026-09-15T23:00:00+08:00'}]}]}}:{code:0,result:{section:[{episodes:[{},{}]}]}}});
assert.equal(previewResult.intl[1].mainCount,0);assert.equal(previewResult.cn[2].mainCount,0);assert.equal(previewResult.cn[2].extraCount,2);assert.equal(matchesEpisodes(previewResult.cn[2],previewResult.intl[1]),false,'Previews must not confirm an aired episode');
await assert.rejects(collectEpisodeEvidence({catalog:episodeCatalog,chinese:episodeChinese,cache:episodeCache,day,pause:async()=>{},request:async()=>{throw new Error('Source HTTP 412');}}),/412/);
await assert.rejects(collectEpisodeEvidence({catalog:episodeCatalog,chinese:episodeChinese,day,pause:async()=>{},request:async()=>({code:0,data:{sections:[{episodes:null}]}})}),/invalid data/);
await assert.rejects(collectEpisodeEvidence({catalog:episodeCatalog,chinese:episodeChinese,day,pause:async()=>{},request:async url=>url.includes('api.bilibili.tv')?{code:0,data:{sections:[]}}:{code:0,result:{section:[]}}}),/invalid data/);
assert.deepEqual(episodeCache,episodeCacheBefore);
const trackedItems=Array.from({length:6},(_,i)=>({
 intlId:i+1,cnId:1001+i,title:'Tracked season '+(i+1),
 release:{status:i===5?'upcoming':'aired'},mappingStatus:i===5?{preview:true}:{code:'confirmed'}
}));
const trackedCatalog={items:trackedItems},yesterday='2026-10-09';
const knownContent={
 available:true,mainEpisodeIds:[10],contentAttemptAt:yesterday,contentCheckedAt:yesterday,
 previews:[{id:90}],episodeCount:1,mainCount:1
};
const oldChinese=Object.fromEntries(trackedItems.map(({cnId,title})=>[cnId,{
 ...knownContent,season_id:cnId,title,type:1,publish:{is_started:1,is_finish:1},checkedAt:yesterday
}]));
oldChinese[1006]={...oldChinese[1006],episodeCount:0,mainEpisodeIds:[]};
const oldInternational=Object.fromEntries(trackedItems.map(({intlId})=>[intlId,knownContent]));
oldInternational[6]={...oldInternational[6],mainCount:0,mainEpisodeIds:[]};
const noPause=async()=>{};
function dailySource(evening,requests){
 return async value=>{
  const url=new URL(value),intl=url.hostname==='api.bilibili.tv';
  const rawId=Number(url.searchParams.get('season_id')),id=intl?rawId:rawId-1000;
  if(id<1||id>6)return {code:-404};
  requests.push(id);
  if(id===2&&!evening)return {code:-404};
  if(id===4)return intl?{code:0,data:{sections:[]}}:{code:0,result:{season_id:rawId,episodes:[]}};
  const firstEpisode=id===6&&!evening?[]:[10];
  const main=id===1?[10,11]:firstEpisode,trailers=id===1?[90,91]:[90];
  if(intl)return {code:0,data:{sections:[
   {title:'正片',episodes:main.map(n=>({episode_id:String(n),publish_time:'2026-10-10T10:00:00+08:00'}))},
   {ep_list_title:'PV&More',episodes:trailers.map(n=>({episode_id:String(n),title_display:'PV'}))}
  ]}};
  return {code:0,result:{season_id:rawId,title:'Tracked season '+id,type:1,publish:{is_started:1,is_finish:id===6?0:1},
   episodes:main.map(n=>({id:n,pub_time:previewTime/1000})),
   section:[{title:'预告片',episodes:trailers.map(n=>({id:n,title:'PV'}))}]
  }};
 };
}
const cnMorning=[],cnEvening=[],intlMorning=[],intlEvening=[];
const morningCn=await collectChinese({cache:oldChinese,discovery:{},catalog:trackedCatalog,day,pause:noPause,request:dailySource(false,cnMorning)});
const eveningCn=await collectChinese({cache:morningCn.cache,discovery:morningCn.discovery,catalog:trackedCatalog,day,pause:noPause,request:dailySource(true,cnEvening)});
const morningIntl=await collectEpisodeEvidence({catalog:trackedCatalog,chinese:{},cache:{intl:oldInternational,cn:{}},day,pause:noPause,request:dailySource(false,intlMorning)});
const eveningIntl=await collectEpisodeEvidence({catalog:trackedCatalog,chinese:{},cache:morningIntl,day,pause:noPause,request:dailySource(true,intlEvening)});
for(const ids of [cnMorning,intlMorning])assert.deepEqual(ids,[6,1,2,3],'Active shows are checked first, followed by half of the stable catalogue');
for(const ids of [cnEvening,intlEvening])assert.deepEqual(ids,[6,4,5,2],'New coverage takes priority over the same-day retry');
for(const report of [morningCn.discovery.contentReview,morningIntl.intlContentReview]){
 assert.equal(report.attempted,4);assert.equal(report.verified,3);assert.equal(report.changes.length,1);
 assert.deepEqual({episodes:report.changes[0].episodes,previews:report.changes[0].previews},{episodes:1,previews:1});
}
for(const report of [eveningCn.discovery.contentReview,eveningIntl.intlContentReview]){
 assert.equal(report.attempted,6);assert.equal(report.verified,5);assert.equal(report.changes.length,1);
 assert.deepEqual({episodes:report.changes[0].episodes,previews:report.changes[0].previews},{episodes:1,previews:0});
}
assert.equal(isPreviewPage(morningCn.cache[1006]),true);assert.equal(isPreviewPage(eveningCn.cache[1006]),false);
assert.equal(classifyRelease({day,officialUpcoming:true,episodeEvidence:morningIntl.intl[6],now:previewTime+1000}).status,'upcoming');
assert.equal(classifyRelease({day,officialUpcoming:true,episodeEvidence:eveningIntl.intl[6],now:previewTime+1000}).status,'aired');
assert.deepEqual(morningCn.cache[1002].mainEpisodeIds,[10]);assert.deepEqual(eveningCn.cache[1004].mainEpisodeIds,[10]);
assert.deepEqual(morningIntl.intl[2].mainEpisodeIds,[10]);assert.deepEqual(eveningIntl.intl[4].mainEpisodeIds,[10]);
let blockedRequests=0;
const blockedIntl=await collectEpisodeEvidence({catalog:trackedCatalog,chinese:{},cache:morningIntl,day,pause:noPause,
 request:async()=>{blockedRequests++;return {code:-412};}});
assert(blockedRequests<=2,'A source limit stops further requests');
assert.deepEqual(blockedIntl.intl,morningIntl.intl);assert.match(blockedIntl.intlContentReview.warning,/rate-limited/);
const originalVerification={cnId:2,cnTitle:'示例动画 第二季',originalName:'示例动画 第二季',edition:'international'},originalMeta={type:4,originName:originalVerification.originalName},originalChinese={type:4,season_id:2,title:originalVerification.cnTitle,available:true};
assert(verifiedOriginalMapping({originCategory:'china'},originalMeta,originalChinese,originalVerification));
assert.equal(verifiedOriginalMapping({originCategory:'china'},{...originalMeta,available:false},originalChinese,originalVerification),false);assert.equal(verifiedOriginalMapping({originCategory:'china'},originalMeta,originalChinese,{...originalVerification,originalName:''}),false);
assert.equal(verifiedOriginalMapping({originCategory:'china'},originalMeta,{...originalChinese,type:2},originalVerification),false);assert.equal(verifiedOriginalMapping({originCategory:'china'},{...originalMeta,originName:'示例动画 第一季'},originalChinese,originalVerification),false);assert.equal(verifiedOriginalMapping({originCategory:'china'},originalMeta,{...originalChinese,available:false},originalVerification),false);
assert.equal(classifyRelease({day:'2026-10-11',date:'2026-12-17',started:false,officialUpcoming:true}).status,'upcoming','An allocated ID or preview must not imply the season has aired');
const releaseEvidence={available:true,mainCount:1,extraCount:1,firstPublishedAt:published},releaseNow=published+1000;
assert.deepEqual(classifyRelease({day,date:'2026-12-17',episodeEvidence:releaseEvidence,now:releaseNow}),{status:'aired',confirmed:true},'A published official main episode confirms airing even without a Chinese mapping');
for(const evidence of [{...releaseEvidence,mainCount:0},{...releaseEvidence,available:false},{...releaseEvidence,firstPublishedAt:null},{...releaseEvidence,firstPublishedAt:releaseNow+1000}]){assert.equal(classifyRelease({day,date:'2026-12-17',episodeEvidence:evidence,now:releaseNow}).status,'upcoming','Previews, unavailable evidence and future publication times must not confirm airing');}
assert.equal(first.discovery.backfillRange[1]-first.discovery.backfillRange[0]+1,2000,'A normal refresh must expand the historical range to 2000 IDs');assert(second.discovery.backfillNext>first.discovery.backfillNext,'Historical scanning must resume after the previous completed range');
const linked={cnId:274247,sourceCnId:274249,seasonLabel:'S1'},linkedParent={season_id:274249,available:true,seasons:[{id:274247,title:'S1'}]},linkedMissing={season_id:274247,available:false,code:-404,checkedAt:day};
assert.equal(unavailableAssociatedCandidate(linked,[linkedParent,linkedMissing]).season_id,274247);
assert.equal(unavailableAssociatedCandidate({...linked,seasonLabel:'S3'},[linkedParent,linkedMissing]),null);assert.equal(unavailableAssociatedCandidate(linked,[{...linkedParent,available:false},linkedMissing]),null);assert.equal(unavailableAssociatedCandidate(linked,[linkedParent,{...linkedMissing,available:true}]),null);
const recovered=await collectChinese({cache:{274247:{...linkedMissing,richCheckedAt:day,firstEpisodePublishedAt:123},274249:{...linkedParent,checkedAt:day,richCheckedAt:day}},discovery:{backfillNext:288511},catalog:{items:[{intlId:36184,cnId:null,title:'Nyaruko'}]},links:{36184:linked},day,pause:async()=>{},request:async url=>url.includes('/season/index/result')?{code:0,data:{list:[],has_next:0}}:Number(new URL(url).searchParams.get('season_id'))===274247?{code:0,result:{season_id:274247,title:'Nyaruko',episodes:[],seasons:[]}}:{code:-404}});
assert.equal(recovered.cache[274247].available,true,'A failed associated candidate must be checked again even on the same day');assert.equal(recovered.cache[274247].code,0);assert.equal(unavailableAssociatedCandidate(linked,[linkedParent,recovered.cache[274247]]),null);
const staleCache=Object.fromEntries(Array.from({length:4000},(_,i)=>[300000+i,{season_id:300000+i,title:'Old candidate',checkedAt:'2025-01-01'}])),budgetRequests=[];
const limited=await collectChinese({cache:staleCache,discovery:{backfillNext:283000},catalog:{items:[]},day,pause:async()=>{},request:async url=>{budgetRequests.push(Number(new URL(url).searchParams.get('season_id')));return {code:-404};}});
assert(budgetRequests.length<=4000,'Candidate checks must remain bounded when old metadata needs refreshing');assert.equal(new Set(budgetRequests).size,budgetRequests.length);assert(limited.discovery.recheckQueued<4000);assert(limited.discovery.backfillNext>283000,'A large recheck queue must still leave room for historical progress');assert(staleCache[300000].available===undefined,'Budgeted collection must not mutate the input snapshot');
const root=new URL('../',import.meta.url),catalog=JSON.parse(await readFile(new URL('dist/catalog.json',root),'utf8'));
for(const [intlId,cnId] of [[2433041,326551],[2433665,324859],[2078586,278104],[2080734,278126],[2407257,282288],[2407935,282299],[2411817,282344],[35943,283615],[36728,283616],[1018114,277249],[1018757,277260],[2418319,306788],[2433316,319971]]){
 assert.equal(catalog.items.find(x=>x.intlId===intlId)?.cnId,cnId,'A verified missing platform mapping must survive refresh');
}
const exclusions=JSON.parse(await readFile(new URL('data/mapping-exclusions.json',root),'utf8'));
for(const [intlId,exclusion] of Object.entries(exclusions)){const item=catalog.items.find(x=>x.intlId===Number(intlId));assert(exclusion.cnIds.every(id=>Number.isSafeInteger(id)&&id>0));assert(!exclusion.cnIds.includes(item.cnId),'A user-confirmed wrong edition must never be restored');assert.deepEqual(item.mappingStatus.excludedCnIds,exclusion.cnIds);if(!item.cnId)assert.equal(item.mappingStatus.code,'domestic-edition');}

for(const [intlId,cnId] of [[36184,274247],[2077396,278092]]){const item=catalog.items.find(x=>x.intlId===intlId);assert.equal(item.cnId,null);assert.equal(item.mappingStatus.code,'candidate-unavailable');assert.deepEqual(item.mappingStatus.candidateIds,[cnId]);}
