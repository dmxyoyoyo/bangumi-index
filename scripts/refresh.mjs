import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {appendFile} from 'node:fs/promises';
import {root,readJson,saveCatalog,today} from './shared.mjs';
const offline=process.argv.includes('--offline');
const summaryPath=process.env.GITHUB_STEP_SUMMARY;
const run=(file,...flags)=>new Promise(resolve=>{
 const args=[fileURLToPath(new URL(file,import.meta.url)),...flags];
 const child=spawn(process.execPath,args,{cwd:fileURLToPath(root),stdio:'inherit'});
 child.on('exit',code=>resolve(code??1));
 child.on('error',error=>{console.error(error.message);resolve(1);});
});
function requireSuccess(...codes){
 const failed=codes.find(code=>code!==0);
 if(failed)process.exit(failed);
}
let cnDiscovery={},episodeEvidence={},previousMappings,skipInternational=false;
if(!offline){
 if(summaryPath)previousMappings=new Map((await readJson('dist/catalog.json')).items.filter(item=>item.intlId&&item.cnId).map(item=>[item.intlId,item.cnId]));
 requireSuccess(await run('update.mjs','--allow-partial'));
 skipInternational=(await readJson('dist/catalog.json')).meta.indexDiscovery?.refreshStatus==='partial';
 requireSuccess(...await Promise.all([
  run('refresh-cn.mjs'),
  skipInternational?0:run('episode-evidence.mjs','--international-only')
 ]));
 cnDiscovery=await readJson('data/cn-discovery.json');
 requireSuccess(await run('episode-evidence.mjs','--chinese-only',...(cnDiscovery.refreshStatus==='cached'?['--skip-chinese']:[])));
 episodeEvidence=await readJson('data/mapping-episodes.json',{});
}
const skipChinese=cnDiscovery.refreshStatus==='cached'||Boolean(episodeEvidence.cnWarning);
const platformFlags=offline?['--offline']:[];
for(const [file,...flags] of [
 ['enrich.mjs',...platformFlags],['diagnose.mjs'],['enrich.mjs','--offline'],
 ['gamer.mjs',...platformFlags],['bilibili.mjs',...platformFlags,...(skipChinese?['--skip-chinese']:[])],['check.mjs'],
])requireSuccess(await run(file,...flags));
const c=await readJson('dist/catalog.json');
const cachedSources=[];
if(!offline){
 if(cnDiscovery.refreshStatus==='cached')cachedSources.push('中国版 ID 补查');
 else if(episodeEvidence.cnWarning)cachedSources.push('中国版分集检查');
 if(skipInternational)cachedSources.push('东南亚国际版目录');
 if(skipInternational||episodeEvidence.intlContentReview?.warning)cachedSources.push('东南亚国际版分集检查');
 const domestic=(await readJson('dist/bilibili-catalog.json')).meta;
 if(domestic.refreshStatus==='cached')cachedSources.push('哔哩哔哩国区目录');
 c.meta.lastRefreshAttempt=new Date().toISOString();c.meta.refreshStatus=cachedSources.length?'partial':'updated';c.meta.cachedSources=cachedSources;
 if(!cachedSources.length)c.meta.lastSuccessfulRefresh=c.meta.lastRefreshAttempt;
 c.meta.updatedAt=today();await saveCatalog(c);
 if(cachedSources.length)console.warn('::warning::本轮已通过数据检查，但以下来源沿用缓存：'+cachedSources.join('、')+'。未改写上次完整更新时间。');
 if(summaryPath){
  let summary='## 番剧目录更新结果\n\n'+(cachedSources.length?'本轮部分更新成功，以下来源沿用上次数据：'+cachedSources.join('、')+'。下次定时任务会继续尝试。':'三个平台的必需来源均已更新并通过数据检查。')+'\n\n东南亚记录：'+c.items.length+'；已核实 ID：'+c.items.filter(x=>x.cnId).length+'。\n';
  const gamer=(await readJson('dist/gamer-catalog.json')).meta;
  summary+='- 哔哩哔哩国区目录（'+domestic.records+' 条）'+(domestic.refreshStatus==='cached'?'沿用上次数据':'已同步')+'，最近成功日期 '+domestic.lastSuccessfulRefresh.slice(0,10)+'\n';
  summary+='- 巴哈姆特动画疯（'+gamer.records+' 条）已同步，最近成功日期 '+new Date(gamer.lastSuccessfulRefresh).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})+'\n';
  summary+='- Bilibili 东南亚目录'+(skipInternational?'部分沿用上次数据':'已同步')+'，国区季号'+(skipChinese?'沿用上次数据':'已检查')+'，国际版分集'+(skipInternational||episodeEvidence.intlContentReview?.warning?'部分沿用上次数据':'已检查')+'。\n';
  const publisher=cnDiscovery.publisher;
  if(publisher)summary+='- 东南亚投稿账号 2108362413：'+(publisher.listed===null?'未读取到投稿列表':'读取最近 '+publisher.listed+' 条投稿')+'，检查 '+publisher.checked+' 个视频，核实 '+publisher.added+' 条。'+(publisher.warning?publisher.warning+'，下次更新继续检查。':'')+'\n';
  const summaryTitle=value=>value?.replace(/\s+/g,' ').replace(/[\\[\]<>]/g,'\\$&')||'番剧';
  const matched=c.items.filter(item=>item.intlId&&item.cnId&&previousMappings.get(item.intlId)!==item.cnId);
  const pending=c.items.filter(item=>item.intlId&&!item.cnId).sort((a,b)=>
   (b.firstSeenAt||b.release?.date||'').localeCompare(a.firstSeenAt||a.release?.date||''));
  summary+='\n### 东南亚条目国区季号匹配\n\n';
  if(!skipChinese)summary+='本轮查询 '+cnDiscovery.requested+' 个国区季号，包含向前抽查 '+cnDiscovery.lookaheadChecked+' 个，命中后追加检查相邻季号 '+cnDiscovery.neighboursChecked+' 个。\n\n';
  if(!skipChinese)summary+='本轮复查 '+(cnDiscovery.recentRecheckChecked||0)+' 个近期未返回的季号。\n\n';
  summary+='本轮新确认或修正 '+matched.length+' 条，待匹配 '+pending.length+' 条。\n';
  for(const item of matched.slice(0,20))summary+='- '+summaryTitle(item.title)+' → ss'+item.cnId+'\n';
  const waitingIntl=c.items.filter(item=>item.publisherOnly);
  if(waitingIntl.length)summary+='\n已核实国区季页，待补国际版 ID 的作品共 '+waitingIntl.length+' 部。\n';
  for(const item of waitingIntl.slice(-20))summary+='- '+summaryTitle(item.title)+'（ss'+item.cnId+'）\n';
  if(matched.length>20)summary+='- 另有 '+(matched.length-20)+' 条已更新至目录。\n';
  if(pending.length)summary+='\n仍待匹配的国际版条目（显示最近 '+Math.min(20,pending.length)+' 条）\n\n';
  for(const item of pending.slice(0,20))summary+='- '+summaryTitle(item.title)+'（'+item.intlId+'）\n';
  const reviews=[['国际版','intlId',skipInternational?null:episodeEvidence.intlContentReview],['国区','cnId',cnDiscovery.contentReview]];
  for(const [label,key,review] of reviews){
   if(!review)continue;
   const titles=new Map(c.items.map(item=>[item[key],item.title]));
   summary+='\n### 东南亚条目'+label+'内容复查\n\n'+
    '今日已检查 '+review.attempted+'/'+review.total+' 个 ID，有效返回 '+review.verified+' 个。本轮发现 '+review.changes.length+' 个旧 ID 新增正片或预告。\n';
   for(const {id,episodes,previews} of review.changes){
    const title=summaryTitle(titles.get(id));
    const adds=[episodes?'正片 '+episodes+' 集':'',previews?'预告 '+previews+' 条':''].filter(Boolean).join('、');
    summary+='- '+title+'（'+(key==='cnId'?'ss':'')+id+'）新增'+adds+'\n';
   }
  }
  await appendFile(summaryPath,summary+'\n上次完整更新：'+(c.meta.lastSuccessfulRefresh||'尚未完整成功')+'。\n\n部署结果请查看后续发布和域名核对步骤。\n');
 }
}
console.log(JSON.stringify({phase:'refresh-complete',mode:offline?'cached-data-validation':cachedSources.length?'partial-source-update':'live-source-update',cachedSources,records:c.items.length,mapped:c.items.filter(x=>x.cnId).length}));
