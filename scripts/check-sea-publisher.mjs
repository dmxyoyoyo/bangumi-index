import assert from 'node:assert/strict';
import {collectPublisher,mergePublisherSeeds,publisherRows} from './sea-publisher.mjs';
import {SourceError} from './shared.mjs';
import Catalog from '../dist/catalog.js';

const day='2026-12-30',mid=2108362413,bvid='BV1abcdefghj',ep=123456,id=423617;
const episode={id:ep,bvid,cover:'https://example.org/'+'a'.repeat(32)+'.jpg',title:'PV',pub_time:1798603200};
const raw={season_id:id,type:1,title:'New Anime',evaluate:'A new work',episodes:[],section:[{title:'预告片',episodes:[episode]}],publish:{is_started:0,pub_time:'2027-01-08 00:00:00'}};
const listing={code:0,data:{list:{vlist:[{mid,bvid},{mid,bvid},{mid:11,bvid:'BV1AAAAAAAAA'}]}}};
const video={bvid,owner:{mid},redirect_url:'https://www.bilibili.com/bangumi/play/ep'+ep};
const options={pause:async()=>{},day,known:new Set()};
const fetchPosts=async(cache,view=video,season=raw)=>{
 const calls=[];
 const result=await collectPublisher({...options,cache,request:async url=>{
  calls.push(url);
  if(url.includes('/arc/search'))return listing;
  if(url.includes('/web-interface/view'))return {code:0,data:view};
  assert(url.endsWith('ep_id='+ep));return {code:0,result:season};
 }});
 return {result,calls};
};
const cache={};
const first=await fetchPosts(cache);
assert.equal(first.calls.length,3);assert.equal(first.result.added,1);assert.equal(cache[id].seaUpload.epId,ep);
assert.equal((await fetchPosts(cache)).result.added,0);
for(const [view,season] of [[{...video,owner:{mid:12}},raw],[{...video,bvid:'BV1AAAAAAAAA'},raw],[{...video,redirect_url:'https://example.org/bangumi/play/ep'+ep},raw],[video,{...raw,type:5}],[video,{...raw,section:[]}],[video,{...raw,section:[{title:'PV',episodes:[{...episode,bvid:'BV1AAAAAAAAA'}]}]}]]){
 const empty={};await fetchPosts(empty,view,season);assert.deepEqual(empty,{});
}
const fallback={[id]:{...cache[id],seaUpload:undefined}};
const limited=await collectPublisher({...options,cache:fallback,request:async url=>url.includes('/arc/search')?{code:-352}:{code:0,data:video}});
assert.equal(limited.added,1);assert(limited.warning);assert.equal(fallback[id].seaUpload.epId,ep);
assert.match(limited.warning,/投稿列表.*-352/);
const unavailable=async(request,seed={})=>collectPublisher({...options,cache:seed,request});
const blocked=await unavailable(async()=>{throw new SourceError('Source rate-limited (HTTP 412); details omitted',{rateLimited:true});});
assert.equal(blocked.warning,'投稿列表受限（HTTP 412）');
assert.match((await unavailable(async()=>({code:-101,message:'账号未登录'}))).warning,/投稿列表.*登录.*-101/);
assert.match((await unavailable(async url=>url.includes('/arc/search')?listing:{code:-352})).warning,/视频详情.*-352/);
assert.match((await unavailable(async url=>url.includes('/arc/search')?listing:url.includes('/web-interface/view')?{code:0,data:video}:{code:-412})).warning,/季页.*-412/);
assert.equal((await fetchPosts({},video,null)).result.added,0);
const current={[id]:{season_id:id,available:true,checkedAt:day,episodeCount:0}};
mergePublisherSeeds(current,[cache[id]]);
assert.equal(current[id].previews[0].id,ep);
const newer={[id]:{available:true,episodeCount:8,checkedAt:'2027-02-01'}};
mergePublisherSeeds(newer,[cache[id]]);assert.equal(newer[id].episodeCount,8);
const pending=publisherRows(Object.values(current),new Set(),day);
assert.equal(pending.length,1);assert.equal(pending[0].intlId,null);assert.deepEqual(pending[0].regions,[]);
assert.equal(publisherRows(Object.values(current),new Set([id]),day).length,0);
assert.equal(pending[0].classification.year,2027);
const available={...pending[0],mappingStatus:{previewEpisodes:[{id:ep,bvid}]}};
for(const query of ['ep'+ep,bvid,'https://www.bilibili.com/bangumi/play/ep'+ep+'?from=test']){
 assert.equal(Catalog.filter([available],{query})[0]?.cnId,id);
}
console.log('Publisher lookup, source limits, season identity and EP/BV search passed');