import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync, lstatSync, realpathSync, writeFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve, relative, isAbsolute, basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SDK = '@supabase/supabase-js';
export const BASE = '97b9a3f91a696466ff15dc5217c920817f07dc60';
export const REGISTRY = 'https://registry.npmjs.org/';
export const UPSTREAM = 'https://github.com/supabase/supabase-js';
export const BROWSER = 'dist/umd/supabase.js';
const exact = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const sri = /^sha512-[A-Za-z0-9+/]{86}==$/;
export function digest(bytes, algorithm='sha256', encoding='hex') {
  return createHash(algorithm).update(bytes).digest(encoding);
}
export function checkContext(env) {
  assert.equal(env.GITHUB_ACTIONS,'true');
  assert.equal(env.GITHUB_REPOSITORY,'yollysmiley/rollingbudget-staging');
  assert.equal(env.GITHUB_REF,'refs/heads/chore/issue-114-sdk-verification');
  assert.equal(env.GITHUB_EVENT_NAME,'push');
  assert.match(env.GITHUB_SHA,/^[a-f0-9]{40}$/);
  assert.equal(env.GITHUB_WORKFLOW_REF,'yollysmiley/rollingbudget-staging/.github/workflows/temporary-sdk-verification.yml@refs/heads/chore/issue-114-sdk-verification');
}
export function checkVersion(version, published, now=Date.now()) {
  assert.match(version,exact);
  assert.ok(version.startsWith('2.'),'Expected SDK major 2');
  assert.ok(Number.isFinite(Date.parse(published)) && now-Date.parse(published)>=7*86400000,'Release must be at least seven days old');
}
export function checkLock(before, after, version) {
  assert.equal(after.lockfileVersion,3);
  const {packages:oldPackages,...oldRoot}=before;
  const {packages:newPackages,...newRoot}=after;
  assert.deepEqual(newRoot,oldRoot);
  assert.deepEqual(after.packages[''],{...before.packages[''],devDependencies:{...before.packages[''].devDependencies,[SDK]:version}});
  for(const [path, entry] of Object.entries(before.packages)) if(path) assert.deepEqual(after.packages[path],entry,`Existing dependency changed: ${path}`);
  for(const [path, entry] of Object.entries(after.packages)) {
    if(!path)continue;
    assert.match(path,/^node_modules\/(?:@[^/]+\/)?[^/]+(?:\/node_modules\/(?:@[^/]+\/)?[^/]+)*$/);
    assert.ok(path.split('/').every(segment=>segment!=='.'&&segment!=='..'));
    assert.equal(entry.dev,true);
    for(const field of ['dependencies','optionalDependencies','peerDependencies']) {
      for(const spec of Object.values(entry[field]??{})) assert.match(spec,/^[~^<>=*0-9v.][0-9A-Za-z.*+<>=~^| -]*$/);
    }
    assert.match(entry.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/);
    assert.match(entry.integrity,sri);
    const url=new URL(entry.resolved);
    assert.equal(url.origin,new URL(REGISTRY).origin);
    assert.ok(!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname.endsWith('.tgz'));
    assert.ok(!entry.link&&!entry.inBundle);
    if(!Object.hasOwn(before.packages,path)) assert.ok(!entry.hasInstallScript,`New lifecycle script: ${path}`);
  }
  const entry=after.packages['node_modules/'+SDK];
  assert.equal(entry.version,version);
  return entry;
}
export function checkStatement(statement, version, integrity) {
  assert.equal(statement._type,'https://in-toto.io/Statement/v1');
  assert.equal(statement.predicateType,'https://slsa.dev/provenance/v1');
  const expected=Buffer.from(integrity.slice(7),'base64').toString('hex');
  assert.ok(statement.subject.some(s=>s.name===`pkg:npm/%40supabase/supabase-js@${version}` && s.digest?.sha512===expected),'Expected signed SDK digest missing');
  const workflow=statement.predicate?.buildDefinition?.externalParameters?.workflow;
  assert.equal(workflow?.repository,UPSTREAM);
  assert.equal(workflow?.path,'.github/workflows/publish.yml');
  assert.match(workflow?.ref,/^refs\/(heads|tags)\/[A-Za-z0-9._/-]+$/);
  const source=statement.predicate.buildDefinition.resolvedDependencies?.find(d=>d.uri===`git+${UPSTREAM}@${workflow.ref}`);
  assert.match(source?.digest?.gitCommit,/^[a-f0-9]{40}$/);
  return {...workflow,sourceCommit:source.digest.gitCommit};
}
export function checkAudit(audit, version, integrity) {
  assert.deepEqual(audit.invalid,[]); assert.deepEqual(audit.missing,[]);
  const entry=audit.verified.find(e=>e.name===SDK&&e.version===version&&e.location==='node_modules/'+SDK);
  assert.ok(entry,'Verified SDK attestation missing');
  assert.equal(entry.registry,REGISTRY);
  const bundles=entry.attestationBundles.filter(a=>a.predicateType==='https://slsa.dev/provenance/v1');
  assert.equal(bundles.length,1);
  const bundle=bundles[0].bundle;
  const statement=JSON.parse(Buffer.from(bundle.dsseEnvelope.payload,'base64'));
  const workflow=checkStatement(statement,version,integrity);
  const material=bundle.verificationMaterial;
  const raw=material.certificate?.rawBytes ?? material.x509CertificateChain?.certificates?.[0]?.rawBytes;
  assert.ok(raw,'Verified certificate missing');
  const cert=new X509Certificate(Buffer.from(raw,'base64'));
  const identity=`URI:${UPSTREAM}/${workflow.path}@${workflow.ref}`;
  assert.ok(cert.subjectAltName?.split(', ').includes(identity),'Unexpected certificate workflow identity');
  return {workflow,certificateFingerprint:cert.fingerprint256};
}
export function safeFile(root, name) {
  assert.ok(!isAbsolute(name)&&!name.split('/').includes('..'));
  const path=resolve(root,name), rel=relative(realpathSync(root),realpathSync(path));
  let component=resolve(root);
  for(const part of name.split('/')) {
    component=join(component,part);
    assert.ok(!lstatSync(component).isSymbolicLink(),'Symbolic link rejected');
  }
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel));
  assert.ok(lstatSync(path).isFile()&&!lstatSync(path).isSymbolicLink());
  return readFileSync(path);
}
export function verifyBytes(tarball, installed, extracted, integrity) {
  assert.equal('sha512-'+digest(tarball,'sha512','base64'),integrity,'Package integrity mismatch');
  assert.deepEqual(installed,extracted,'Browser executable mismatch');
  assert.ok(installed.length>0);
  return digest(installed);
}
export function checkAdvisories(report) {
  assert.ok(!report.error&&report.metadata?.vulnerabilities);
  for(const severity of ['moderate','high','critical']) assert.equal(report.metadata.vulnerabilities[severity],0,`Unresolved ${severity} advisory`);
}
export function writeEvidence(root, names) {
  assert.equal(new Set(names).size,names.length);
  assert.deepEqual(readdirSync(root).sort(),[...names].sort());
  const rows=[...names].sort().map(name=>`${digest(safeFile(root,name))}  ${name}`);
  writeFileSync(resolve(root,'SHA256SUMS'),rows.join('\n')+'\n',{flag:'wx'});
}

