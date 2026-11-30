import {envStatus,AI_KEYS} from './env.mjs';import {JobStore} from './jobs.mjs';import {JobQueue} from './queue.mjs';import {createApp} from './app.mjs';import {followLiveChat,chatRecorders} from './twitch-chat.mjs';import {KeepAwake} from './keep-awake.mjs';import {loadAutopilot} from './autopilot.mjs';
const store=new JobStore();store.recover();const queue=new JobQueue(store),app=createApp({store,queue});const port=Number(process.env.PORT)||5173;
app.locals.automation.recover();
// Live Twitch imports keep recording their chat across restarts (until 24 h after the stream started).
for(const job of store.list())try{followLiveChat(job,{log:console.warn});}catch{}
// Stay awake while anything runs in the background: Auto-pilot, a project processing, or a scheduled upload still to send.
const awake=new KeepAwake({needed:()=>loadAutopilot(store.root).enabled||!!queue.active||store.list().some(j=>['queued','running','exporting'].includes(j.status))||app.locals.posting.list().some(p=>p.autoUpload&&p.state==='draft')});awake.start();
const server=app.listen(port,'127.0.0.1',()=>{console.log(`Reclip: http://localhost:${port}`);
 // Say which AI keys were found, so a key that didn't load is obvious in the terminal.
 const env=envStatus(),found=AI_KEYS.filter(([k])=>env.keys[k]).map(([,n])=>n);console.log(env.file?`Settings: ${env.file} · AI keys: ${found.length?found.join(', '):'none'}`:'Settings: no .env file (AI features off until you add a key)');for(const p of env.problems)console.warn(`Settings: ${p}`);});
function stop(){awake.stop();for(const r of chatRecorders())r.stop();app.locals.posting.stop();app.locals.autopilot?.stop();app.locals.tiktokAuto?.stop();app.locals.references.shutdown();app.locals.automation.shutdown();if(queue.active)queue.active.controller.abort();server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),5000).unref();}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
