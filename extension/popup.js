import {validClientId} from './presence.js';
const $=id=>document.getElementById(id),OPTIONS=['enabled','showServer','showPlayers','showButton'];
let filled=false;

// What to tell the player, most important problem first.
export function describe(s){
 if(!s.configured)return {tone:'warn',headline:'Almost ready',detail:'Add the Discord application ID below.'};
 if(!s.settings.enabled)return {tone:'',headline:'Turned off',detail:'Nothing is shown on Discord.'};
 if(!s.pages)return {tone:'',headline:'Waiting for the game',detail:'Open '+s.game+' in this browser to show your status.'};
 const h=s.helper;
 if(h.helper==='missing')return {tone:'bad',headline:'Helper not installed',detail:'Download the helper, run install.cmd, then reload the game page.',link:s.helperDownload||''};
 if(h.helper==='stopped')return {tone:'warn',headline:'Helper stopped',detail:'Trying again in a moment.'};
 if(h.helper==='running'&&h.discord==='unavailable')return {tone:'warn',headline:'Discord not found',detail:h.error||'Start the Discord desktop app.'};
 if(h.discord==='connected'&&h.showing)return {tone:'good',headline:'Showing on Discord',detail:h.user?'Signed in to Discord as '+h.user+'.':''};
 if(h.discord==='connected')return {tone:'bad',headline:'Discord refused the status',detail:h.error||''};
 return {tone:'',headline:'Connecting to Discord…',detail:''};
}
function render(s){
 $('game').textContent=s.game+' – Discord Status';
 const d=describe(s);$('status').dataset.tone=d.tone;$('headline').textContent=d.headline;$('detail').textContent=d.detail;
 const link=$('download');link.hidden=!d.link;if(d.link)link.href=d.link;
 const a=s.activity,shown=!!a&&s.helper.showing;
 $('preview').hidden=!shown;
 if(shown){$('preview-details').textContent=a.details||'';$('preview-state').textContent=(a.state||'')+(a.party?` (${a.party.size[0]} of ${a.party.size[1]})`:'');}
 $('setup').hidden=s.builtInId;
 for(const key of OPTIONS){$(key).checked=!!s.settings[key];$(key).disabled=key!=='enabled'&&!s.settings.enabled;}
 $('showPlayers').disabled||=!s.settings.showServer;
 if(!filled){filled=true;$('client-id').value=s.settings.clientId||'';}
}
async function refresh(){try{const s=await chrome.runtime.sendMessage({type:'status'});if(s)render(s);}catch{}}
if(typeof chrome!=='undefined'&&chrome.runtime?.id&&typeof document!=='undefined'){
 for(const key of OPTIONS)$(key).addEventListener('change',async e=>{await chrome.storage.local.set({[key]:e.target.checked});setTimeout(refresh,400);});
 $('save-id').addEventListener('click',async()=>{
  const id=$('client-id').value.trim(),note=$('id-note');
  if(id&&!validClientId(id)){note.dataset.tone='bad';note.textContent='That is not an application ID. It is a number 17 to 20 digits long.';return;}
  await chrome.storage.local.set({clientId:id});note.dataset.tone='';note.textContent=id?'Saved.':'Removed.';setTimeout(refresh,400);
 });
 refresh();setInterval(refresh,2000);
}
