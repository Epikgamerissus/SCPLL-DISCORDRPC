// Receives the game page's reports, decides what Discord should show, and passes it to the helper
// program, which is the only part that can reach the Discord app.
import {CONFIG} from './config.js';
import {DEFAULT_SETTINGS,validClientId,cleanSnapshot,buildActivity,pickSnapshot} from './presence.js';

const MIN_GAP=4000,CHECK_EVERY=15000,RETRY_AFTER=30000;   // Discord accepts 5 status changes per 20 seconds.
const pages=new Map();          // port -> {snapshot, at}
let settings={...DEFAULT_SETTINGS};
let helper=null,helperState={helper:'idle',discord:'unknown',user:'',error:'',showing:false};
let sentKey='',sentAt=0,retryAt=0,pending=null,checker=null,current=null;
const loaded=chrome.storage.local.get(DEFAULT_SETTINGS).then(saved=>{settings={...DEFAULT_SETTINGS,...saved};}).catch(()=>{});
const clientId=()=>validClientId(CONFIG.clientId)?CONFIG.clientId:validClientId(settings.clientId)?settings.clientId:'';

function stopHelper(){
 if(helper){const port=helper;helper=null;try{port.disconnect();}catch{}}   // The helper exits, and Discord clears the status.
 sentKey='';helperState={...helperState,helper:'idle',discord:'unknown',user:'',showing:false};
}
function startHelper(){
 if(helper||Date.now()<retryAt)return;
 let port;
 try{port=chrome.runtime.connectNative(CONFIG.hostName);}catch(e){helperState={helper:'missing',discord:'unknown',user:'',error:String(e?.message||e),showing:false};retryAt=Date.now()+RETRY_AFTER;return;}
 helper=port;helperState={helper:'running',discord:'unknown',user:'',error:'',showing:false};
 port.onMessage.addListener(message=>{
  if(port!==helper||!message||message.type!=='status')return;
  helperState={helper:'running',discord:message.discord==='connected'?'connected':'unavailable',user:typeof message.user==='string'?message.user.slice(0,64):'',error:typeof message.error==='string'?message.error.slice(0,300):'',showing:message.showing===true};
 });
 port.onDisconnect.addListener(()=>{
  const reason=chrome.runtime.lastError?.message||port.error?.message||'';   // Firefox reports it on the port
  if(port!==helper)return;
  helper=null;sentKey='';retryAt=Date.now()+RETRY_AFTER;
  helperState={helper:/not found|forbidden|no such native application/i.test(reason)?'missing':'stopped',discord:'unknown',user:'',error:reason.slice(0,300),showing:false};
 });
}
function timer(on){
 if(on&&!checker)checker=setInterval(()=>{if(helper){try{helper.postMessage({type:'ping'});}catch{}}else sync();},CHECK_EVERY);
 if(!on&&checker){clearInterval(checker);checker=null;}
}
async function sync(){
 await loaded;
 clearTimeout(pending);pending=null;
 const id=clientId();
 current=id&&pages.size?buildActivity(pickSnapshot(pages.values()),settings,CONFIG):null;
 timer(pages.size>0&&!!current);
 if(!current){stopHelper();return;}
 startHelper();if(!helper)return;
 const key=id+JSON.stringify(current);if(key===sentKey)return;
 const wait=sentAt+MIN_GAP-Date.now();
 if(wait>0){pending=setTimeout(sync,wait);return;}
 try{helper.postMessage({type:'activity',clientId:id,activity:current});sentKey=key;sentAt=Date.now();}catch{}
}
const soon=()=>{if(!pending)pending=setTimeout(sync,250);};

chrome.runtime.onConnect.addListener(port=>{
 // Only this extension's own script on the game website, in the page itself (not a frame inside it).
 const sender=port.sender;
 const url=String(sender?.url||'');
 if(port.name!=='presence'||sender?.id!==chrome.runtime.id||sender.frameId!==0||!CONFIG.sites.some(site=>url.startsWith(site+'/'))){port.disconnect();return;}
 pages.set(port,{snapshot:null,at:0});
 port.onMessage.addListener(message=>{const snapshot=cleanSnapshot(message);if(snapshot&&pages.has(port)){pages.set(port,{snapshot,at:Date.now()});soon();}});
 port.onDisconnect.addListener(()=>{pages.delete(port);soon();});
});
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area!=='local')return;
 for(const [key,change] of Object.entries(changes))if(key in DEFAULT_SETTINGS)settings[key]=change.newValue??DEFAULT_SETTINGS[key];
 retryAt=0;soon();
});
// The popup asks what is going on.
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
 if(sender.id!==chrome.runtime.id||message?.type!=='status')return;
 loaded.then(()=>respond({settings,builtInId:validClientId(CONFIG.clientId),configured:!!clientId(),pages:pages.size,helper:helperState,activity:current,site:CONFIG.site,game:CONFIG.gameName,helperDownload:/^https:\/\//.test(CONFIG.helperDownload)?CONFIG.helperDownload:''}));
 return true;
});
