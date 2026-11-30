import {spawn} from 'node:child_process';
// Keeps the Mac from sleeping while Reclip has work in the background (Auto-pilot on, a project processing, a scheduled upload
// waiting). Without it, idle sleep cuts downloads and uploads off mid-way ("fetch failed", "no output for 600 seconds").
// macOS only: `caffeinate -i -s -w <pid>` blocks idle sleep (and system sleep on power) and ends by itself if Reclip exits.
// Closing the lid on battery still sleeps the Mac. KEEP_AWAKE=0 in .env turns this off.
export class KeepAwake{
 constructor({needed,platform=process.platform,env=process.env,spawnImpl=spawn,every=60000,log=console.log}={}){Object.assign(this,{needed,platform,env,spawnImpl,every,log});this.child=null;this.timer=null;}
 get supported(){return this.platform==='darwin'&&this.env.KEEP_AWAKE!=='0';}
 check(){let want=false;try{want=this.supported&&!!this.needed?.();}catch{want=false;}if(want&&!this.child)this.hold();else if(!want&&this.child)this.release();return !!this.child;}
 hold(){try{const child=this.spawnImpl('caffeinate',['-i','-s','-w',String(process.pid)],{stdio:'ignore'});child.on?.('error',()=>{if(this.child===child)this.child=null;});child.on?.('exit',()=>{if(this.child===child)this.child=null;});this.child=child;this.log('Keeping this Mac awake while Reclip works in the background');}catch{this.child=null;}}
 release(){const c=this.child;this.child=null;try{c?.kill();}catch{}this.log('Background work done: this Mac may sleep again');}
 start(){if(this.timer)return;this.check();this.timer=setInterval(()=>this.check(),this.every);this.timer.unref?.();}
 stop(){if(this.timer)clearInterval(this.timer);this.timer=null;if(this.child)this.release();}
}
