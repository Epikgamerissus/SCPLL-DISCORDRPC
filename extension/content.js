// Runs on the game page. Reads only what the status needs: whether you are on a server (the HUD is
// shown), whether the round has started or ended, and which listed server it is. It never touches
// sign-in data, tokens or the page's scripts, and it changes nothing on the page.
(()=>{
 if(window.top!==window)return;
 const CHECK_EVERY=3000,HEARTBEAT=15000,SERVERS_EVERY=30000;
 const $=id=>document.getElementById(id);
 let port=null,stopped=false,lastSent='',lastSentAt=0,stageKey='',since=Date.now(),servers=null,serversAt=0,loading=false;

 // The address the game last joined. The page keeps it for its own "Re-Join" button.
 function lastServer(){try{return String(localStorage.getItem('site02.last-server')||location.host).slice(0,300);}catch{return location.host;}}
 // menu: no HUD. lobby: the HUD is in its waiting state (waiting for players or the start countdown).
 // summary: the round-end screen is up. round: anything else on a server.
 function stage(){
  const hud=$('hud');
  if(!hud||hud.hidden)return 'menu';
  if(hud.classList.contains('waiting'))return 'lobby';
  const banner=$('round-banner');
  return banner&&!banner.hidden&&banner.classList.contains('round-summary')?'summary':'round';
 }
 // Name and player count come from the website's public server list. Servers that are not on the
 // list (direct connections) stay anonymous: an address is never shown.
 function listed(address){
  if(!Array.isArray(servers)||!address)return null;
  const relay=/\/relay\/([0-9a-f-]{36})$/i.exec(address);
  for(const s of servers){
   if(!s||typeof s!=='object')continue;
   let host='';try{host=new URL(s.url).host;}catch{}
   if(relay?String(s.id).toLowerCase()===relay[1].toLowerCase():host===address)
    return {id:String(s.id||'').slice(0,64),name:String(s.name||'').slice(0,300),players:Number(s.players)||0,max:Number(s.maxPlayers)||30};
  }
  return null;
 }
 async function loadServers(){
  if(loading)return;loading=true;serversAt=Date.now();
  try{const r=await fetch('/api/servers',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(8000)});if(r.ok){const list=await r.json();if(Array.isArray(list)){servers=list.slice(0,600);report(false);}}}
  catch{}finally{loading=false;}
 }
 function snapshot(){
  const now=stage(),address=now==='menu'?'':lastServer();
  // The timer restarts on joining a server and when the round starts, like the desktop game.
  // The round-end screen keeps the round's timer.
  const key=now==='menu'?'menu':address+'|'+(now==='lobby'?'lobby':'round');
  if(key!==stageKey){stageKey=key;since=Date.now();}
  return {stage:now,address,since,server:now==='menu'?null:listed(address)};
 }
 function report(force){
  if(!port)return;
  const snap=snapshot(),encoded=JSON.stringify(snap);
  if(!force&&encoded===lastSent&&Date.now()-lastSentAt<HEARTBEAT)return;
  lastSent=encoded;lastSentAt=Date.now();
  try{port.postMessage(snap);}catch{}
 }
 function connect(){
  if(stopped)return;
  // After the extension is updated or removed, this old copy of the script can no longer reach it.
  try{port=chrome.runtime.connect({name:'presence'});}catch{stopped=true;return;}
  port.onDisconnect.addListener(()=>{port=null;lastSent='';if(chrome.runtime?.id)setTimeout(connect,2000);else stopped=true;});
  report(true);
 }
 setInterval(()=>{
  if(stopped)return;
  if(stage()!=='menu'&&Date.now()-serversAt>=SERVERS_EVERY)loadServers();
  report(false);
 },CHECK_EVERY);
 connect();
})();
