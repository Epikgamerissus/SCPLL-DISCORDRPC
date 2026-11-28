// Writes the manifests that must agree on the extension's ID:
//   extension/manifest.json                              (its "key" gives the unpacked extension a fixed ID)
//   windows/net.scplegacylab.discord_status.json         (Chrome, Edge, Brave: the helper answers only these IDs)
//   windows/net.scplegacylab.discord_status.firefox.json (Firefox: the same, by add-on ID)
// The public key is taken from the current extension/manifest.json. Pass --new-key to make a key
// pair instead (tools/extension-id.mjs), for example in a fork that wants its own extension ID.
//
// After a store accepts the extension it shows the extension's ID (32 letters a-p). Add each one to
// STORE_IDS, run "node tools/write-manifests.mjs", then "python tools/package.py" and ship the new
// download, so the helper also answers the store copies.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'..');
const STORE_IDS=[
 // 'abcdefghijklmnopabcdefghijklmnop',   // Chrome Web Store
 // 'abcdefghijklmnopabcdefghijklmnop',   // Microsoft Edge Add-ons
];
export const FIREFOX_ID='scp-legacy-discord@scplegacylab.net';   // Firefox keeps the ID set in the manifest
const HOST='net.scplegacylab.discord_status',VERSION='1.1.0';
const SITES=['https://scplegacylab.net','https://www.scplegacylab.net'];
const manifestFile=path.join(root,'extension/manifest.json');
const idFromKey=key=>[...createHash('sha256').update(Buffer.from(key,'base64')).digest().subarray(0,16)].map(b=>String.fromCharCode(97+(b>>4),97+(b&15))).join('');
let key=existsSync(manifestFile)?JSON.parse(readFileSync(manifestFile,'utf8')).key:'';
if(process.argv.includes('--new-key')||!key)key=JSON.parse(execFileSync(process.execPath,[path.join(here,'extension-id.mjs')],{encoding:'utf8'})).key;
const id=idFromKey(key);
for(const other of STORE_IDS)if(!/^[a-p]{32}$/.test(other))throw Error('Not an extension ID: '+other);
const write=(file,value)=>{mkdirSync(path.dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(value,null,2)+'\n');};
write(manifestFile,{
 manifest_version:3,
 name:'SCP: Legacy Laboratory – Discord Status',
 short_name:'SCP:LL Discord Status',
 version:VERSION,
 description:'Shows what you are doing in SCP: Legacy Laboratory on your Discord profile, like the desktop game does.',
 key,
 homepage_url:'https://github.com/Epikgamerissus/SCPLL-DISCORDRPC',
 minimum_chrome_version:'110',
 permissions:['nativeMessaging','storage'],
 background:{service_worker:'background.js',type:'module'},
 content_scripts:[{matches:SITES.map(site=>site+'/*'),js:['content.js'],run_at:'document_idle'}],
 action:{default_popup:'popup.html',default_title:'Discord Status'},
 icons:{16:'icons/icon-16.png',32:'icons/icon-32.png',48:'icons/icon-48.png',128:'icons/icon-128.png'}
});
write(path.join(root,'windows',HOST+'.json'),{
 name:HOST,
 description:'SCP: Legacy Laboratory Discord status helper',
 path:'scpll-discord-helper.exe',   // next to this file once installed
 type:'stdio',
 allowed_origins:[id,...STORE_IDS].map(x=>`chrome-extension://${x}/`)
});
write(path.join(root,'windows',HOST+'.firefox.json'),{
 name:HOST,
 description:'SCP: Legacy Laboratory Discord status helper',
 path:'scpll-discord-helper.exe',
 type:'stdio',
 allowed_extensions:[FIREFOX_ID]
});
console.log('Extension ID '+id+(STORE_IDS.length?' (+'+STORE_IDS.length+' store ID)':''));
