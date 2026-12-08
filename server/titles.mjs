import {placeLabels,withLabels} from './meme-edit.mjs';import {validateOptions} from './options.mjs';
import {writeClipBatchAI,metadataProviders} from './metadata-ai.mjs';import {publicationMetadata,sourceName,templateMetadata,packageWithTemplate,shapeTitle,stripEmoji,hostName} from './context.mjs';import {EDIT_TEMPLATES} from './templates.mjs';
import {streamPeople,clipPeople} from './people.mjs';import {localTitles,clipQuotes,titleCase} from './selection.mjs';import {titleKey,distinctTitle} from './upload-log.mjs';import {maskProfanity} from './moments.mjs';import {cueSums} from './moments.mjs';
// Hooks, clip titles and YouTube packaging for every clip in a project: one batched AI request when a key is set,
// local who-did-what titles otherwise. Owner edits (titleEdited, hookEdited, owner-edited metadata) are never replaced.
const textIn=(words,a,b)=>words.filter(w=>w.end>a&&w.start<b).map(w=>w.text).join(' ').replace(/\s+/g,' ').trim();
const hashtag=s=>'#'+String(s||'').replace(/[^\p{L}\p{N}]/gu,'');

/** Local packaging: who-did-what title, short clean description with credit, people-based tags. */
export function localMetadata(clip,job,people,{templates=EDIT_TEMPLATES}={}){
 const base=publicationMetadata(clip,job,{},{templates}),host=people[0]?.name,isShort=(clip.settings?.outputFormat||job.options?.outputFormat||'shorts')!=='video',source=maskProfanity(sourceName(job.title).replace(/[^\p{L}\p{N}\s'&!?.,:-]/gu,'').replace(/\s+/g,' ').trim());
 const lines=[clip.title,host?`${host}${source?` · ${source}`:''}`:source].filter(Boolean);
 if(job.source?.url)lines.push('',`Full stream: ${job.source.url}`,host?`All credit to ${host}.`:'All credit to the streamer.');
 const tags=[...new Set([...people.flatMap(p=>[p.name,`${p.name} clips`]),'stream highlights','funny stream moments',...(base.tags||[]).filter(t=>!/^(?:yeah|like|that|what)$/i.test(t))])].slice(0,15);
 const hashtags=[...new Set([...(host?[hashtag(host)]:[]),...(isShort?['#Shorts']:[])])].slice(0,3);
 const out={...base,title:clip.title,description:[...lines,'',hashtags.join(' ')].join('\n').trim(),tags,categoryId:'24',generatedBy:'local who-did-what'};
 // Template packaging (case, emoji, hashtags, description layout) when the clip's edit template defines it.
 const meta=templateMetadata(clip,job,templates);
 return meta?packageWithTemplate(out,meta,{host:hostName(job,people),people,seed:clip.id||clip.title,context:clip.contextText||job.options?.contextText||'',source:[host,source].filter(Boolean).join(' · '),sourceUrl:job.source?.url||'',isShort}):out;
}
/** YouTube-facing title in the clip's template shape (unchanged without template metadata); `k` varies the emoji per option. */
export const youtubeTitle=(title,clip,job,people=[],{templates=EDIT_TEMPLATES,k=0,max=100}={})=>{const meta=templateMetadata(clip,job,templates);return meta?shapeTitle(title,{...meta,maxLength:Math.min(meta.maxLength,max)},{seed:`${clip.id||clip.title}${k?`:${k}`:''}`,people}):title;};

// The on-screen hook must say who did what. Quote-only or nameless hooks fall back to a shortened title.
const tidy=t=>String(t||'').replace(/\b([Aa]) (?=[aeiouAEIOU])/g,'$1n ').replace(/\s+/g,' ').trim();
const escapeRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),wordRe=w=>new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(w)}(?=$|[^\\p{L}\\p{N}])`,'iu');
function usableHook(hook,people){const h=tidy(hook);if(!h||/^["“'‘]/.test(h)||/["”]$/.test(h)||/^(\S+ ){1,2}reacts( live)?( on stream)?$/i.test(h))return false;const names=people.flatMap(p=>[p.name,p.short]).filter(Boolean);return !names.length||names.some(n=>wordRe(n).test(h));}
function hookFromTitle(title,people){let h=tidy(title);for(const p of people)if(p.short&&p.short!==p.name)h=h.replace(wordRe(p.name),m=>m.replace(new RegExp(escapeRe(p.name),'i'),p.short));h=h.replace(/\s+(on stream|live on stream|at the (amp )?(halloween )?party)$/i,'');const w=h.split(' ');if(w.length<=7)return h;const cut=w.slice(0,7).join(' ');
 // A quote cut short is closed with an ellipsis instead of left hanging (“Is He on a Carbs…”).
 return cut.split('“').length>cut.split('”').length?`${cut.replace(/[\s,.;:!?-]+$/,'')}…”`:cut;}
// Hooks are drawn by the renderer, whose fonts have no emoji glyphs, so emoji never reach them.
export const pickHook=(candidate,title,people)=>{const c=stripEmoji(candidate),t=stripEmoji(title);return usableHook(c,people)?tidy(c):hookFromTitle(t,people);};

// Gen-Z hook voice without AI: the local who-did-what title reworded like a clip-channel caption, keeping its event
// ("Jynxzi Struggles with Terrible Driving" -> "Jynxzi got cooked by the driving"). Null when no pattern fits.
const HYPE_ADJ=/\b(?:insane|wild|crazy|intense|sudden|endless|terrible|epic|huge|massive|hilarious|unexpected)\s+/gi;
const GENZ=[[/^reacts? to (.+)$/i,(n,x)=>`${n} was not ready for ${x}`],[/^(?:is )?(?:shocked|stunned|amazed|speechless) (?:by|at) (.+)$/i,(n,x)=>`${x} had ${n} tweaking`],
 [/^struggles? with (.+)$/i,(n,x)=>`${n} got cooked by ${x}`],[/^roasts? (.+)$/i,(n,x)=>`${n} roasting ${x} fr`],[/^(?:rages?|crashes out|loses it) (?:at|over|about) (.+)$/i,(n,x)=>`${n} crashed out over ${x}`],
 [/^(?:hypes? up|celebrates?|locks? in for) (.+)$/i,(n,x)=>`${n} locked in for ${x}`],[/^finds? (.+)$/i,(n,x)=>`${n} found ${x} lowkey`],[/^wrecks? (.+)$/i,(n,x)=>`${n} took a massive L with ${x}`],[/^(?:secures?|gets?|lands?) (.+)$/i,(n,x)=>`${n} got ${x}, aura`]];
export function genzHook(title,people=[]){
 const t=tidy(stripEmoji(title)),names=people.flatMap(p=>[p.name,p.short]).filter(Boolean).sort((a,b)=>b.length-a.length),name=names.find(n=>new RegExp(`^${escapeRe(n)}\\b`,'i').test(t));if(!name)return null;
 const short=people.find(p=>p.name===name||p.short===name)?.short||name,rest=t.slice(name.length).trim();
 for(const [re,make] of GENZ){const m=rest.match(re);if(!m)continue;let x=m[1].replace(HYPE_ADJ,'').replace(/\s+(?:in (?:GTA ?(?:6|VI)|game)|while .+|on stream)$/i,'').trim();if(!x)return null;
  x=x.split(' ').map(w=>/^(?:GTA|NPC|VI|[A-Z][a-z]+'s)$|^\d/.test(w)||/^[A-Z]{2,}$/.test(w)?w:w.toLowerCase()).join(' ');if(!/^(?:the|a|an|his|her|their|my)\b/i.test(x)&&!/^\d/.test(x)&&!(x.split(' ').length===1&&/[^s]s$/i.test(x)))x=`the ${x}`;
  const out=make(short,x);return out.length<=48?out.charAt(0).toUpperCase()+out.slice(1):null;}
 return null;
}
// Every edit uses the Gen-Z hook voice unless its template opts out with hookVoice 'plain' (also without a template).
const genzVoice=(clip,job,templates)=>(templateMetadata(clip,job,templates)?.hookVoice||'genz')==='genz';

// Title choices for the editor: the current title first, then distinct alternatives, each at most 60 characters.
export const titleOptions=(...list)=>{const seen=new Set();return list.flat().map(t=>tidy(t)).filter(t=>{const key=stripEmoji(t).toLowerCase();return t&&t.length<=60&&!seen.has(key)&&seen.add(key);}).slice(0,3);};
/** Whether a clip's edit asks for meme action labels (its own settings over the project's, template defaults included). */
export const wantsLabels=(clip,job)=>{try{return validateOptions({...job.options,...clip.settings}).actionLabels;}catch{return false;}};
/**
 * No two clips of one project share a clip title or a YouTube title: viewers see the repeat, and the upload log skips
 * an upload whose title is already on the channel. Owner edits keep theirs; any other repeat moves to an unused title
 * option, then a quote from its own transcript, then "(Part 2)".
 */
export function distinctTitles(clips,items,job,{templates=EDIT_TEMPLATES}={}){
 const owned=c=>c.metadata?.generatedBy==='owner edited',titles=new Set(clips.filter(c=>c.titleEdited).map(c=>titleKey(c.title))),youtube=new Set(clips.filter(owned).map(c=>titleKey(c.metadata.title)));
 return clips.map((c,k)=>{
  const {people=[],text=''}=items[k]||{};let next=c;
  if(!c.titleEdited){
   const said=clipQuotes(text).map(q=>`${people[0]?.name||'Streamer'}: “${titleCase(q)}”`),title=distinctTitle(c.title,titles,{options:[...(c.titleOptions||[]).map(stripEmoji),...said],max:60});
   if(title!==c.title){next={...c,title,titleOptions:titleOptions(youtubeTitle(title,c,job,people,{templates,max:60}),c.titleOptions||[])};
    // Local packaging is rebuilt from the new title; an AI YouTube title stands on its own and is only checked below.
    if(next.metadata&&!owned(c)&&/^local/.test(c.metadata.generatedBy||''))next.metadata=localMetadata(next,job,people,{templates});}
   titles.add(titleKey(next.title));}
  if(next.metadata&&!owned(c)){const t=distinctTitle(next.metadata.title,youtube,{options:next.titleOptions,max:100});if(t!==next.metadata.title)next={...next,metadata:{...next.metadata,title:t}};youtube.add(titleKey(t));}
  return next;});
}
export async function titleClips(job,clips,transcript,{folder,env=process.env,fetchImpl,client,onStage,templates=EDIT_TEMPLATES}={}){
 const words=transcript.words||[],stream=streamPeople(job,{folder}),cues=cueSums(words),yt=(t,c,people,k)=>youtubeTitle(t,c,job,people,{templates,k,max:60});
 const items=clips.map((c,index)=>{
  const nearby=textIn(words,c.start-30,c.end+15),people=clipPeople(stream,nearby),text=textIn(words,c.start,c.end);
  const peak=Number.isFinite(c.peakAt)?c.start+c.peakAt:(c.start+c.end)/2,peakLine=textIn(words,peak-4,peak+3);
  const i=words.findIndex(w=>w.end>c.start),j=words.findLastIndex(w=>w.start<c.end),laughs=i>=0&&j>=i?cues.range('laugh',i,j+1):0;
  const local=localTitles(text,{category:c.category,peakText:peakLine,people,counts:{laughs}});
  return {index,people,text,peakLine,local};
 });
 // Local titles first, so every clip has a who-did-what title even if the AI call fails.
 let out=clips.map((c,k)=>{const {local,people}=items[k],title=c.titleEdited?c.title:tidy(local.title),hook=c.hookEdited?c.hook:(genzVoice(c,job,templates)&&genzHook(title,people))||pickHook(local.hook,title,people);const next={...c,title,hook,...(!c.hookEdited&&genzVoice(c,job,templates)?{hookVoice:'genz'}:{}),titleOptions:titleOptions(yt(title,c,people)),titleSource:c.titleEdited?'owner':'local',settings:{...c.settings,...(c.hookEdited?{}:{hookText:hook})}};return {...next,metadata:c.metadata?.generatedBy==='owner edited'?c.metadata:localMetadata(next,job,people,{templates})};});
 let aiTitles={status:'skipped',provider:null,model:null};
 if(!metadataProviders(env).length&&!client)return {clips:distinctTitles(out,items,job,{templates}),aiTitles:{...aiTitles,error:'No AI key set; using local titles'}};
 onStage?.('Writing hooks and titles');
 try{
  const result=await writeClipBatchAI({format:job.options?.outputFormat||'shorts',sourceTitle:sourceName(job.title),contextText:job.options?.contextText||'',sourceUrl:job.source?.url||'',clips:clips.map((c,k)=>{const template=templateMetadata(c,job,templates);return {index:k,category:c.category,duration:c.end-c.start,people:items[k].people,peakLine:items[k].peakLine,transcript:items[k].text,...(template?{template,seed:c.id||k}:{}),...(wantsLabels(c,job)?{labels:true}:{})};})},{env,...(fetchImpl?{fetchImpl}:{}),...(client?{client}:{})});
  out=out.map((c,k)=>{const a=result.clips[k]||{};const title=!c.titleEdited&&a.title?tidy(a.title):c.title,hook=c.hookEdited?c.hook:a.hook||!genzVoice(c,job,templates)?pickHook(a.hook||c.hook,title,items[k].people):genzHook(title,items[k].people)||c.hook;const next={...c,title,hook,...(!c.hookEdited&&genzVoice(c,job,templates)?{hookVoice:'genz'}:{}),titleOptions:titleOptions(yt(title,c,items[k].people),(c.titleEdited&&a.title?[a.title]:[]).map(t=>yt(t,c,items[k].people,1)),(a.altTitles||[]).map((t,n)=>yt(t,c,items[k].people,n+2))),titleSource:c.titleEdited?'owner':a.title?'ai':c.titleSource,settings:{...c.settings,...(c.hookEdited?{}:{hookText:hook})}};
   const people=items[k].people,meta=templateMetadata(c,job,templates),ai=a.metadata&&{...localMetadata(next,job,people,{templates}),...a.metadata,categoryId:'24',generatedBy:`ai:${result.model}`};
   // AI packaging goes through the same template shaping, so case, emoji, length and hashtags hold even if the model ignored them.
   const shaped=ai&&meta?packageWithTemplate(ai,meta,{host:hostName(job,people),people,seed:c.id||c.title,source:[people[0]?.name,sourceName(job.title)].filter(Boolean).join(' · '),sourceUrl:job.source?.url||'',isShort:(c.settings?.outputFormat||job.options?.outputFormat||'shorts')!=='video'}):ai;
   const metadata=c.metadata?.generatedBy==='owner edited'?c.metadata:shaped||localMetadata(next,job,people,{templates});const labels=a.labels&&wantsLabels(c,job)?placeLabels(a.labels,words,c):null;return {...next,metadata,...(labels?{effects:withLabels(c.effects,labels)}:{})};});
  aiTitles={status:'done',provider:result.provider,model:result.model,...(result.partial?{error:`Some clips kept local titles: ${result.error}`}:{})};
 }catch(error){aiTitles={status:'failed',provider:metadataProviders(env)[0]||null,model:null,error:error.message};}
 return {clips:distinctTitles(out,items,job,{templates}),aiTitles};
}
