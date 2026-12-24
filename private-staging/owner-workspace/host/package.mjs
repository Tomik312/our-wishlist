// Builds local client assets only. No configuration credentials, HTML route, backend or deployment side effects.
import {readFile,mkdtemp,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
const files=[
 ['owner-host.mjs','./owner-host.mjs'],['panel-stage.mjs','../candidate/panel-stage.mjs'],
 ['panel.css','../candidate/panel.css'],['transport.mjs','../candidate/transport.mjs']
];
export async function makePrivateHostPackage(){
 const assets=new Map();
 for(const [name,path] of files)assets.set(name,await readFile(new URL(path,import.meta.url)));
 return assets;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const files=await makePrivateHostPackage(),dir=await mkdtemp(join(tmpdir(),'ourwishlist-private-owner-'));
 for(const [file,body] of files)await writeFile(join(dir,file),body,{mode:0o600,flag:'wx'});
 console.log(dir);
}
