// Tests for the extension and the helper. Everything runs against stand-ins: a fake Discord on a
// private named pipe, a fake game page and a fake browser. A real Discord app is never contacted.
//   node --test test/
// The helper tests need a built helper (helper/build.ps1) and Windows named pipes; elsewhere they are skipped.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import vm from 'node:vm';
import {spawn} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),ext=path.join(root,'extension');
const exe=path.join(root,'helper/bin/scpll-discord-helper.exe');
const {plainName,buildActivity,cleanSnapshot,pickSnapshot,validClientId,DEFAULT_SETTINGS,STATES}=await import(pathToFileURL(path.join(ext,'presence.js')));
const {CONFIG}=await import(pathToFileURL(path.join(ext,'config.js')));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(check,label,ms=9000){const end=Date.now()+ms;for(;;){const v=await check();if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(25);}}
const ID='123456789012345678',UUID='0f0e0d0c-0b0a-4908-8706-050403020100',RELAYED='6b092941-f128-4c54-b222-c65c24f7a80c';
const SITE_HOST=new URL(CONFIG.site).host;
const cleanup=[];after(async()=>{for(const f of cleanup.reverse())try{await f();}catch{}});

// ---------- Stand-in Discord (same pipe protocol as the desktop app) ----------
let pipes=0;const pipeBase=()=>`\\\\.\\pipe\\scpll-test-${process.pid}-${++pipes}-`;
const frame=(op,value)=>{const body=Buffer.from(JSON.stringify(value)),head=Buffer.alloc(8);head.writeInt32LE(op,0);head.writeInt32LE(body.length,4);return Buffer.concat([head,body]);};
function fakeDiscord(base){
 const state={mode:'ok',handshakes:[],activities:[],pongs:0,sockets:new Set(),closed:0};
 const server=net.createServer(socket=>{
  state.sockets.add(socket);socket.on('close',()=>{state.sockets.delete(socket);state.closed++;});socket.on('error',()=>{});
  let buffer=Buffer.alloc(0);
  socket.on('data',data=>{buffer=Buffer.concat([buffer,data]);
   while(buffer.length>=8){const op=buffer.readInt32LE(0),size=buffer.readInt32LE(4);if(buffer.length<8+size)break;const body=JSON.parse(buffer.subarray(8,8+size).toString());buffer=buffer.subarray(8+size);
    if(op===0){state.handshakes.push(body);if(state.mode==='reject'){socket.write(frame(2,{code:4000,message:'Invalid Client ID'}));socket.end();}else socket.write(frame(1,{cmd:'DISPATCH',evt:'READY',data:{v:1,user:{id:'1',username:'tester',global_name:'Test User'}},nonce:null}));}
    else if(op===1&&body.cmd==='SET_ACTIVITY'){state.activities.push(body.args);socket.write(frame(1,state.mode==='error'?{cmd:'SET_ACTIVITY',evt:'ERROR',data:{code:4000,message:'child "details" fails'},nonce:body.nonce}:{cmd:'SET_ACTIVITY',evt:null,data:body.args.activity,nonce:body.nonce}));}
    else if(op===4)state.pongs++;
   }});
 });
 const api={state,ping(){for(const s of state.sockets)s.write(frame(3,{t:1}));},kick(){for(const s of state.sockets)s.destroy();},stop:()=>new Promise(r=>{for(const s of state.sockets)s.destroy();server.close(()=>r());})};
 cleanup.push(api.stop);
 return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(base+'0',()=>resolve(api));});
}
// ---------- The real helper, spoken to the way the browser does ----------
function startHelper(base){
 const child=spawn(exe,[],{env:{...process.env,SCPLL_DISCORD_IPC:base},stdio:['pipe','pipe','inherit'],windowsHide:true});
 cleanup.push(()=>child.kill());
 let buffer=Buffer.alloc(0);const queue=[],waiting=[],listeners=[];
 child.stdout.on('data',data=>{buffer=Buffer.concat([buffer,data]);
  while(buffer.length>=4){const size=buffer.readUInt32LE(0);if(buffer.length<4+size)break;const message=JSON.parse(buffer.subarray(4,4+size).toString());buffer=buffer.subarray(4+size);
   for(const f of listeners)f(message);const w=waiting.shift();if(w)w(message);else queue.push(message);}});
 const raw=bytes=>child.stdin.write(bytes);
 const send=value=>{const body=Buffer.from(JSON.stringify(value)),head=Buffer.alloc(4);head.writeUInt32LE(body.length);raw(Buffer.concat([head,body]));};
 const next=(ms=9000)=>queue.length?Promise.resolve(queue.shift()):new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('The helper did not answer')),ms);waiting.push(m=>{clearTimeout(t);resolve(m);});});
 const exited=new Promise(resolve=>child.once('exit',code=>resolve(code)));
 return {child,raw,send,next,ask:value=>{send(value);return next();},exited,onMessage:f=>listeners.push(f),queued:()=>queue.length};
}
const helperReady=existsSync(exe)&&process.platform==='win32';
const needsHelper={skip:helperReady?false:'needs the built helper on Windows (helper/build.ps1)'};

