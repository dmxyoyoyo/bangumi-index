import {publisherRows,publisherPreviewMatches} from './sea-publisher.mjs';
import {readJson,saveCatalog,today} from './shared.mjs';import {candidatesFor,selectMapping,editionVersion,matchesReleaseDate,nameKey,verifiedOriginalMapping,matchesEpisodes,unavailableAssociatedCandidate,isPreviewPage,matchesPreviews,clearRejectedMappings} from './mapping.mjs';import {internationalUpcoming,normalizePremiereDate} from './release.mjs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),Catalog=require('../dist/catalog.js');const c=await readJson('dist/catalog.json'),en=await readJson('data/intl-metadata.json',{}),zh=await readJson('data/localized-metadata.json',{}),cn=Object.values(await readJson('data/cn-metadata.json',{})),day=today();
const episodes=await readJson('data/mapping-episodes.json',{intl:{},cn:{}}),verifications=await readJson('data/mapping-verifications.json',{}),links=await readJson('data/linked-candidates.json',{});
const exclusions=await readJson('data/mapping-exclusions.json'),excludedIds=item=>exclusions[item.intlId]?.cnIds||[];
const cnById=new Map(cn.map(candidate=>[candidate.season_id,candidate]));
c.items=c.items.filter(x=>!x.publisherOnly);
clearRejectedMappings(c.items,exclusions);
 for(const candidate of cn)candidate.episodeEvidence=episodes.cn[candidate.season_id];
 const metadata=id=>({...en[id],episodeEvidence:episodes.intl[id]});
