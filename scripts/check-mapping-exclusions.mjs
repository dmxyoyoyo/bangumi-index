import assert from 'node:assert/strict';
import {mkdtemp,mkdir,copyFile,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {candidatesFor,verifiedOriginalMapping} from './mapping.mjs';
const root=new URL('../',import.meta.url),temp=await mkdtemp(join(tmpdir(),'bangumi-mapping-exclusions-'));
try{
 for(const name of ['scripts','dist','data'])await mkdir(join(temp,name));
 for(const path of ['scripts/diagnose.mjs','scripts/sea-publisher.mjs','scripts/mapping.mjs','scripts/content-recheck.mjs','scripts/shared.mjs','scripts/release.mjs','scripts/update.mjs','dist/catalog.js','dist/sea-filters.js'])await copyFile(new URL(path,root),join(temp,path));
 const save=(path,value)=>writeFile(join(temp,path),JSON.stringify(value));
 const synopsis='Two companions explore an ancient city together, seeking its lost maps and the truth behind a forgotten promise.';
 const candidate={season_id:10,title:'示例动画',type:4,available:true,areas:[{id:1,name:'中国大陆'}],evaluate:synopsis};
 const item={intlId:1,cnId:10,title:'示例动画',seaTitle:'Example Anime',aliases:[],regions:['TH'],originCategory:'china',release:{status:'aired'}};
 const metadata={title:'Example Anime',originName:'示例动画',type:4,description:synopsis};
 const localized={title:'示例动画',description:synopsis};
 const verification={cnId:10,cnTitle:'示例动画',originalName:'示例动画'};
 assert.equal(candidatesFor(item,metadata,localized,[candidate]).length,1,'Production country alone must not exclude Chinese animation');
 assert.equal(candidatesFor(item,metadata,localized,[candidate],[10]).length,0);
 assert.equal(verifiedOriginalMapping(item,metadata,candidate,verification,[10]),false,'An old manual record cannot override a confirmed edition rejection');
 await save('dist/catalog.json',{meta:{},items:[{...item,cnId:null}]});
 await save('data/cn-metadata.json',{10:candidate});
 await save('data/intl-metadata.json',{1:metadata});
 await save('data/localized-metadata.json',{1:localized});
 const run=async()=>{
  const result=spawnSync(process.execPath,[join(temp,'scripts/diagnose.mjs')],{cwd:temp,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  return JSON.parse(await readFile(join(temp,'dist/catalog.json'),'utf8')).items[0];
 };
 // A first-time match has no exclusion history. A single localised title and synopsis can identify the wrong edition.
 await save('data/mapping-exclusions.json',{});
 await save('data/mapping-verifications.json',{});
 const episode={available:true,mainCount:48,extraCount:0,firstPublishedAt:1729558800000,firstCover:'a'.repeat(32)};
 for(const mismatch of [null,{firstPublishedAt:1618452000000},{extraCount:69},{firstCover:'b'.repeat(32)}]){
  await save('data/mapping-episodes.json',{intl:{1:episode},cn:mismatch?{10:{...episode,...mismatch}}:{}});
  const pending=await run();
  assert.equal(pending.cnId,null,'A unique Chinese-language candidate still needs consistent edition evidence');
  assert.equal(pending.mappingStatus.code,'not-found');
 }
 await save('data/mapping-episodes.json',{intl:{1:episode},cn:{10:episode}});
 assert.equal((await run()).cnId,10,'A verified international edition can still have a Chinese title');
 await save('data/mapping-episodes.json',{intl:{},cn:{}});
 await save('data/mapping-exclusions.json',{1:{cnIds:[10],reason:'用户实测为国区片源。'}});
 await save('data/mapping-verifications.json',{1:verification});
 for(let attempt=0;attempt<2;attempt++){const result=await run();assert.equal(result.cnId,null);assert.equal(result.mappingStatus.code,'domestic-edition');assert.deepEqual(result.mappingStatus.excludedCnIds,[10]);assert.equal(result.mappingEvidence,undefined);}
 await save('data/cn-metadata.json',{10:candidate,20:{...candidate,season_id:20}});
 const pending=await run();assert.equal(pending.cnId,null,'A replacement sharing only work metadata still needs edition evidence');assert.deepEqual(pending.mappingStatus.candidateIds,[20]);
 const evidence={available:true,mainCount:1,extraCount:0,firstPublishedAt:1800000000000};
 await save('data/mapping-episodes.json',{intl:{1:evidence},cn:{20:evidence}});
 const recovered=await run();assert.equal(recovered.cnId,20,'A new matching SS ID for the same work must still be added');assert.equal(recovered.mappingStatus.code,'confirmed');assert.deepEqual(recovered.mappingStatus.excludedCnIds,[10]);
 const dubTitle='Example Anime (Thai Dub)',previewItem={...item,cnId:null,seaTitle:dubTitle,originCategory:'japan',release:{status:'upcoming',date:'2026-12-17',source:'B站国际版'}};
 const preview={...candidate,type:1,season_id:30,title:dubTitle,publish:{is_started:0,pub_time:'2026-12-17 21:00:00'},episodeCount:0};
 await save('dist/catalog.json',{meta:{},items:[previewItem]});
 await save('data/intl-metadata.json',{1:{...metadata,title:dubTitle,type:1,airDate:'Dec 17, 2026'}});
 await save('data/mapping-exclusions.json',{});
 await save('data/mapping-episodes.json',{intl:{},cn:{}});
 await save('data/cn-metadata.json',{31:{...preview,season_id:31,publish:{...preview.publish,pub_time:'2026-12-24 21:00:00'}},32:{...preview,season_id:32,title:'Example Anime'}});
 assert.equal((await run()).cnId,null,'An upcoming page with a different date or dub is not a verified match');
 await save('data/cn-metadata.json',{30:preview});
 const verifiedPreview=await run();
 assert.equal(verifiedPreview.cnId,30);assert.equal(verifiedPreview.mappingStatus.code,'confirmed');assert.equal(verifiedPreview.mappingStatus.preview,true);assert.equal(verifiedPreview.release.status,'upcoming');
 await save('data/cn-metadata.json',{30:{...preview,publish:{...preview.publish,is_started:1},episodeCount:1}});
 const released=await run();assert.equal(released.cnId,30);assert.equal(released.mappingStatus.preview,undefined);
 const pv={asset:'0123456789abcdef0123456789abcdef',publishedAt:1800000000000};
 const pvPage={...preview,season_id:33,publish:{is_started:1,pub_time:'2026-11-23 10:00:00'},previews:[pv]};
 await save('dist/catalog.json',{meta:{},items:[previewItem]});
 await save('data/intl-metadata.json',{1:{...metadata,title:dubTitle,type:1,indexShow:'Coming Soon',airDate:'Jan 1, 2099'}});
 await save('data/mapping-episodes.json',{intl:{1:{available:true,mainCount:0,extraCount:1,previews:[pv]}},cn:{}});
 const aired={...pvPage,season_id:34,episodeCount:1};
 for(const wrongPv of [{...pv,asset:'abc'}, {...pv,publishedAt:pv.publishedAt+1000}]){
  await save('data/cn-metadata.json',{33:{...pvPage,previews:[wrongPv]},34:aired,35:{...pvPage,season_id:35,title:'Example Anime'}});
  assert.equal((await run()).cnId,null,'A different PV, already-aired edition, or different dub must not match an upcoming edition');
 }
 await save('data/cn-metadata.json',{33:pvPage,36:{...pvPage,season_id:36}});
 assert.equal((await run()).cnId,null,'A shared trailer cannot disambiguate two otherwise identical pages');
 await save('data/cn-metadata.json',{33:pvPage,34:aired});
 const matchedPv=await run();
 assert.equal(matchedPv.cnId,33);assert.equal(matchedPv.mappingStatus.preview,true);assert.match(matchedPv.mappingEvidence.method,/PV cover asset/);
 // A previously unknown international season must replace its provisional uploader row, without a duplicate.
 const publisherPage={...pvPage,seaUpload:{mid:2108362413,bvid:'BV1abcdefghj',epId:123456,verifiedAt:'2026-12-30'}};
 await save('data/cn-metadata.json',{33:publisherPage});
 await save('dist/catalog.json',{meta:{},items:[]});
 const provisional=await run();
 assert.equal(provisional.cnId,33);assert.equal(provisional.intlId,null);
 await save('dist/catalog.json',{meta:{},items:[provisional,previewItem]});
 const merged=await run();
 assert.equal(merged.intlId,1);assert.equal(merged.cnId,33);
 assert.equal(JSON.parse(await readFile(join(temp,'dist/catalog.json'),'utf8')).items.length,1);
 // A later international listing can add a subtitle and schedule the very same PV at a different hour.
 const poster='https://example.org/'+'b'.repeat(32)+'.jpg',upload=publisherPage.seaUpload;
 const trailer={...pv,id:upload.epId,bvid:upload.bvid,publishedAt:pv.publishedAt+6*3600_000};
 const shortPage={...publisherPage,title:'Example Anime',cover:poster,publish:preview.publish,previews:[trailer]};
 const fullTitle='Example Anime: A New Adventure';
 const full={...metadata,title:fullTitle,type:1,cover:poster,indexShow:'Coming Soon',airDate:'Dec 17, 2026'};
 const fresh={...previewItem,seaTitle:fullTitle};
 const cachedPV={available:true,mainCount:0,previews:[pv]};
 await save('data/mapping-episodes.json',{intl:{1:cachedPV,2:cachedPV},cn:{}});
 await save('data/intl-metadata.json',{1:full,2:full});
 await save('data/cn-metadata.json',{33:shortPage});
 await save('dist/catalog.json',{meta:{},items:[provisional,fresh]});
 const combined=await run();
 assert.equal(combined.cnId,33,'The verified uploader PV must survive a subtitle and a scheduling difference');
 assert.equal(combined.intlId,1);
 assert.deepEqual(combined.regions,['TH']);
 assert.deepEqual(combined.mappingStatus.previewEpisodes,[{id:upload.epId,bvid:upload.bvid}]);
 assert.deepEqual((await run()).mappingStatus.previewEpisodes,combined.mappingStatus.previewEpisodes);
 assert.equal(JSON.parse(await readFile(join(temp,'dist/catalog.json'),'utf8')).items.length,1);
 // Missing timestamps only affect lookup within an established pair, not the strict time-based matcher.
 const undated={...trailer,publishedAt:null};
 await save('data/cn-metadata.json',{33:{...shortPage,seaUpload:null,previews:[undated]}});
 assert.deepEqual((await run()).mappingStatus.previewEpisodes,combined.mappingStatus.previewEpisodes);
 await save('data/cn-metadata.json',{33:{...shortPage,previews:[undated]},34:{...shortPage,season_id:34,seaUpload:null}});
 assert.equal((await run()).mappingStatus.previewEpisodes,undefined,'Do not use shared PV art across seasons without a timestamp');
 for(const change of [{title:'Example Anime (Thai Dub)'},{title:'Example Anime: Season 2'},{seasons:[{id:33,title:'S2'}]},{title:'Example Anime: Special'},{evaluate:'Different synopsis'},{cover:null},{publish:{pub_time:'2026-12-24'}},{seaUpload:{...upload,mid:5}},{previews:[{...trailer,bvid:'BV1AAAAAAAAA'}]},{previews:[{...trailer,asset:'c'.repeat(32)}]}]){
  await save('dist/catalog.json',{meta:{},items:[fresh]});
  await save('data/cn-metadata.json',{33:{...shortPage,...change}});
  assert.equal((await run()).cnId,null,'Conflicting or incomplete edition evidence must stay unresolved');
 }
 await save('data/cn-metadata.json',{33:shortPage,34:{...shortPage,season_id:34}});
 assert.equal((await run()).cnId,null,'Two seasons cannot claim a single international listing');
 await save('data/cn-metadata.json',{33:shortPage});
 await save('dist/catalog.json',{meta:{},items:[fresh,{...fresh,intlId:2}]});
 assert.equal((await run()).cnId,null,'Two international listings cannot claim the same season');
 await save('data/mapping-exclusions.json',{1:{cnIds:[33],reason:'已排除的版本'}});
 await save('dist/catalog.json',{meta:{},items:[fresh]});
 assert.equal((await run()).cnId,null);
 await save('data/mapping-episodes.json',{intl:{1:cachedPV},cn:{}});
 const alternatePage={...preview,season_id:40,type:4,title:metadata.title};
 await save('dist/catalog.json',{meta:{},items:[{...item,cnId:null,release:previewItem.release}]});
 await save('data/cn-metadata.json',{10:candidate,40:alternatePage});
 await save('data/intl-metadata.json',{1:{...metadata,airDate:'Dec 17, 2026'}});
 await save('data/mapping-exclusions.json',{1:{cnIds:[10],reason:'用户实测为国区片源。'}});
 await save('data/mapping-verifications.json',{1:{...verification,cnId:40,cnTitle:metadata.title,edition:'international',reason:'独立待播页已核实'}});
 const alternateVerified=await run();
 assert.equal(alternateVerified.cnId,40);assert.equal(alternateVerified.mappingStatus.preview,true);assert.deepEqual(alternateVerified.mappingStatus.excludedCnIds,[10]);
 const day=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
 await save('dist/catalog.json',{meta:{},items:[{...item,mappingEvidence:{method:'stale'},historicalRegions:['SG']}]});
 await save('data/intl-metadata.json',{1:{...metadata,id:1,payPolicy:'FREE',checkedAt:day},3:{id:3,available:false,checkedAt:day},5:{id:5,available:false,checkedAt:day}});
 await save('data/localized-metadata.json',{1:{...localized,checkedAt:day}});
 await save('data/user-links.json',[{id:30,intlId:3},{id:40,intlId:4}]);
 await save('data/sea-region-history.json',{1:['ID','TH'],2:['PH']});
 const sourceCheck=spawnSync(process.execPath,['--input-type=module','--eval',`
  import timers from 'node:timers/promises';
  import {syncBuiltinESMExports} from 'node:module';
  timers.setTimeout=async()=>{};syncBuiltinESMExports();
  const requests=[];let sitemapReads=0;globalThis.fetch=async value=>{const url=new URL(value);requests.push(url.href);let data;
   if(url.pathname.endsWith('.xml')){
    const original='<loc>https://www.bilibili.tv/en/media/1</loc><loc>https://www.bilibili.tv/en/media/2</loc><loc>https://www.bilibili.tv/en/media/5</loc>';
    return new Response(++sitemapReads===1?original:original+'<loc>https://www.bilibili.tv/en/media/6</loc>');
   }
   if(url.pathname.includes('/index/')){
    if(url.searchParams.get('order')!=='2')throw new Error('The international index must request the latest entries first');
    data={code:0,data:{cards:[{season_id:2,title:'New Anime'}],has_next:false}};
   }
   else {const id=Number(url.searchParams.get('season_id'));data={code:0,data:{season:{season_id:id,title:'Anime '+id,origin_name:'作品'+id,description:'New official synopsis',limit_areas:id===1?[]:['TH'],season_type_enum:id===4?5:4}}};}
   return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
  };
  await import('./scripts/update.mjs');
  for(const locale of ['en_US','zh_CN'])if(!requests.some(value=>{const url=new URL(value);return url.searchParams.get('season_id')==='1'&&url.searchParams.get('s_locale')===locale;}))throw new Error('Same-day pending metadata was skipped');
  const firstSeasons=requests.map(value=>new URL(value).searchParams).filter(params=>params.has('season_id')&&params.get('s_locale')==='en_US').slice(0,2).map(params=>params.get('season_id'));
  if(!firstSeasons.includes('3')||!firstSeasons.includes('4'))throw new Error('Missing paired international IDs were not prioritized');
 `],{cwd:temp,encoding:'utf8'});
 assert.equal(sourceCheck.status,0,sourceCheck.stderr);
 const refreshed=JSON.parse(await readFile(join(temp,'dist/catalog.json'),'utf8')).items;
 assert(refreshed.some(x=>x.intlId===2),'A new official Southeast Asian work must be added');
 assert(refreshed.some(x=>x.intlId===3&&x.regions.includes('TH')),'A paired anime must be discovered even when it is absent from both listing sources');
 assert(!refreshed.some(x=>x.intlId===4),'A paired ID does not turn an official short drama into an anime');
 assert(refreshed.some(x=>x.intlId===5),'An official sitemap entry must be rechecked after a same-day lookup did not return metadata');
 assert(refreshed.some(x=>x.intlId===6&&x.regions.includes('TH')),'A season listed during the same run must be added before the Chinese scan without a manual seed');
 const regionUnknown=refreshed.find(x=>x.intlId===1), regionKnown=refreshed.find(x=>x.intlId===2);
 assert.equal(regionUnknown.cnId,null,'Rejected pairs must enter discovery on the first refresh');
 assert.equal(regionUnknown.mappingEvidence,undefined);
 assert.deepEqual(regionUnknown.regions,[],'An empty current list does not inherit historical countries as current');
 assert.deepEqual(regionUnknown.historicalRegions,['ID','TH']);
 assert.deepEqual(regionKnown.regions,['TH']);
 assert.equal(regionKnown.historicalRegions,undefined,'Current official countries take precedence over the archive');
 // Interrupted after one verified new season, before the next detail can be read.
 await save('data/user-links.json',[]);
 const interrupted=spawnSync(process.execPath,['--input-type=module','-e',`
  import timers from 'node:timers/promises';
  import {syncBuiltinESMExports} from 'node:module';
  timers.setTimeout=async()=>{};syncBuiltinESMExports();
  process.argv.push('--allow-partial');
  for(const code of [429,-352,-412,-429]){
   let stop=false;
   globalThis.fetch=async value=>{
    if(stop)throw new Error('Continued after a limit');
    const url=new URL(value),id=Number(url.searchParams.get('season_id'));
    if(url.pathname.endsWith('.xml'))return new Response('<loc>https://www.bilibili.tv/en/media/7</loc>');
    if(!id)return Response.json({code:0,data:{cards:[],has_next:false}});
    if(id===7&&url.searchParams.get('s_locale')==='en_US')return Response.json({code:0,data:{season:{season_id:7,season_type_enum:1,title:'New series',limit_areas:['ID']}}});
    stop=true;
    return code>0?new Response('',{status:code}):Response.json({code});
   };
   await import('./scripts/update.mjs?limited='+code);
   if(!stop)throw new Error('Missing simulated limit');
  }
 `],{cwd:temp,encoding:'utf8'});
 assert.equal(interrupted.status,0,interrupted.stderr);
 const partial=JSON.parse(await readFile(join(temp,'dist/catalog.json'),'utf8'));
 assert.equal(partial.meta.indexDiscovery.refreshStatus,'partial');
 assert(partial.items.some(x=>x.intlId===7));assert(partial.items.length>=refreshed.length);
 assert.equal(JSON.parse(await readFile(join(temp,'data/localized-metadata.json'),'utf8'))[7],undefined);
 const workflow=await readFile(new URL('.github/workflows/refresh-edgeone.yml',root),'utf8');
 assert(/cron:\s*['"]0 7,19 \* \* \*['"]\s*\n\s*timezone:\s*Asia\/Shanghai/.test(workflow),'Preserve both Beijing-time update starts');
 assert(workflow.includes('run: npm run update'));assert(workflow.includes('makers deploy ./dist'));
 const refresh=await readFile(new URL('scripts/refresh.mjs',root),'utf8');
 for(const stage of ['update.mjs','refresh-cn.mjs','diagnose.mjs','gamer.mjs','bilibili.mjs'])assert(refresh.includes(stage));
 console.log(JSON.stringify({mappingExclusionsChecks:'passed',checks:['repeat updates keep rejected pairs unmapped','old manual matches stay blocked','replacement candidates wait for edition evidence','new matching SS IDs still added','Chinese production country is not an exclusion','07:00 and 19:00 live refresh and deployment retained']}));
}finally{
 if(dirname(resolve(temp))!==resolve(tmpdir())||!basename(temp).startsWith('bangumi-mapping-exclusions-'))throw new Error('Unexpected test directory');
 await rm(temp,{recursive:true,force:true});
}