// ---------- Status rules ----------
test('server names become plain text',()=>{
 assert.equal(plainName('<color=#70AD47><b>[EU]</b></color> <color=#F2F2F2><b>SCP: Legacy Lab</b></color> <color=#FF0000><b>| Server #1</b></color>'),'[EU] SCP: Legacy Lab | Server #1');
 assert.equal(plainName('  A\u0000B​‮C\n\tD  '),'A B C D');
 assert.equal([...plainName('\u{1F600}'.repeat(200))].length,96);assert(plainName('x'.repeat(200)).endsWith('…'));
 assert.equal(plainName(null),'');assert.equal(plainName(42),'42');
 assert(validClientId(ID));for(const bad of ['','123','12345678901234567a','123456789012345678901',123456789012345678n,null])assert(!validClientId(bad));
});
test('what Discord is asked to show, stage by stage',()=>{
 const on={...DEFAULT_SETTINGS},since=1731700000000,button=[{label:CONFIG.buttonLabel,url:CONFIG.site+'/'}];
 assert.deepEqual(buildActivity({stage:'menu',since},on,CONFIG),{state:'Main Menu',assets:{large_image:'logo_full'},instance:true,timestamps:{start:since},buttons:button});
 const server={id:UUID,name:'<color=red>Dev</color> Server',players:0,max:30};
 const lobby=buildActivity({stage:'lobby',address:'devs.example.net',since,server},on,CONFIG);
 assert.deepEqual(lobby,{details:'Dev Server',state:'Waiting for match...',assets:{large_image:'logo_full',small_image:'hourglass'},instance:true,timestamps:{start:since},buttons:button,party:{id:lobby.party.id,size:[1,30]}},'the player is on the server, so never 0');
 assert.match(lobby.party.id,/^scpll-[0-9a-f]{8}$/);
 const round=buildActivity({stage:'round',address:'devs.example.net',since,server},on,CONFIG);
 assert.equal(round.state,'In a round');assert.equal(round.assets.small_image,undefined,'the hourglass is only for the lobby');
 assert.equal(buildActivity({stage:'summary',address:'x',since,server},on,CONFIG).state,STATES.summary);
 assert.deepEqual(buildActivity({stage:'round',since,server:{...server,players:99,max:30}},on,CONFIG).party.size,[30,30]);
 // Same server, same party for friends; different servers differ.
 assert.equal(round.party.id,lobby.party.id);
 assert.notEqual(round.party.id,buildActivity({stage:'round',since,server:{...server,id:'LOCAL'}},on,CONFIG).party.id);
 // Privacy switches.
 const hidden=buildActivity({stage:'round',since,server},{...on,showServer:false},CONFIG);
 assert.equal(hidden.details,undefined);assert.equal(hidden.party,undefined);assert(!JSON.stringify(hidden).includes('Dev'));
 assert.equal(buildActivity({stage:'round',since,server},{...on,showPlayers:false},CONFIG).party,undefined);
 assert.equal(buildActivity({stage:'round',since,server},{...on,showButton:false},CONFIG).buttons,undefined);
 assert.equal(buildActivity({stage:'round',since,server},{...on,enabled:false},CONFIG),null);assert.equal(buildActivity(null,on,CONFIG),null);
 // A server that is not on the public list stays anonymous: no name, no party, no address anywhere.
 const direct=buildActivity({stage:'round',address:'203.0.113.5:7777',since,server:null},on,CONFIG);
 assert.deepEqual(Object.keys(direct).sort(),['assets','buttons','instance','state','timestamps']);assert(!JSON.stringify(direct).includes('203.0.113.5'));
 assert.equal(buildActivity({stage:'round',since,server:{...server,name:'<b></b>'}},on,CONFIG).details,undefined,'a name with no visible text is not shown');
 // Nothing ever says which class you are or whether you are alive.
 for(const stage of ['menu','lobby','round','summary'])assert(!/class|spectat|dead|alive|scp-\d/i.test(JSON.stringify(buildActivity({stage,since,server},on,CONFIG))));
});
test('reports from the page are bounded and typed',()=>{
 assert.equal(cleanSnapshot(null),null);assert.equal(cleanSnapshot('x'),null);
 const s=cleanSnapshot({stage:'round',address:{},since:'now',server:{id:7,name:'N'.repeat(999),players:-5,max:1e9,extra:'x'},extra:'x'});
 assert.deepEqual(s,{stage:'round',address:'',since:0,server:{id:'',name:'N'.repeat(300),players:0,max:1000}});
 assert.deepEqual(cleanSnapshot({stage:'party',address:'a.example',server:{name:'x'}}),{stage:'menu',address:'',since:0,server:null},'an unknown stage counts as the menu');
 const menu={snapshot:{stage:'menu'},at:9},old={snapshot:{stage:'round',n:1},at:1},recent={snapshot:{stage:'lobby',n:2},at:5};
 assert.equal(pickSnapshot([menu,old,recent]).n,2,'a tab on a server wins over a newer menu tab');assert.equal(pickSnapshot([{snapshot:null,at:1}]),null);
});

