import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {CACHE} from '../server/config.mjs';import {PostingQueue,quotaReset} from '../server/posting.mjs';import {validateAutopilot} from '../server/autopilot.mjs';

const input={metadata:{title:'A finished edit',description:'Context',tags:[]},settings:{privacy:'private',madeForKids:false},format:'shorts',timeZone:'Asia/Dubai'};
const media={width:1080,height:1920,duration:30,fps:30,audioCodec:'aac',videoCodec:'h264'};
const quotaError=()=>Object.assign(new Error('Your Google project used up today’s free YouTube quota.'),{reason:'quotaExceeded'});
function setup(upload){const root=fs.mkdtempSync(path.join(CACHE,'tmp/upload-now-'));const q=new PostingQueue({root,youtube:{status:()=>({connected:true}),upload}});
 const make=n=>{const f=path.join(root,n+'.mp4');fs.writeFileSync(f,n);return q.create(f,media,{...input,metadata:{...input.metadata,title:n}});};return {root,q,make};}

test('Auto-pilot keeps the upload-right-away choice, off by default',()=>{
 assert.equal(validateAutopilot({}).uploadNow,false);assert.equal(validateAutopilot({uploadNow:true}).uploadNow,true);assert.throws(()=>validateAutopilot({uploadNow:'yes'}),/switch/);});

test('upload right away: every scheduled post is due now, release times stay spread out',()=>{
 const {root,q,make}=setup(async()=>({videoId:'v1',url:'u'}));
 try{const now=Date.parse('2030-01-01T00:00:00Z');const posts=['a','b','c'].map(make);
  const planned=q.schedule(posts.map(p=>p.id),{start:'2030-01-02',times:['10:00','18:00'],offset:'+04:00',daily:true,uploadNow:true,now});
  assert.deepEqual(planned.map(p=>p.autoUpload.at),planned.map(()=>new Date(now).toISOString()));
  assert.equal(new Set(planned.map(p=>p.settings.publishAt)).size,3,'each keeps its own release time');
  assert.equal(q.due(now).length,3);}finally{fs.rmSync(root,{recursive:true,force:true});}});

test('a post that hits the daily YouTube limit waits for the reset instead of failing; the rest of the batch waits too',async()=>{
 let calls=0;const {root,q,make}=setup(async()=>{calls++;if(calls>1)throw quotaError();return {videoId:'v1',url:'u'};});
 try{const now=Date.now();const posts=['a','b','c'].map(make);const day=new Date(now+5*86400000).toISOString().slice(0,10);
  const planned=q.schedule(posts.map(p=>p.id),{start:day,times:['10:00','14:00','18:00'],offset:'+04:00',daily:true,uploadNow:true,now});
  await q.run(planned.map(p=>p.id));
  assert.equal(calls,2,'after the limit is hit, the rest are not tried');
  assert.equal(q.get(planned[0].id).state,'scheduled');
  for(const p of planned.slice(1)){const got=q.get(p.id);assert.equal(got.state,'draft');assert.equal(got.autoUpload.at,quotaReset());assert.match(got.error,/tries again on its own/);}
  assert.equal(q.due(now).length,0,'nothing is retried before the reset');assert.equal(q.due(Date.parse(quotaReset())+1000).length,2);}
 finally{fs.rmSync(root,{recursive:true,force:true});}});

test('a post that would release before the limit resets is flagged instead of waiting',async()=>{
 const {root,q,make}=setup(async()=>{throw quotaError();});
 try{const now=Date.now();const p=make('soon');const release=new Date(now+20*60000);
  q.save({...q.get(p.id),settings:{...q.get(p.id).settings,privacy:'schedule',publishAt:release.toISOString()},autoUpload:{at:new Date(now).toISOString()},state:'draft'});
  if(Date.parse(quotaReset())<release.getTime()+10*60000)return;// the reset happens to fall right before this release: nothing to check
  await q.run([p.id]);assert.equal(q.get(p.id).state,'needs-retry');}finally{fs.rmSync(root,{recursive:true,force:true});}});

test('the quota resets just after midnight Pacific',()=>{
 const at=quotaReset(Date.parse('2030-06-01T12:00:00Z'));assert.equal(at,'2030-06-02T07:05:00.000Z','PDT is UTC-7');
 assert.equal(quotaReset(Date.parse('2030-01-01T12:00:00Z')),'2030-01-02T08:05:00.000Z','PST is UTC-8');});

test('a replacement for a post already on YouTube keeps its release time and is not skipped as a repeat',async()=>{
 const seen=[];const {root,q,make}=setup(async a=>{seen.push(a.allowRepeat);return {videoId:'v'+seen.length,url:'u'};});
 try{const p=make('first');q.save({...q.get(p.id),source:{jobId:'j',clipId:'c'},settings:{privacy:'schedule',publishAt:new Date(Date.now()+86400000).toISOString(),madeForKids:false}});
  await q.run([p.id]);assert.equal(q.get(p.id).videoId,'v1');
  const f=path.join(root,'fixed.mp4');fs.writeFileSync(f,'fixed');const r=q.replacement(p.id,f,media);
  assert.deepEqual(r.replaces,{id:p.id,videoId:'v1'});assert.equal(q.get(p.id).replacedBy,r.id);
  assert.equal(r.settings.publishAt,q.get(p.id).settings.publishAt);assert.equal(r.metadata.title,'first');assert.ok(q.due(Date.now()+1000).some(x=>x.id===r.id),'uploads on its own');
  assert.throws(()=>q.replacement(p.id,f,media),/already has a replacement/);
  await q.run([r.id]);assert.equal(q.get(r.id).state,'scheduled');assert.deepEqual(seen,[false,true]);}
 finally{fs.rmSync(root,{recursive:true,force:true});}});
