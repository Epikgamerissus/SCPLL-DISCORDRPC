# Builds the player download: extension folder, helper, installer, readme and licences.
#   python tools/package.py [--out DIR]      (default: dist/)
# Only the files listed here are included; private/ never is.
from pathlib import Path
import argparse,base64,hashlib,json,re,zipfile
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--out',default=str(ROOT/'dist'))
args=parser.parse_args()
manifest=json.loads((ROOT/'extension/manifest.json').read_text(encoding='utf-8'))
config=(ROOT/'extension/config.js').read_text(encoding='utf-8')
host_name=re.search(r"hostName:'([^']+)'",config).group(1)
host=json.loads((ROOT/'windows'/(host_name+'.json')).read_text(encoding='utf-8'))
NAME='SCP-Legacy-Laboratory-Discord-Status-'+manifest['version']
files={}
def add(dest,source,crlf=False):
 data=Path(source).read_bytes()
 if crlf:data=re.sub(rb'\r?\n',b'\r\n',data)   # batch files need Windows line endings
 files[dest]=data
for name in ['manifest.json','background.js','content.js','presence.js','config.js','popup.html','popup.css','popup.js']:add('extension/'+name,ROOT/'extension'/name)
for size in (16,32,48,128):add(f'extension/icons/icon-{size}.png',ROOT/f'extension/icons/icon-{size}.png')
add('helper/scpll-discord-helper.exe',ROOT/'helper/bin/scpll-discord-helper.exe')
add(f'helper/{host_name}.json',ROOT/'windows'/(host_name+'.json'))
add(f'helper/{host_name}.firefox.json',ROOT/'windows'/(host_name+'.firefox.json'))
add('install.cmd',ROOT/'windows/install.cmd',crlf=True)
add('uninstall.cmd',ROOT/'windows/uninstall.cmd',crlf=True)
add('README.md',ROOT/'README.md')
add('LICENSE',ROOT/'LICENSE')
add('THIRD_PARTY_NOTICES.md',ROOT/'THIRD_PARTY_NOTICES.md')
add('third_party/nlohmann/LICENSE.MIT',ROOT/'third_party/nlohmann/LICENSE.MIT')
# Checks before anything is written.
assert files['helper/scpll-discord-helper.exe'][:2]==b'MZ'
key_id=''.join(chr(97+(b>>4))+chr(97+(b&15)) for b in hashlib.sha256(base64.b64decode(manifest['key'])).digest()[:16])
assert f'chrome-extension://{key_id}/' in host['allowed_origins'],'helper manifest does not allow this extension'
assert host['name']==host_name,'host name differs between config.js and the helper manifest'
sites=re.search(r"sites:\[([^\]]*)\]",config).group(1)
assert sorted(re.findall(r"'([^']+)'",sites))==sorted(m[:-2] for m in manifest['content_scripts'][0]['matches']),'config.js sites and manifest matches differ'
assert not any('private' in name or name.endswith('.pem') for name in files)
assert not any(b'PRIVATE KEY' in data for data in files.values())
assert b'\r\n' in files['install.cmd'] and b'\n' not in files['install.cmd'].replace(b'\r\n',b'')
out=Path(args.out).resolve()/(NAME+'.zip');out.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
 for name,data in sorted(files.items()):z.writestr(zipfile.ZipInfo(NAME+'/'+name,date_time=(2026,11,27,0,0,0)),data,zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(out) as z:assert z.testzip() is None
out.with_suffix('.zip.sha256').write_text(hashlib.sha256(out.read_bytes()).hexdigest()+'  '+out.name+'\n')

# Store uploads: the extension alone, manifest at the top of the zip. Stores assign their own ID,
# so the "key" is left out. Firefox gets its own manifest (background scripts and an add-on ID).
firefox_host=json.loads((ROOT/'windows'/(host_name+'.firefox.json')).read_text(encoding='utf-8'))
store=dict(manifest);store.pop('key')
gecko=dict(store);gecko.pop('minimum_chrome_version')
gecko['background']={'scripts':['background.js'],'type':'module'}
gecko['browser_specific_settings']={'gecko':{'id':firefox_host['allowed_extensions'][0],'strict_min_version':'140.0','data_collection_permissions':{'required':['websiteActivity']}}}
def store_zip(label,manifest_value):
 target=Path(args.out).resolve()/f'{NAME}-{label}.zip'
 with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
  z.writestr(zipfile.ZipInfo('manifest.json',date_time=(2026,11,27,0,0,0)),json.dumps(manifest_value,indent=2,ensure_ascii=False)+'\n',zipfile.ZIP_DEFLATED)
  for name,data in sorted(files.items()):
   if name.startswith('extension/') and name!='extension/manifest.json':z.writestr(zipfile.ZipInfo(name[len('extension/'):],date_time=(2026,11,27,0,0,0)),data,zipfile.ZIP_DEFLATED)
 with zipfile.ZipFile(target) as z:assert z.testzip() is None and '"key"' not in z.read('manifest.json').decode()
 return target.name
stores=[store_zip('chrome-web-store',store),store_zip('edge-addons',store),store_zip('firefox-amo',gecko)]
helper_link=re.search(r"helperDownload:'([^']*)'",config).group(1)
print(json.dumps({'archive':out.name,'bytes':out.stat().st_size,'files':len(files),'stores':stores,'extensionId':key_id,'clientIdSet':bool(re.search(r"clientId:'\d{17,20}'",config)),'helperDownloadSet':helper_link.startswith('https://')},indent=1))