// ---------- The page script against a stand-in game page ----------
function fakePage(){
 const page={hud:{hidden:true,classes:[]},banner:{hidden:true,classes:[]},lastServer:null,servers:[],clock:1731700000000,posted:[],fetches:[],storageReads:[],ports:0,ticks:[],later:[],disconnect:null,extensionAlive:true};
 const element=part=>({get hidden(){return part.hidden;},classList:{contains:c=>part.classes.includes(c)}});
 const elements={hud:element(page.hud),'round-banner':element(page.banner)};
 const forbidden=name=>new Proxy({}, {get(){throw Error(name+' must not be read');}});
 const sandbox={document:{getElementById:id=>page.noElements?null:elements[id]||null,cookie:undefined},location:{host:SITE_HOST},
  localStorage:{getItem:key=>{page.storageReads.push(key);return key==='site02.last-server'?page.lastServer:'secret';}},sessionStorage:forbidden('sessionStorage'),
  fetch:async(url,options)=>{page.fetches.push({url,options});return {ok:true,json:async()=>page.servers};},AbortSignal:{timeout:()=>undefined},URL,
  chrome:{runtime:{get id(){return page.extensionAlive?'ext':undefined;},connect:({name})=>{if(!page.extensionAlive)throw Error('Extension context invalidated.');page.ports++;assert.equal(name,'presence');return {postMessage:m=>page.posted.push(JSON.parse(JSON.stringify(m))),onDisconnect:{addListener:f=>page.disconnect=f}};}}},
  setInterval:f=>{page.ticks.push(f);return 1;},setTimeout:f=>{page.later.push(f);return 1;},Date:{now:()=>page.clock}};
 Object.defineProperty(sandbox.document,'cookie',{get(){throw Error('cookies must not be read');}});
 sandbox.window=sandbox;sandbox.top=sandbox;
 vm.runInNewContext(readFileSync(path.join(ext,'content.js'),'utf8'),sandbox);
 page.tick=async(ms=3000)=>{page.clock+=ms;for(const f of page.ticks)f();await sleep(5);};
 page.last=()=>page.posted.at(-1);
 return page;
}
// The same shape as the website's public /api/servers list.
const LIST=[
 {id:'LOCAL',name:'<color=#70AD47><b>[EU]</b></color> <color=#F2F2F2><b>SCP: Legacy Lab</b></color>',url:'https://'+SITE_HOST,players:3,maxPlayers:30,official:true},
 {id:UUID,name:'<color=#ff9900><b>Development Test Server</b></color>',url:'https://devs.example.net',players:7,maxPlayers:20},
 {id:RELAYED,name:'Community Test',url:'http://198.51.100.12:5900',players:1,maxPlayers:25,relay:true,transport:'secure-relay',connection:'webrtc'}
];
test('the page script reports menu, lobby, round and round end, and finds the listed server',async()=>{
 const page=fakePage(),t0=page.clock;
 assert.deepEqual(page.posted,[{stage:'menu',address:'',since:t0,server:null}],'reports the menu as soon as it loads');
 await page.tick();await page.tick();assert.equal(page.posted.length,1,'nothing new to say, nothing sent');assert.equal(page.fetches.length,0,'the server list is only fetched while on a server');
 // Join the official server's lobby.
 page.servers=LIST;page.hud.hidden=false;page.hud.classes=['waiting'];page.banner.hidden=false;page.banner.classes=['waiting-screen'];page.lastServer=SITE_HOST;
 await page.tick();
 assert.deepEqual(page.fetches.map(f=>[f.url,f.options.credentials,f.options.cache]),[['/api/servers','omit','no-store']],'public server list, without cookies');
 assert.deepEqual(page.last(),{stage:'lobby',address:SITE_HOST,since:page.clock,server:{id:'LOCAL',name:LIST[0].name,players:3,max:30}});
 const joined=page.last().since;assert(joined>t0,'the timer restarts when a server is joined');
 // The round starts: the timer restarts, like the desktop game does when you spawn.
 page.hud.classes=[];page.banner.hidden=true;page.banner.classes=[];await page.tick();
 assert.equal(page.last().stage,'round');const started=page.last().since;assert(started>joined);
 // The round-end screen keeps the round's timer.
 page.banner.hidden=false;page.banner.classes=['round-summary'];await page.tick();
 assert.equal(page.last().stage,'summary');assert.equal(page.last().since,started);
 // The next round's lobby restarts it.
 page.hud.classes=['waiting'];page.banner.classes=['waiting-screen'];await page.tick();assert.equal(page.last().stage,'lobby');assert(page.last().since>started);
 // The list is refreshed every 30 seconds, not on every check.
 const before=page.fetches.length;await page.tick();await page.tick();assert.equal(page.fetches.length,before);
 for(let i=0;i<10;i++)await page.tick();assert(page.fetches.length>before&&page.fetches.length<=before+2);
 // Other ways a server is addressed.
 page.lastServer='devs.example.net';await page.tick();assert.equal(page.last().server.id,UUID);
 page.lastServer='198.51.100.12:5900';await page.tick();assert.equal(page.last().server.name,'Community Test','matched by the address in its listing');
 page.lastServer=SITE_HOST+'/relay/'+RELAYED;await page.tick();assert.equal(page.last().server.name,'Community Test','a relayed server is matched by its id');
 page.lastServer='203.0.113.5:7777';await page.tick();assert.equal(page.last().server,null,'an unlisted server has no name');
 page.lastServer=null;await page.tick();assert.equal(page.last().address,SITE_HOST,'no saved address means this website');
 // Back to the menu.
 page.hud.hidden=true;await page.tick();assert.deepEqual({...page.last(),since:0},{stage:'menu',address:'',since:0,server:null});
 // A heartbeat repeats the report even when nothing changed, so the extension knows the tab is alive.
 const count=page.posted.length;await page.tick(16000);assert.equal(page.posted.length,count+1);
 assert.deepEqual([...new Set(page.storageReads)],['site02.last-server'],'reads exactly one saved value; sign-in data, cookies and session storage are never touched');
});
test('the page script survives the extension restarting or being removed',async()=>{
 const page=fakePage();
 page.disconnect();assert.equal(page.later.length,1,'reconnects after a short wait');page.later.shift()();
 assert.equal(page.ports,2);assert.equal(page.posted.length,2,'and reports again straight away');
 page.extensionAlive=false;page.disconnect();await page.tick();assert.equal(page.later.length,0,'a removed extension is not retried');assert.equal(page.posted.length,2);
 // A future version of the page without the expected elements is treated as the menu, without errors.
 const changed=fakePage();changed.noElements=true;changed.lastServer='devs.example.net';await changed.tick();await changed.tick(16000);
 assert.equal(changed.last().stage,'menu');assert.equal(changed.fetches.length,0);
});

