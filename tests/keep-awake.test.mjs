import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {KeepAwake} from '../server/keep-awake.mjs';
function fake(){const calls=[];const spawnImpl=(cmd,args)=>{const c=new EventEmitter();c.killed=false;c.kill=()=>{c.killed=true;c.emit('exit');};calls.push({cmd,args,c});return c;};return {calls,spawnImpl};}
test('holds caffeinate only while there is background work, on macOS',()=>{
 let busy=true;const {calls,spawnImpl}=fake();const k=new KeepAwake({needed:()=>busy,platform:'darwin',env:{},spawnImpl,log:()=>{}});
 assert.equal(k.check(),true);assert.equal(calls.length,1);assert.equal(calls[0].cmd,'caffeinate');assert.deepEqual(calls[0].args.slice(0,3),['-i','-s','-w']);
 assert.equal(k.check(),true);assert.equal(calls.length,1,'does not start a second one');
 busy=false;assert.equal(k.check(),false);assert.equal(calls[0].c.killed,true);
 busy=true;k.check();assert.equal(calls.length,2,'starts again when work returns');k.stop();assert.equal(calls[1].c.killed,true);
});
test('does nothing off macOS, when turned off, or when the check throws',()=>{
 const {calls,spawnImpl}=fake();
 assert.equal(new KeepAwake({needed:()=>true,platform:'linux',env:{},spawnImpl,log:()=>{}}).check(),false);
 assert.equal(new KeepAwake({needed:()=>true,platform:'darwin',env:{KEEP_AWAKE:'0'},spawnImpl,log:()=>{}}).check(),false);
 assert.equal(new KeepAwake({needed:()=>{throw new Error('x');},platform:'darwin',env:{},spawnImpl,log:()=>{}}).check(),false);
 assert.equal(calls.length,0);
});
test('forgets the process if caffeinate exits on its own',()=>{
 const {calls,spawnImpl}=fake();const k=new KeepAwake({needed:()=>true,platform:'darwin',env:{},spawnImpl,log:()=>{}});k.check();calls[0].c.emit('exit');assert.equal(k.child,null);k.check();assert.equal(calls.length,2);k.stop();
});
