import {normalizePremiereDate} from './release.mjs';
import {episodeId} from './content-recheck.mjs';
export function nameKey(text){return String(text||'').normalize('NFKC').toLowerCase().replace(/&amp;/g,'&').replace(/[\p{P}\p{Z}\s]/gu,'');}
export function synopsisKey(text){return nameKey(text);}
export function clearRejectedMappings(items,exclusions){
 for(const item of items)if(exclusions[item.intlId]?.cnIds.includes(item.cnId)){
  item.cnId=null;delete item.mappingEvidence;
 }
}
export function dub(text){if(/thai\s*dub|泰配|泰语配音/i.test(text))return 'TH';if(/dub\s*indo|indo\s*dub|印配|印尼语配音/i.test(text))return 'ID';if(/english\s*dub|dub\s*eng|英配|英语配音/i.test(text))return 'EN';if(/vietnamese\s*dub|越配|越南语配音/i.test(text))return 'VN';return null;}
function label(item){return item.seasons?.find(s=>s.id===item.season_id)?.title||'';}
function season(text){const m=String(text||'').match(/第([一二三四五六七八九十0-9]+)[季期]|season\s*([0-9]+)|([0-9]+)(?:st|nd|rd|th)\s*season|(?:^|\s)S([0-9]+)(?:$|\s)/i);return m?(Number(m[2]||m[3]||m[4]||m[1])||({一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}[m[1]]||null)):null;}
export function candidatesFor(item,metadata,localized,chinese,excludedIds=[]){
 if(metadata?.available===false)return [];
 const direct=[metadata?.title,localized?.title,item.seaTitle].map(nameKey).filter(Boolean),other=[item.title,...(item.aliases||[])].map(nameKey).filter(Boolean);
 const descriptions=[metadata?.description,localized?.description].map(synopsisKey).filter(x=>x.length>=25),expectedDub=dub(item.seaTitle||metadata?.title||item.title),expectedSeason=season(item.seaTitle||metadata?.title);
 const editions=chinese.filter(x=>{const edition=label(x),candidateDub=dub(x.title+' '+edition);
  return x.available!==false&&!excludedIds.includes(x.season_id)&&!/drama|真人|电视剧/i.test(edition)&&candidateDub===expectedDub;});
 const valid=editions.filter(x=>descriptions.includes(synopsisKey(x.evaluate)));
 const exact=valid.filter(x=>direct.includes(nameKey(x.title)));if(exact.length)return exact;
 const aliased=valid.filter(x=>other.includes(nameKey(x.title))&&(!expectedSeason||expectedSeason===1||season(x.title+' '+label(x))===expectedSeason));if(aliased.length)return aliased;
 // Some official localized descriptions add an introduction before the entire Chinese synopsis.
 // Require an exact official title and a long, largely shared Chinese synopsis; short generic text is insufficient.
 const episodeMatches=editions.filter(x=>direct.some(n=>n.length>=20&&n===nameKey(x.title))&&synopsisKey(x.evaluate)==='noinfoavailable'&&descriptions.length===0&&matchesEpisodes(x.episodeEvidence,metadata?.episodeEvidence));
 if(episodeMatches.length)return episodeMatches;
 const localSynopsis=synopsisKey(localized?.description);
 return editions.filter(x=>{
  if(!direct.includes(nameKey(x.title)))return false;
  const candidate=synopsisKey(x.evaluate),shorter=localSynopsis.length<candidate.length?localSynopsis:candidate,longer=localSynopsis.length<candidate.length?candidate:localSynopsis;
  return (shorter.match(/\p{Script=Han}/gu)||[]).length>=80&&shorter.length/longer.length>=0.5&&longer.includes(shorter);
 });
}
export function matchesReleaseDate(candidate,release){
 if(release?.source!=='B站国际版')return false;
 const a=normalizePremiereDate(release.date),b=normalizePremiereDate(candidate.publish?.pub_time?.slice(0,10)),parse=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?Date.parse(v+'T00:00:00Z'):NaN;
 const first=parse(a),second=parse(b);
 // The same platform date can differ by one day between local and GitHub request regions.
 return Number.isFinite(first)&&Number.isFinite(second)&&new Date(first).toISOString().slice(0,10)===a&&new Date(second).toISOString().slice(0,10)===b&&Math.abs(first-second)<=86400000;
}
export function unavailableAssociatedCandidate(link,chinese){
 if(!link)return null;
 const parent=chinese.find(x=>x.season_id===link.sourceCnId&&x.available!==false),candidate=chinese.find(x=>x.season_id===link.cnId);
 return parent?.seasons?.some(x=>x.id===link.cnId&&x.title===link.seasonLabel)&&candidate?.available===false&&[-404,-1].includes(candidate.code)?candidate:null;
}
export function matchesEpisodes(chinese,international){
 return chinese?.available===true&&international?.available===true&&chinese.mainCount>0&&chinese.mainCount===international.mainCount&&chinese.extraCount===international.extraCount&&chinese.firstPublishedAt>0&&chinese.firstPublishedAt===international.firstPublishedAt;
}
export function coverAsset(url){
 return url?.match(/\/([\da-f]{32,64})\.[a-z]+(?:[?@#].*)?$/i)?.[1].toLowerCase()||null;
}
export function previewAssets(sections=[]){
 const previewLabel=/\bPV(?=\b|\d)|预告|預告|trailer/i;
 return (sections||[]).flatMap(section=>{
  const title=section.ep_list_title||section.title||'',previewSection=previewLabel.test(title)&&!/\bmore\b/i.test(title);
  return (section.episodes||[]).filter(ep=>previewSection||
   [ep.title,ep.show_title,ep.short_title_display,ep.title_display].some(label=>previewLabel.test(label||''))
  ).map(ep=>{
   const id=episodeId(ep),asset=coverAsset(ep.cover);
  const time=ep.pub_time?Number(ep.pub_time)*1000:Date.parse(ep.publish_time);
   const bvid=/^BV[0-9A-Za-z]{10}$/.test(ep.bvid)?ep.bvid:null;
   return {asset,publishedAt:Number.isFinite(time)&&time>0?time:null,...(id?{id}:{}),...(bvid?{bvid}:{})};
  });
 });
}
export function isPreviewPage(candidate){
 return candidate?.available!==false&&candidate?.episodeCount===0&&(candidate.publish?.is_started===0||Boolean(candidate.previews?.length));
}
export function matchesPreviews(chinese,international){
 return Boolean(chinese?.some(a=>a.asset&&a.publishedAt&&international?.some(b=>a.asset===b.asset&&a.publishedAt===b.publishedAt)));
}
export function verifiedOriginalMapping(item,metadata,chinese,verification,excludedIds=[]){
 return !excludedIds.includes(verification?.cnId)&&Boolean(verification?.originalName&&verification?.cnTitle)&&item.originCategory==='china'&&Number(metadata?.type)===4&&metadata.available!==false&&chinese?.type===4&&chinese.available!==false&&chinese.season_id===verification?.cnId&&nameKey(metadata.originName)===nameKey(verification?.originalName)&&nameKey(chinese.title)===nameKey(verification?.cnTitle);
}
export function selectMapping(candidates,release,version=null,episodes=null){
 if(candidates.length===1)return candidates[0];
 if(candidates.length>1){const sameEpisodes=candidates.filter(x=>matchesEpisodes(x.episodeEvidence,episodes));if(sameEpisodes.length===1)return sameEpisodes[0];}
 if(candidates.length>1){const sameDate=candidates.filter(x=>matchesReleaseDate(x,release));if(sameDate.length===1)return sameDate[0];}
 if(candidates.length>1&&version){const matched=candidates.filter(x=>version.special?/^(?:SP|Special)$/i.test(label(x)):version.season?/^S[0-9]+$/i.test(label(x))&&Number(label(x).slice(1))===version.season:false);if(matched.length===1)return matched[0];}return null;
}
export function editionVersion(item,metadata){if(dub(item.seaTitle||''))return null;const names=[metadata?.originName,item.seaTitle,item.title,...(item.aliases||[])].join(' ');if(/special episode|特别篇|特別篇|特別編/i.test(names))return {special:true};const n=season(names);return n?{season:n}:null;}