// ---------- The real helper against the stand-in Discord ----------
test('helper: shows a cleaned status, answers pings, recovers when Discord restarts',needsHelper,async()=>{
 const base=pipeBase(),discord=await fakeDiscord(base),helper=startHelper(base),start=Date.now();
 const sent={details:'D'.repeat(300),state:'In a\u0000 round\u0007',evil:'drop me',type:5,instance:true,timestamps:{start,end:'soon'},
  assets:{large_image:'http://insecure.example/x.png',small_image:'hourglass',large_text:'Game',small_text:'x'},party:{id:'p1',size:[0,30]},
  buttons:[{label:'Bad',url:'javascript:alert(1)'},{label:'Site',url:'https://example.com/'},{label:'Third',url:'https://a.example/'},{label:'Fourth',url:'https://b.example/'}]};
 let status=await helper.ask({type:'activity',clientId:ID,activity:sent});
 assert.deepEqual(status,{type:'status',discord:'connected',showing:true,user:'Test User'});
 assert.deepEqual(discord.state.handshakes,[{v:1,client_id:ID}]);
 assert.equal(discord.state.activities[0].pid,helper.child.pid);
 assert.deepEqual(discord.state.activities[0].activity,{details:'D'.repeat(128),state:'In a round',instance:true,timestamps:{start},assets:{small_image:'hourglass',large_text:'Game'},buttons:[{label:'Site',url:'https://example.com/'},{label:'Third',url:'https://a.example/'}]},
  'only known fields, cut to Discord’s limits; no http image, no javascript link, no invalid party');
 status=await helper.ask({type:'activity',clientId:ID,activity:{details:'\u{1F600}'.repeat(200),instance:'yes',party:{id:'srv',size:[3,30]},assets:{large_image:'https://'+SITE_HOST+'/app/icon-legacy-512.png'}}});
 const second=discord.state.activities[1].activity;assert.equal([...second.details].length,128,'cut by characters, not bytes');assert.deepEqual(second.party,{id:'srv',size:[3,30]});assert.equal(second.assets.large_image,'https://'+SITE_HOST+'/app/icon-legacy-512.png');assert.equal(second.instance,undefined);
 // Things that are not requests are ignored without a reply.
 for(const junk of ['not json','[]','{"type":"shutdown"}','{"type":5}']){const body=Buffer.from(junk),head=Buffer.alloc(4);head.writeUInt32LE(body.length);helper.raw(Buffer.concat([head,body]));}
 discord.ping();await sleep(150);
 status=await helper.ask({type:'ping'});assert.deepEqual(status,{type:'status',discord:'connected',showing:true,user:'Test User'});assert.equal(helper.queued(),0);
 await until(()=>discord.state.pongs===1,'pong');
 // Discord is closed and started again: the next check shows the status again.
 discord.kick();await sleep(150);
 status=await helper.ask({type:'ping'});assert.equal(status.showing,true);assert.equal(discord.state.handshakes.length,2);assert.deepEqual(discord.state.activities.at(-1).activity,second);
 // Discord refusing a status is reported, and the connection stays.
 discord.state.mode='error';status=await helper.ask({type:'activity',clientId:ID,activity:{details:'Anything'}});
 assert.equal(status.discord,'connected');assert.equal(status.showing,false);assert.match(status.error,/rejected the status: child "details" fails/);
 discord.state.mode='ok';
 // A different application ID reconnects under that ID.
 status=await helper.ask({type:'activity',clientId:'999999999999999999',activity:{details:'Other app'}});assert.equal(status.showing,true);assert.equal(discord.state.handshakes.at(-1).client_id,'999999999999999999');
 // Clearing: Discord is told, then the connection is closed.
 const closed=discord.state.closed;status=await helper.ask({type:'activity',clientId:ID,activity:null});
 assert.deepEqual(status,{type:'status',discord:'unavailable',showing:false});assert.equal(discord.state.activities.at(-1).activity,null);await until(()=>discord.state.closed>closed,'pipe closed');
 status=await helper.ask({type:'ping'});assert.deepEqual(status,{type:'status',discord:'unavailable',showing:false},'nothing to show: Discord is left alone');
 // The browser closing the connection ends the helper.
 helper.child.stdin.end();assert.equal(await helper.exited,0);
});
test('helper: Discord missing, started later, refusing; bad requests',needsHelper,async()=>{
 const base=pipeBase(),helper=startHelper(base);
 let status=await helper.ask({type:'activity',clientId:ID,activity:{state:'Main Menu'}});
 assert.equal(status.discord,'unavailable');assert.equal(status.showing,false);assert.match(status.error,/Discord is not running/);
 const discord=await fakeDiscord(base);
 status=await helper.ask({type:'ping'});assert.deepEqual(status,{type:'status',discord:'connected',showing:true,user:'Test User'},'shown as soon as Discord is running');
 assert.equal(discord.state.activities[0].activity.state,'Main Menu');
 for(const clientId of ['','abc','1234','12345678901234567890123',123]){const n=discord.state.handshakes.length;status=await helper.ask({type:'activity',clientId,activity:{details:'x y'}});assert.match(status.error,/application ID is not valid/);assert.equal(discord.state.handshakes.length,n);}
 // Discord restarted between two statuses: the helper notices on the next one and reconnects by itself.
 discord.kick();await sleep(150);const handshakes=discord.state.handshakes.length;
 status=await helper.ask({type:'activity',clientId:ID,activity:{state:'Back again'}});
 assert.equal(status.showing,true);assert.equal(discord.state.handshakes.length,handshakes+1);assert.equal(discord.state.activities.at(-1).activity.state,'Back again');
 // Discord not accepting the application ID is reported with Discord's own reason.
 discord.state.mode='reject';discord.kick();await sleep(150);
 status=await helper.ask({type:'activity',clientId:ID,activity:{state:'Main Menu'}});
 assert.equal(status.discord,'unavailable');assert.equal(status.showing,false);assert.match(status.error,/refused the connection: Invalid Client ID/);
 // A length larger than the helper accepts ends it instead of allocating.
 const head=Buffer.alloc(4);head.writeUInt32LE(70000);helper.raw(head);assert.equal(await helper.exited,0);
 await until(()=>discord.state.sockets.size===0,'pipe released');
});

