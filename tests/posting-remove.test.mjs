import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {randomUUID} from 'node:crypto';
import {PostingQueue} from '../server/posting.mjs';
function setup(){const root=fs.mkdtempSync(path.join(os.tmpdir(),'reclip-remove-'));const q=new PostingQueue({root,youtube:{status:()=>({connected:false})}});
 const add=(extra={},session=false)=>{const id=randomUUID(),dir=path.join(root,id);fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'post.json'),JSON.stringify({id,format:'shorts',metadata:{title:'T'},settings:{privacy:'schedule',madeForKids:false,publishAt:'2030-01-01T00:00:00.000Z'},media:{width:1080,height:1920,duration:30},state:'draft',createdAt:new Date().toISOString(),...extra}));if(session)fs.writeFileSync(path.join(dir,'upload.json'),'{}');return id;};
 return {root,q,add};}
test('an unfinished upload can be removed',()=>{const {root,q,add}=setup();const id=add({state:'needs-retry',error:'fetch failed'},true);assert.equal(q.public(q.get(id)).locked,true);q.remove(id);assert.equal(fs.existsSync(path.join(root,id)),false);});
test('a post already on YouTube can leave the list',()=>{const {root,q,add}=setup();const id=add({state:'scheduled',videoId:'abcdefghijk',url:'https://youtu.be/abcdefghijk'},true);q.remove(id);assert.equal(fs.existsSync(path.join(root,id)),false);});
test('a post uploading right now cannot be removed',()=>{const {q,add}=setup();const id=add({state:'uploading'},true);assert.throws(()=>q.remove(id),/uploading right now/);});
