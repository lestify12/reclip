// Auto-pilot titles: every clip gets a title drawn from what is said in it, and no two clips of one project share a
// title (the upload log skips a repeat title as "already posted"). Built from the Caedrel project where a malformed AI
// reply left six clips on "Caedrel Loses It" / "Caedrel Reacts Live on Stream".
process.env.RELEASE_TIME_ZONE='Asia/Manila';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {titleClips,distinctTitles} from '../server/titles.mjs';import {writeClipBatchAI,askAI} from '../server/metadata-ai.mjs';
import {localTitles,clipQuotes} from '../server/selection.mjs';import {distinctTitle,titleKey} from '../server/upload-log.mjs';
import {autoPostJob,validateAutopost} from '../server/autopost.mjs';import {PostingQueue} from '../server/posting.mjs';import {z} from 'zod';

const EMOJI=/\p{Extended_Pictographic}/u;
const reply=(clips,model='gemini-3.8-flash')=>({ok:true,status:200,json:async()=>({model,choices:[{message:{content:JSON.stringify({clips})}}]})});
const asked=init=>[...JSON.parse(init.body).messages[1].content.matchAll(/Clip (\d+) \(/g)].map(m=>+m[1]);
const people=[{name:'Caedrel',short:'Caedrel',evidence:'host (channel)'}];
const good=index=>({index,hook:`Caedrel ranks song number ${index}`,title:`Caedrel Ranks Song Number ${index}`,youtubeTitle:`Caedrel Ranks Song Number ${index} On Stream`,description:'d',hashtags:[],tags:[]});
const batch=n=>Array.from({length:n},(_,index)=>({index,people,transcript:'97 was the best year'}));

test('a malformed AI reply is retried, so a whole chunk does not fall back to generic local titles',async()=>{
 const calls=[];const fetchImpl=async(url,init)=>{const idx=asked(init);calls.push(idx);return calls.length===1?reply(idx.map(index=>({index,title:'x'}))):reply(idx.map(good));};
 const out=await writeClipBatchAI({clips:batch(8)},{env:{GEMINI_API_KEY:'k',GEMINI_MODEL:'m',GEMINI_FALLBACK_MODELS:''},fetchImpl});
 assert.equal(out.clips.filter(c=>c.title).length,8,'every clip ends up with an AI title');assert.equal(out.partial,false);
 assert.deepEqual(calls[0],[0,1,2,3,4,5],'first chunk of 6 came back malformed');assert.ok(calls.length>=3,'its clips were asked again');
});

test('one bad entry drops only that clip, which is asked again; string indexes like "Clip 2" are read',async()=>{
 const calls=[];const fetchImpl=async(url,init)=>{const idx=asked(init);calls.push(idx);return reply(idx.map(i=>calls.length===1&&i===1?{index:i,title:'no hook'}:{...good(i),index:`Clip ${i}`}));};
 const out=await writeClipBatchAI({clips:batch(3)},{env:{GEMINI_API_KEY:'k',GEMINI_MODEL:'m',GEMINI_FALLBACK_MODELS:''},fetchImpl});
 assert.deepEqual(out.clips.map(c=>c.title),['Caedrel Ranks Song Number 0','Caedrel Ranks Song Number 1','Caedrel Ranks Song Number 2']);
 assert.deepEqual(calls,[[0,1,2],[1]],'only the bad clip is asked again');
});

test('a bad-shaped reply falls over to the next model and provider instead of failing',async()=>{
 const urls=[],answer=content=>({ok:true,status:200,json:async()=>({model:'m',choices:[{message:{content}}]})});
 const fetchImpl=async url=>{urls.push(url);return answer(/groq/.test(url)?'{"ok":1}':'not json');};
 const r=await askAI({schema:z.object({ok:z.number()}),system:'s',user:'u'},{env:{GEMINI_API_KEY:'k',GEMINI_MODEL:'a',GEMINI_FALLBACK_MODELS:'b',GROQ_API_KEY:'k'},fetchImpl});
 assert.equal(r.provider,'groq');assert.equal(urls.filter(u=>/googleapis/.test(u)).length,2,'both Gemini models tried first');
});

test('local titles quote what is said instead of "Reacts Live On Stream"',()=>{
 const {title}=localTitles('Honestly, 1997 was the strongest year for music',{people});
 assert.equal(title,'Caedrel: “1997 Was the Strongest Year for Music”');
 assert.deepEqual(clipQuotes('No no no. Yeah okay so what. Everlong beats Iris every time.'),['Everlong beats Iris every time']);
 assert.equal(localTitles('uh yeah okay',{people}).title,'Caedrel Reacts Live on Stream','no quote worth using: the old fallback');
});

test('distinctTitle: free title kept, else an unused option, else "(Part n)" before the trailing emoji, within the limit',()=>{
 const taken=new Set(['Caedrel Loses It','caedrel loses it part 2'].map(titleKey));
 assert.equal(distinctTitle('Fresh Title',taken),'Fresh Title');
 assert.equal(distinctTitle('Caedrel Loses It 😂😭',taken),'Caedrel Loses It (Part 3) 😂😭','emoji and case do not make a title distinct');
 assert.equal(distinctTitle('CAEDREL LOSES IT!',taken,{options:['Caedrel Loses It 🔥','Caedrel Rates 97 Songs']}),'Caedrel Rates 97 Songs');
 const long=distinctTitle(`${'Word '.repeat(20)}End`,new Set([titleKey(`${'Word '.repeat(20)}End`)]),{max:60});assert.ok(long.length<=60&&/\(Part 2\)$/.test(long),long);
});

const words=text=>{let t=0;return text.split(' ').map(w=>({text:w,start:t,end:(t+=.4)-.05}));};

test('titleClips: two clips of one project never share a clip title or YouTube title, owner edits keep theirs, hooks have no emoji',async()=>{
 // Clip 0 and 1 both say "oh my god" at the peak (local title "Caedrel Loses It"); clip 2 is owner-titled the same.
 const text='oh my god oh my god. Runaway is Kanye best song of all time. oh my god oh my god. Everlong beats Iris every single time. filler words here now.';
 const transcript={duration:60,words:words(text)};const w=transcript.words,at=s=>w.find(x=>x.text===s).start;
 const job={title:'Caedrel stream',host:{name:'Caedrel'},sourceInfo:{channel:'Caedrel'},options:{outputFormat:'shorts'}};
 const clip=(id,start,end,extra={})=>({id,start,end,peakAt:0.5,category:'highlight',score:80,kept:true,settings:{},title:'raw',...extra});
 const clips=[clip('a',0,at('oh')+1.5),clip('b',at('Everlong')-4.6,w.at(-1).end),clip('c',0,5,{title:'Caedrel Loses It',titleEdited:true,metadata:{title:'Caedrel Loses It',generatedBy:'owner edited',description:'',tags:[]}})];
 const out=(await titleClips(job,clips,transcript,{env:{}})).clips;
 assert.equal(out[2].title,'Caedrel Loses It');assert.equal(out[2].metadata.title,'Caedrel Loses It');
 assert.equal(out[1].title,'Caedrel: “Everlong Beats Iris Every Single Time”','a repeat moves to a quote from its own transcript');assert.equal(out[0].title,'Caedrel Loses It (Part 2)','with nothing quotable, a part number');
 assert.equal(new Set(out.map(c=>titleKey(c.title))).size,3,JSON.stringify(out.map(c=>c.title)));
 assert.equal(new Set(out.map(c=>titleKey(c.metadata.title))).size,3,JSON.stringify(out.map(c=>c.metadata.title)));
 assert.ok(out.every(c=>!EMOJI.test(c.hook)&&!EMOJI.test(c.settings.hookText||'')));
 // AI titles that repeat each other are told apart too (the YouTube title keeps the AI's wording, made unique).
 const same=[{...good(0),title:'Caedrel Picks the Best Song',youtubeTitle:'Caedrel Picks the Best Song Ever 🔥',altTitles:['Caedrel Names Kanye’s Best Song']},{...good(1),title:'Caedrel Picks the Best Song',youtubeTitle:'Caedrel Picks the Best Song Ever 😭'}];
 const ai=(await titleClips(job,clips.slice(0,2),transcript,{env:{GEMINI_API_KEY:'k'},fetchImpl:async()=>reply(same)})).clips;
 assert.notEqual(titleKey(ai[0].title),titleKey(ai[1].title));assert.notEqual(titleKey(ai[0].metadata.title),titleKey(ai[1].metadata.title));
 assert.equal(ai[0].title,'Caedrel Picks the Best Song','the first keeps the AI title');
});

test('distinctTitles leaves already-distinct projects untouched',()=>{
 const clips=[{title:'Caedrel Ranks 97 Songs',metadata:{title:'A',generatedBy:'ai:x'}},{title:'Caedrel Picks Runaway',metadata:{title:'B',generatedBy:'ai:x'}}];
 assert.deepEqual(distinctTitles(clips,[{},{}],{}),clips);
});

test('auto-post: no two posts of a project share a YouTube title, and titles already on the channel are avoided',async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.cache','tmp','dt-')),jobDir=path.join(root,'job'),exports=path.join(jobDir,'exports');fs.mkdirSync(exports,{recursive:true});
 const meta=title=>({title,description:'d',tags:[],categoryId:'24'});
 const clips=[{id:'a',score:90,title:'Caedrel Reacts Live on Stream',metadata:meta('Caedrel Reacts Live on Stream 😭🔥'),titleOptions:['Caedrel Reacts Live on Stream 😭🔥']},
  {id:'b',score:80,title:'Caedrel Reacts Live on Stream',metadata:meta('Caedrel Reacts Live on Stream 🔥😂'),titleOptions:['Caedrel Reacts Live on Stream 🔥😂','Caedrel Calls 97 the Best Year 🔥😂']},
  {id:'c',score:70,title:'Caedrel Loses It',metadata:meta('Caedrel Loses It 😂😭')}].map(c=>({...c,start:0,end:30}));
 const exp=clips.map(c=>({clipId:c.id,filename:`${c.id}.mp4`,checks:[]}));for(const e of exp)fs.writeFileSync(path.join(exports,e.filename),'x');
 let job={id:'00000000-0000-4000-8000-0000000000aa',status:'complete',title:'Caedrel',host:{name:'Caedrel'},options:{},clips,exports:exp};
 const posting=new PostingQueue({root:path.join(root,'posting'),youtube:{status:()=>({connected:false})}}),store={folder:()=>jobDir,update:(id,patch)=>(job={...job,...patch})};
 const youtube={status:()=>({connected:false}),uploadLog:{list:()=>[{title:'Caedrel Loses It'}]}};
 await autoPostJob(job,{store,posting,youtube,settings:{...validateAutopost({enabled:true,postNow:0,titleStyle:'standard'}),maxScheduled:9},probeFile:async()=>({width:1080,height:1920,duration:40}),now:Date.parse('2026-11-20T02:00:00Z')});
 const titles=Object.fromEntries(posting.list().map(p=>[p.source.clipId,p.metadata.title]));
 assert.equal(titles.a,'Caedrel Reacts Live on Stream 😭🔥');assert.equal(titles.b,'Caedrel Calls 97 the Best Year 🔥😂','an unused title option first');
 assert.equal(titles.c,'Caedrel Loses It (Part 2) 😂😭','a title already on the channel is not reused');
 fs.rmSync(root,{recursive:true,force:true});
});