// ---------- The extension's background script in a stand-in browser, with the real helper ----------
let loads=0;
async function fakeBrowser({base,stored={},helperInstalled=true}){
 const listeners={connect:[],message:[],storage:[]},store={...stored},helpers=[];
 const chrome={runtime:{id:'ckioegjgceepppndcpginpdggakaoiok',lastError:undefined,onConnect:{addListener:f=>listeners.connect.push(f)},onMessage:{addListener:f=>listeners.message.push(f)},
   connectNative(name){
    assert.equal(name,CONFIG.hostName);
    if(!helperInstalled){let gone;setTimeout(()=>{chrome.runtime.lastError={message:'Specified native messaging host not found.'};gone?.();chrome.runtime.lastError=undefined;},10);helpers.push(null);return {postMessage(){},disconnect(){},onMessage:{addListener(){}},onDisconnect:{addListener:f=>gone=f}};}
    const helper=startHelper(base);helpers.push(helper);
    return {postMessage:m=>helper.send(m),disconnect:()=>helper.child.stdin.end(),onMessage:{addListener:f=>helper.onMessage(f)},onDisconnect:{addListener:f=>helper.child.once('exit',()=>f())}};
   }},
  storage:{local:{get:async defaults=>({...defaults,...store}),set:async values=>{const changes={};for(const [k,v] of Object.entries(values)){changes[k]={oldValue:store[k],newValue:v};store[k]=v;}for(const f of listeners.storage)f(changes,'local');}},onChanged:{addListener:f=>listeners.storage.push(f)}}};
 globalThis.chrome=chrome;
 await import(pathToFileURL(path.join(ext,'background.js')).href+'?load='+(++loads));
 const tab=(sender={})=>{const port={name:'presence',sender:{id:chrome.runtime.id,frameId:0,url:CONFIG.site+'/',...sender},refused:false,onMessage:{addListener:f=>port.say=f},onDisconnect:{addListener:f=>port.close=f},disconnect(){port.refused=true;}};if('name' in sender){port.name=sender.name;delete port.sender.name;}listeners.connect[0](port);return port;};
 const status=()=>new Promise(resolve=>listeners.message[0]({type:'status'},{id:chrome.runtime.id},resolve));
 return {chrome,helpers,tab,status,set:v=>chrome.storage.local.set(v)};
}
test('extension: page reports reach Discord; settings and closing the tab clear it',needsHelper,async()=>{
 const base=pipeBase(),discord=await fakeDiscord(base),browser=await fakeBrowser({base,stored:{clientId:ID}});
 // Only this extension's own script on the game site, top frame, is listened to.
 for(const sender of [{url:'https://evil.example/'},{url:CONFIG.site+'.evil.example/'},{frameId:1},{id:'someotherextension'},{name:'other'}])assert.equal(browser.tab(sender).refused,true,JSON.stringify(sender));
 for(const site of CONFIG.sites){const other=browser.tab({url:site+'/?app=1'});assert.equal(other.refused,false,site);other.close();}
 await sleep(400);assert.equal(browser.helpers.length,0,'pages that report nothing never start the helper');
 const tab=browser.tab(),since=Date.now();
 tab.say({stage:'menu',address:'',since,server:null});
 await until(()=>discord.state.activities.length===1,'menu status');
 assert.deepEqual(discord.state.activities[0].activity,{state:'Main Menu',instance:true,timestamps:{start:since},assets:{large_image:CONFIG.images.logo},buttons:[{label:CONFIG.buttonLabel,url:CONFIG.site+'/'}]});
 // Joining a listed server. The next change waits for Discord's rate limit.
 const server={id:UUID,name:'<color=#ff9900><b>Development Test Server</b></color>',players:7,max:20};
 tab.say({stage:'round',address:'devs.example.net',since:since+1,server,injected:'<script>'});
 await sleep(1500);assert.equal(discord.state.activities.length,1,'changes are spaced out');
 await until(()=>discord.state.activities.length===2,'game status');
 const game=discord.state.activities[1].activity;assert.equal(game.details,'Development Test Server');assert.equal(game.state,'In a round');assert.deepEqual(game.party.size,[7,20]);assert(!JSON.stringify(game).includes('<'));
 // The same report again is not sent twice.
 tab.say({stage:'round',address:'devs.example.net',since:since+1,server});
 await sleep(700);assert.equal(discord.state.activities.length,2);
 let status=await until(async()=>{const s=await browser.status();return s.helper.showing&&s;},'popup status');
 assert.equal(status.helper.discord,'connected');assert.equal(status.helper.user,'Test User');assert.equal(status.pages,1);assert.equal(status.activity.details,'Development Test Server');assert.equal(status.configured,true);
 // Hiding the server name.
 await browser.set({showServer:false});await until(()=>discord.state.activities.length===3,'privacy change');
 assert.equal(discord.state.activities[2].activity.details,undefined);assert.equal(discord.state.activities[2].activity.party,undefined);
 // Turning it off stops the helper, which clears the status in Discord.
 const helper=browser.helpers[0];await browser.set({enabled:false});assert.equal(await helper.exited,0);await until(()=>discord.state.sockets.size===0,'Discord connection closed');
 status=await browser.status();assert.equal(status.activity,null);
 // Turning it on again shows it again; closing the tab clears it.
 await browser.set({enabled:true,showServer:true});await until(()=>discord.state.activities.at(-1)?.activity?.details==='Development Test Server'&&discord.state.sockets.size===1,'shown again');
 tab.close();assert.equal(await browser.helpers[1].exited,0);await until(()=>discord.state.sockets.size===0,'closed with the tab');
});
test('extension: missing helper and missing application ID are reported, not retried in a loop',needsHelper,async()=>{
 const missing=await fakeBrowser({base:pipeBase(),stored:{clientId:ID},helperInstalled:false}),tab=missing.tab();
 tab.say({stage:'menu',since:Date.now()});
 const status=await until(async()=>{const s=await missing.status();return s.helper.helper==='missing'&&s;},'missing helper');
 assert.match(status.helper.error,/not found/);await sleep(600);assert.equal(missing.helpers.length,1,'waits before trying again');tab.close();
 if(validClientId(CONFIG.clientId)){
  // The built-in application ID is used, and the popup hides the field for typing one in.
  const built=await fakeBrowser({base:pipeBase(),helperInstalled:false}),other=built.tab();other.say({stage:'menu',since:Date.now()});
  const s=await until(async()=>{const s=await built.status();return s.helper.helper==='missing'&&s;},'built-in ID');
  assert.equal(s.configured,true);assert.equal(s.builtInId,true);other.close();
 }else{
  const unset=await fakeBrowser({base:pipeBase()}),other=unset.tab();other.say({stage:'menu',since:Date.now()});await sleep(500);
  assert.equal(unset.helpers.length,0,'no application ID: nothing is started');assert.equal((await unset.status()).configured,false);other.close();
 }
 const {describe}=await import(pathToFileURL(path.join(ext,'popup.js')).href);
 const say=s=>describe({configured:true,pages:1,game:'G',settings:{enabled:true},helper:{helper:'running',discord:'connected',showing:true,user:'',error:''},...s}).headline;
 assert.equal(say({}),'Showing on Discord');assert.equal(say({configured:false}),'Almost ready');assert.equal(say({settings:{enabled:false}}),'Turned off');assert.equal(say({pages:0}),'Waiting for the game');
 assert.equal(say({helper:{helper:'missing'}}),'Helper not installed');assert.equal(say({helper:{helper:'running',discord:'unavailable'}}),'Discord not found');assert.equal(say({helper:{helper:'running',discord:'connected',showing:false,error:'x'}}),'Discord refused the status');
});