export const EVIDENCE = Object.freeze(['package.json','package-lock.json','sdk-integrity.json','registry-metadata.json','signature-verification.json','dependency-tree.json','advisory-report.json','verification-summary.json']);
export function verifyEvidence(root, names=EVIDENCE) {
  assert.deepEqual(readdirSync(root).sort(),[...names,'SHA256SUMS'].sort());
  const expected=[...names].sort().map(name=>`${digest(safeFile(root,name))}  ${name}`).join('\n')+'\n';
  assert.equal(safeFile(root,'SHA256SUMS').toString('utf8'),expected);
}
export function withScratch(root, action) {
  const dir=mkdtempSync(join(root,'work-'));
  try { return action(dir); } finally { rmSync(dir,{recursive:true,force:true}); }
}
export function chooseVersion(metadata, now=Date.now()) {
  assert.ok(Array.isArray(metadata.versions));
  const candidates=metadata.versions.filter(v=>exact.test(v)&&v.startsWith('2.')&&Number.isFinite(Date.parse(metadata.time?.[v]))&&now-Date.parse(metadata.time[v])>=7*86400000);
  candidates.sort((a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);return y[0]-x[0]||y[1]-x[1]||y[2]-x[2];});
  assert.ok(candidates.length,'No mature stable SDK release');
  return candidates[0];
}
function json(path) { return JSON.parse(readFileSync(path,'utf8')); }
function put(root,name,value) { writeFileSync(join(root,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'}); }
function npmRun(args,cwd,home,cache,accepted=[0]) {
  const env={PATH:process.env.PATH,HOME:home,CI:'true',NO_COLOR:'1',LC_ALL:'C',NPM_CONFIG_REGISTRY:REGISTRY,NPM_CONFIG_IGNORE_SCRIPTS:'true',NPM_CONFIG_USERCONFIG:join(home,'empty-user.npmrc'),NPM_CONFIG_GLOBALCONFIG:join(home,'empty-global.npmrc'),NPM_CONFIG_CACHE:cache,NPM_CONFIG_FETCH_RETRIES:'1',NPM_CONFIG_FETCH_TIMEOUT:'30000',NPM_CONFIG_STRICT_SSL:'true',GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0'};
  const result=spawnSync('npm',args,{cwd,env,encoding:'utf8',timeout:180000,maxBuffer:32*1024*1024});
  assert.ok(!result.error&&accepted.includes(result.status),`npm ${args[0]} failed (status ${result.status??'unavailable'})`);
  return result.stdout;
}
function inventory(root,lock,baseline,audit) {
  const installed=[],omittedOptional=[],withoutProvenance=[];
  for(const [path,entry] of Object.entries(lock.packages)) {
    if(!path)continue;
    if(!existsSync(join(root,path))) { assert.ok(entry.optional,`Required package missing: ${path}`);omittedOptional.push(path);continue; }
    const manifest=JSON.parse(safeFile(root,path+'/package.json'));
    assert.equal(manifest.name,path.split('node_modules/').at(-1));
    assert.equal(manifest.version,entry.version);
    if(!Object.hasOwn(baseline.packages,path)) for(const hook of ['preinstall','install','postinstall']) assert.ok(!manifest.scripts?.[hook],`Unexpected lifecycle hook: ${path}`);
    installed.push({path,name:manifest.name,version:manifest.version,integrity:entry.integrity});
    if(!audit.verified.some(v=>v.location===path&&v.name===manifest.name&&v.version===manifest.version&&v.attestationBundles?.some(a=>a.predicateType==='https://slsa.dev/provenance/v1'))) withoutProvenance.push(path);
  }
  return {installed,omittedOptional,withoutProvenance};
}
function acquire(source,root) {
  checkContext(process.env);
  assert.match(process.env.GITHUB_RUN_ID,/^\d+$/);assert.match(process.env.GITHUB_RUN_ATTEMPT,/^\d+$/);
  assert.equal(resolve(root),resolve(process.env.RUNNER_TEMP,`issue-114-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`));
  assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),process.env.GITHUB_SHA);
  assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD^'],{encoding:'utf8'}).trim(),BASE);
  const expected=['.github/workflows/temporary-sdk-verification.yml','docs/temporary-sdk-verification.md','scripts/verify-sdk-dependency.mjs','tests/sdk-dependency-verification.test.mjs'];
  assert.deepEqual(execFileSync('git',['-C',source,'diff','--name-only',BASE,'HEAD'],{encoding:'utf8'}).trim().split('\n').sort(),expected.sort());
  const baseline=json(join(source,'package-lock.json')), manifest=json(join(source,'package.json'));
  const evidence=join(root,'evidence');mkdirSync(evidence);
  return withScratch(root,work=>{
    const home=join(work,'home'),first=join(work,'first'),second=join(work,'second'),cache1=join(work,'cache1'),cache2=join(work,'cache2');
    for(const dir of [home,first,second,cache1,cache2])mkdirSync(dir);
    for(const file of ['empty-user.npmrc','empty-global.npmrc'])writeFileSync(join(home,file),'');
    const npm=(args,cwd=first,cache=cache1,accepted)=>npmRun(args,cwd,home,cache,accepted);
    console.log('W-02: discover mature stable SDK release');
    const versions=JSON.parse(npm(['view',SDK,'versions','time','--json']));
    const version=chooseVersion(versions),published=versions.time[version];checkVersion(version,published);
    const metadata=JSON.parse(npm(['view',`${SDK}@${version}`,'name','version','dist','repository','engines','--json']));
    assert.equal(metadata.name,SDK);assert.equal(metadata.version,version);assert.match(metadata.dist?.integrity,sri);
    assert.ok(['git+'+UPSTREAM+'.git','git+'+UPSTREAM,UPSTREAM+'.git',UPSTREAM].includes(metadata.repository?.url));
    const tarurl=new URL(metadata.dist.tarball);assert.equal(tarurl.origin,new URL(REGISTRY).origin);assert.ok(!tarurl.username&&!tarurl.password&&!tarurl.search&&!tarurl.hash);
    assert.equal(new URL(metadata.dist.attestations?.url).origin,new URL(REGISTRY).origin);
    console.log('W-03: generate candidate lockfile and validate dependency graph');
    for(const file of ['package.json','package-lock.json'])copyFileSync(join(source,file),join(first,file));
    npm(['install','--save-dev','--save-exact','--package-lock-only','--ignore-scripts','--no-audit','--no-fund',`${SDK}@${version}`]);
    const candidate=json(join(first,'package.json')),lock=json(join(first,'package-lock.json'));
    assert.deepEqual(candidate,{...manifest,devDependencies:{...manifest.devDependencies,[SDK]:version}});
    const entry=checkLock(baseline,lock,version);assert.equal(entry.integrity,metadata.dist.integrity);assert.equal(entry.resolved,metadata.dist.tarball);
    console.log('W-04: clean install and verify registry signatures, provenance and advisories');
    const ci=['ci','--ignore-scripts','--no-audit','--no-fund'];npm(ci);
    assert.deepEqual(json(join(first,'package-lock.json')),lock);
    const audit=JSON.parse(npm(['audit','signatures','--json','--include-attestations']));
    const provenance=checkAudit(audit,version,entry.integrity);
    const advisories=JSON.parse(npm(['audit','--json','--audit-level=moderate'],first,cache1,[0,1]));checkAdvisories(advisories);
    const deps=inventory(first,lock,baseline,audit);
    const sdkPath='node_modules/'+SDK;
    const sdkManifest=JSON.parse(safeFile(first,sdkPath+'/package.json'));
    assert.ok([sdkManifest.unpkg,sdkManifest.jsdelivr].some(v=>typeof v==='string'&&v.replace(/^\.\//,'')===BROWSER),'Official browser entry missing');
    console.log('W-05: verify independent tarball bytes and reproduce clean installation');
    const packed=JSON.parse(npm(['pack','--ignore-scripts','--json','--pack-destination',work,`${SDK}@${version}`],second,cache2));
    assert.equal(packed.length,1);assert.equal(packed[0].integrity,entry.integrity);
    assert.equal(packed[0].filename,basename(packed[0].filename));
    const tarball=safeFile(work,packed[0].filename);assert.equal('sha512-'+digest(tarball,'sha512','base64'),entry.integrity);
    const tarpath=join(work,packed[0].filename),member='package/'+BROWSER;
    const members=execFileSync('tar',['-tzf',tarpath],{encoding:'utf8',maxBuffer:16*1024*1024,timeout:30000}).split('\n');
    assert.equal(members.filter(x=>x===member).length,1);
    const extracted=execFileSync('tar',['-xOzf',tarpath,'--',member],{maxBuffer:16*1024*1024,timeout:30000});
    const installed=safeFile(first,sdkPath+'/'+BROWSER);
    const sha256=verifyBytes(tarball,installed,extracted,entry.integrity);
    for(const file of ['package.json','package-lock.json'])copyFileSync(join(first,file),join(second,file));
    npm(ci,second,cache2);assert.deepEqual(json(join(second,'package-lock.json')),lock);
    assert.deepEqual(safeFile(second,sdkPath+'/'+BROWSER),installed);
    assert.deepEqual(inventory(second,lock,baseline,audit),deps);
    console.log('W-06: write restricted evidence');
    for(const file of ['package.json','package-lock.json'])copyFileSync(join(first,file),join(evidence,file));
    put(evidence,'sdk-integrity.json',{name:SDK,version,browserPath:BROWSER,sha256,packageIntegrity:entry.integrity,sourceCommit:provenance.workflow.sourceCommit});
    put(evidence,'registry-metadata.json',{...metadata,published});put(evidence,'signature-verification.json',audit);
    put(evidence,'dependency-tree.json',deps);put(evidence,'advisory-report.json',advisories);
    put(evidence,'verification-summary.json',{baseline:BASE,commit:process.env.GITHUB_SHA,runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,node:process.version,npm:npm(['--version']).trim(),version,provenance,reproducible:true,tests:'required successful preceding workflow step',gates:'passed; independent artifact and source review pending'});
    writeEvidence(evidence,EVIDENCE);verifyEvidence(evidence);
    console.log(`SDK candidate ${version} verified; independent evidence review still required`);
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { assert.equal(process.argv.length,4);acquire(resolve(process.argv[2]),resolve(process.argv[3])); }
  catch(error) { console.error('SDK verification failed:',String(error.message).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,240));process.exitCode=1; }
}