const platformRelease=item=>normalizePremiereDate(en[item.intlId]?.airDate)?{source:'B站国际版',date:en[item.intlId].airDate}:item.release;
const samePreview=(item,candidate)=>isPreviewPage(candidate)&&matchesPreviews(candidate.previews,episodes.intl[item.intlId]?.previews);
const matches=new Map(),selected=new Map(),used=new Map(c.items.filter(x=>x.cnId).map(x=>[x.cnId,x.intlId]));let added=0;
const awaitingEdition=new Set(),publisherMatches=new Set(),publisherPages=cn.filter(x=>x.seaUpload&&x.previews?.length);
const excludedSeasons=new Set(Object.values(exclusions).flatMap(x=>x.cnIds));
const pvOwner=new Map();
for(const {season_id,previews}of cn)for(const {asset}of previews||[]){
 if(asset)pvOwner.set(asset,!pvOwner.has(asset)||pvOwner.get(asset)===season_id?season_id:null);
}
for(const item of c.items){const verification=verifications[item.intlId],candidate=verification&&cnById.get(verification.cnId);if(!item.cnId&&!used.has(verification?.cnId)&&verification?.edition==='international'&&verifiedOriginalMapping(item,en[item.intlId],candidate,verification,excludedIds(item))){
 item.cnId=candidate.season_id;used.set(item.cnId,item.intlId);added++;item.mappingEvidence={method:verification.reason,checkedAt:day,verifiedAt:verification.checkedAt,cnApi:'https://api.bilibili.com/pgc/view/web/season?season_id='+item.cnId,intlApi:'https://api.bilibili.tv/intl/gateway/web/v2/ogv/play/season_info?season_id='+item.intlId};
}}
for(const item of c.items){
 if(item.cnId)continue;
 const official=metadata(item.intlId),localized=zh[item.intlId],release=platformRelease(item);
 const officialTitles=[official.title,localized?.title].map(nameKey).filter(Boolean),upcoming=internationalUpcoming(official,localized)&&!official.episodeEvidence?.mainCount;
 const candidateHasPreview=candidate=>officialTitles.includes(nameKey(candidate.title))&&samePreview(item,candidate);
 const candidates=candidatesFor(item,official,localized,cn,excludedIds(item)).filter(candidate=>isPreviewPage(candidate)?
  candidateHasPreview(candidate)||candidate.publish?.is_started===0&&officialTitles.includes(nameKey(candidate.title))&&matchesReleaseDate(candidate,release):
  !upcoming);
 matches.set(item.intlId,candidates);
 // A domestic edition may share the entire localised synopsis, even when it is the only hit.
 const checkEdition=excludedIds(item).length||Number(official.type)===4||item.originCategory==='china';
 const verified=candidates.filter(x=>{
  if(!checkEdition&&x.type!==4)return true;
  if(candidateHasPreview(x))return true;
  const a=x.episodeEvidence,b=official.episodeEvidence;
  return matchesEpisodes(a,b)&&(!a.firstCover||!b.firstCover||a.firstCover===b.firstCover);
 });
 if(candidates.length&&!verified.length)awaitingEdition.add(item.intlId);
 const previews=verified.filter(candidateHasPreview);
 let chosen=previews.length===1?previews[0]:previews.length?null:selectMapping(verified,release,editionVersion(item,en[item.intlId]),official.episodeEvidence);
 if(!verified.length){
  const alternative=publisherPages.filter(x=>!excludedSeasons.has(x.season_id)&&publisherPreviewMatches(official,x,release));
  if(alternative.length>1)matches.set(item.intlId,alternative);
  if(alternative.length===1){chosen=alternative[0];publisherMatches.add(item.intlId);}
 }
 if(chosen){const list=selected.get(chosen.season_id)||[];list.push(item);selected.set(chosen.season_id,list);}
}
for(const [id,items]of selected){
 if(used.has(id)||items.length>1&&items.some(x=>publisherMatches.has(x.intlId)))continue;
 const candidate=cnById.get(id),previews=items.filter(item=>samePreview(item,candidate));
 const sameEpisodes=items.filter(item=>matchesEpisodes(candidate.episodeEvidence,episodes.intl[item.intlId])),dated=items.filter(item=>matchesReleaseDate(candidate,platformRelease(item)));
 const item=items.length===1?items[0]:previews.length===1?previews[0]:previews.length>1?null:sameEpisodes.length===1?sameEpisodes[0]:dated.length===1?dated[0]:null;
 if(!item)continue;
 item.cnId=id;used.set(id,item.intlId);added++;
 const viaPublisher=publisherMatches.has(item.intlId);
 if(viaPublisher){
  item.aliases=[...new Set([...(item.aliases||[]),candidate.title,candidate.seaUpload.title,candidate.seaUpload.original].filter(Boolean))];
  if(candidate.seaUpload.verifiedAt<item.firstSeenAt)item.firstSeenAt=candidate.seaUpload.verifiedAt;
 }
 const method=viaPublisher?'Verified publisher EP/BV, official title with optional subtitle, synopsis, series cover, premiere date and PV cover asset':samePreview(item,candidate)?'Official title and synopsis with matching PV cover asset and publication time':'Official title with complete synopsis or matching episode count and exact publication time; ambiguous editions checked using episode sections, season/SP labels and platform dates';
 item.mappingEvidence={method,...(viaPublisher?{publisherId:candidate.seaUpload.mid,epId:candidate.seaUpload.epId,bvid:candidate.seaUpload.bvid}:{}),checkedAt:day,checkedCandidateCount:cn.length,cnApi:'https://api.bilibili.com/pgc/view/web/season?season_id='+id,intlApi:'https://api.bilibili.tv/intl/gateway/web/v2/ogv/play/season_info?season_id='+item.intlId};
}
const blocked=new Set([...used.keys(),...excludedSeasons]);
c.items.push(...publisherRows(cn,blocked,day));
for(const item of c.items){const candidates=matches.get(item.intlId)||[],officialNames=[en[item.intlId]?.title,zh[item.intlId]?.title,item.seaTitle].map(nameKey).filter(Boolean),sameName=!item.cnId?cn.filter(x=>x.available!==false&&!excludedIds(item).includes(x.season_id)&&officialNames.includes(nameKey(x.title))):[];const associated=unavailableAssociatedCandidate(links[item.intlId],cn),preview=isPreviewPage(cnById.get(item.cnId));let code,reason;
 if(item.cnId){code='confirmed';reason=item.publisherOnly?'已核对投稿账号、视频和国区季页，国际版 ID 及授权地区待核实':preview?'国区待播页已核实，正片尚未开播':'官方元数据已匹配；实际播放权限另行确认';}
 else if(excludedIds(item).length){code='domestic-edition';reason=excludedIds(item).map(id=>'ss'+id).join('、')+' 已排除：'+exclusions[item.intlId].reason+'东南亚对应 ID 仍待核实，将继续检查其他候选。'+(candidates.length?'另有标题与简介匹配的候选，但尚缺两端正片结构与发布时间等版本证据，不自动确认为东南亚片源。':'');}
 else if(awaitingEdition.has(item.intlId)){code='not-found';reason='标题和简介相符，但分集、首集发布时间、封面或预告信息不足以确认东南亚版本，将继续核查。';}
 else if(item.release.status==='upcoming'){code='upcoming';reason=(item.release.confirmed?'官方页面标为未开播':'公开计划播出日期在未来，平台当前开播状态仍待核实')+'；当前未找到唯一中国版对应项，将继续检查。';}
 else if(!en[item.intlId]||en[item.intlId]?.available===false){code='source-unavailable';reason='国际版历史 ID 当前未返回有效元数据，无法核对迁移后的中国版 ID；不能据此判定未开播或下架。';}
 else if(associated){code='candidate-unavailable';reason='已从官方季度关系定位 ss'+associated.season_id+'，但中国版条目接口当前返回 '+associated.code+'，暂无法读取完整条目。国际版官方条目仍可读取，这不能判定国际版已下架，也不代表该中国版链接当前可播放。';}
 else if(candidates.length){code='ambiguous';reason='存在多个季度、地区或配音版本候选，现有元数据不足以确定唯一对应 ID。';}
 else if(sameName.length){code='not-found';reason='已找到同名中国版候选，但简介不一致或资料不足，暂不自动确认对应关系。';}
 else{code='not-found';reason='已检查的中国版候选中没有标题与完整简介均一致的条目；可能尚未同步、未覆盖对应 ID，或两端简介不同。';}
 item.mappingStatus={code,reason,checkedAt:day,candidateIds:associated&&!item.cnId?[associated.season_id]:(candidates.length?candidates:sameName).map(x=>x.season_id)};
 if(preview)item.mappingStatus.preview=true;
 const episodesOnPage=cnById.get(item.cnId)?.mainEpisodeIds;
 if(episodesOnPage?.length)item.mappingStatus.episodeIds=episodesOnPage;
 // Once the seasons are paired, an EP/BV with shared PV artwork is searchable even if its timestamps differ.
 const intlPvs=episodes.intl[item.intlId]?.previews;
 const pvs=(cnById.get(item.cnId)?.previews||[]).filter(p=>p.id&&(item.publisherOnly||matchesPreviews([p],intlPvs)||
  p.bvid&&pvOwner.get(p.asset)===item.cnId&&intlPvs?.some(q=>q.asset===p.asset))).sort((a,b)=>b.publishedAt-a.publishedAt);
 if(pvs.length)item.mappingStatus.previewEpisodes=pvs.map(({id,bvid})=>bvid?{id,bvid}:{id});
 if(excludedIds(item).length)item.mappingStatus.excludedCnIds=excludedIds(item);
}
Catalog.validate(c.items);c.meta.mappingNote='未开播、接口未返回、版本歧义与尚未找到对应项分别标注；开播状态不等于中国版可播放状态。';c.meta.diagnosis=c.items.reduce((a,x)=>(a[x.mappingStatus.code]=(a[x.mappingStatus.code]||0)+1,a),{});await saveCatalog(c);
console.log(JSON.stringify({phase:'diagnosis-complete',added,mapped:c.items.filter(x=>x.cnId).length,status:c.meta.diagnosis}));
