// Turns what the game page reports into the status Discord shows. No browser APIs here, so the
// rules can be tested on their own.
//
// The layout follows the desktop game's own Rich Presence: "Main Menu" with the logo, then
// "Waiting for match..." with an hourglass and the player count, and a timer that restarts when
// the stage changes. Where the desktop game shows your class (and "Spectating" when you are dead),
// this shows "In a round" instead, so friends cannot use your status to track you in a round.
export const DEFAULT_SETTINGS=Object.freeze({enabled:true,showServer:true,showPlayers:true,showButton:true,clientId:''});
export const validClientId=id=>typeof id==='string'&&/^\d{17,20}$/.test(id);
export const STATES=Object.freeze({menu:'Main Menu',lobby:'Waiting for match...',round:'In a round',summary:'Round over'});

// Server names may carry Unity-style rich text tags and arbitrary characters. Discord gets plain text only.
export function plainName(value,max=96){
 let text=String(value??'').replace(/<[^<>]{0,64}>/g,'')
  .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]/g,' ')
  .replace(/\s+/g,' ').trim();
 const chars=[...text];
 if(chars.length>max)text=chars.slice(0,max-1).join('').trimEnd()+'…';
 return text;
}
const text=(value,max)=>typeof value==='string'?value.slice(0,max):'';
const whole=(value,low,high,fallback)=>Number.isFinite(value)?Math.max(low,Math.min(high,Math.trunc(value))):fallback;
const STAGES=new Set(['menu','lobby','round','summary']);

// The page is not trusted: keep only the expected fields, with bounded sizes.
export function cleanSnapshot(raw){
 if(!raw||typeof raw!=='object')return null;
 const stage=STAGES.has(raw.stage)?raw.stage:'menu';
 const server=stage!=='menu'&&raw.server&&typeof raw.server==='object'?{id:text(raw.server.id,64),name:text(raw.server.name,300),players:whole(raw.server.players,0,1000,0),max:whole(raw.server.max,1,1000,30)}:null;
 return {stage,address:stage==='menu'?'':text(raw.address,300),since:whole(raw.since,0,Number.MAX_SAFE_INTEGER,0),server};
}

// Friends on the same server share a party. The id is a hash, so it does not reveal the address.
function partyId(value){let h=2166136261;for(const ch of String(value)){h^=ch.codePointAt(0);h=Math.imul(h,16777619);}return 'scpll-'+(h>>>0).toString(16).padStart(8,'0');}

// Returns the activity for Discord, or null to show nothing.
export function buildActivity(snapshot,settings,config){
 if(!snapshot||!settings?.enabled)return null;
 const stage=STAGES.has(snapshot.stage)?snapshot.stage:'menu';
 const activity={state:STATES[stage],assets:{large_image:config.images.logo},instance:true};
 if(stage==='lobby'&&config.images.waiting)activity.assets.small_image=config.images.waiting;
 if(snapshot.since>1e12)activity.timestamps={start:snapshot.since};
 if(settings.showButton)activity.buttons=[{label:config.buttonLabel,url:config.site+'/'}];
 if(stage==='menu')return activity;
 const server=snapshot.server,name=server&&settings.showServer?plainName(server.name):'';
 if(name.length>=2)activity.details=name;
 // Only listed servers get a party: an unlisted one has nothing safe to group by.
 if(name.length>=2&&settings.showPlayers){
  const max=whole(server.max,1,1000,30);
  // The player is on the server, so it is never shown as empty.
  activity.party={id:partyId(server.id||snapshot.address),size:[whole(server.players,1,max,1),max]};
 }
 return activity;
}

// Among several game tabs, one that is on a server wins, then the most recently updated.
export function pickSnapshot(entries){
 let best=null;
 const playing=entry=>Number(entry.snapshot.stage!=='menu');
 for(const entry of entries){if(!entry?.snapshot)continue;if(!best||playing(entry)>playing(best)||(playing(entry)===playing(best)&&entry.at>best.at))best=entry;}
 return best?.snapshot||null;
}
