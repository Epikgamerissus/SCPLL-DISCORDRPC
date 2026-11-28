// Gives the extension a fixed ID, so the helper can be registered for exactly this extension.
// Chrome derives an extension's ID from the public key in its manifest ("key"). The private half is
// only needed to pack a .crx with the same ID later: keep the private/ folder out of any download
// and out of version control.
// Run again at any time: an existing key is reused, never replaced.
import {generateKeyPairSync,createPublicKey,createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),file=path.join(root,'private','extension-key.pem');
if(!existsSync(file)){
 mkdirSync(path.dirname(file),{recursive:true});
 writeFileSync(file,generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
}
const der=createPublicKey(readFileSync(file)).export({type:'spki',format:'der'});
const id=[...createHash('sha256').update(der).digest().subarray(0,16)].map(b=>String.fromCharCode(97+(b>>4),97+(b&15))).join('');
console.log(JSON.stringify({id,key:der.toString('base64')}));
