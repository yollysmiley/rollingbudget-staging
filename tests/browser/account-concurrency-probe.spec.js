import { test, expect } from '@playwright/test';
import { openDevice, loadProbeAssets } from '../live/account-concurrency.mjs';

// Deliberately synthetic SDK: validates the real browser bootstrap and request guard,
// not the deferred upstream SDK contract. No external network is permitted.
const sdk = `window.supabase={createClient(origin,key,options){
  return {from(table){const params=new URLSearchParams();let method='GET',body;const query={
    update(value){method='PATCH';body=value;return query;},
    delete(){method='DELETE';return query;},
    select(value){params.set('select',value);return query;},
    eq(name,value){params.set(name,'eq.'+value);return query;},
    then(resolve,reject){return (async()=>{
      const token=await options.accessToken();
      const response=await options.global.fetch(origin+'/rest/v1/'+table+'?'+params,{
        method,body:body?JSON.stringify(body):undefined,
        headers:{apikey:key,authorization:'Bearer '+token,...(method==='GET'?{}:{prefer:'return=representation','content-type':'application/json'})}
      });
      return {data:await response.json(),error:null};
    })().then(resolve,reject);}
  };return query;}};
}};`;
test('account probe opens isolated offline browser contexts and rejects external requests',async({browser})=>{
  const assets=await loadProbeAssets();
  assets.set('/synthetic-sdk.js',sdk);
  const devices=[];
  try {
    for(const [id,token,witness] of [['synthetic-owner','synthetic-a',false],['synthetic-owner','synthetic-b',false],['synthetic-witness','synthetic-c',true]]){
      devices.push(await openDevice(browser,{user:{id},access_token:token},witness,'synthetic-owner','sb_publishable_synthetic',assets,true));
    }
    expect(browser.contexts()).toHaveLength(3);
    const item={id:'integration-'+'a'.repeat(32)+'-'+'b'.repeat(32)};
    item.names=['Concurrency ','Renamed ','Retried '].map(prefix=>prefix+item.id);
    for(const device of devices) await device.allow(item);
    expect(await devices[2].call('update',{id:item.id})).toMatchObject({ok:false,kind:'error',writes:[]});
    expect(await devices[0].call('load')).toMatchObject({ok:false,kind:'error',writes:[]});
    expect(await devices[2].call('foreign',{id:item.id})).toMatchObject({ok:false,kind:'error',writes:[]});
  } finally {
    const outcomes=await Promise.allSettled(devices.map(device=>device.close()));
    expect(outcomes.filter(x=>x.status==='rejected').length).toBeGreaterThanOrEqual(2);
    expect(browser.contexts()).toHaveLength(0);
  }
});
test('synthetic browser mode rejects non-synthetic credentials before context creation',async({browser})=>{
  await expect(openDevice(browser,{user:{id:'real'},access_token:'real'},false,'real','sb_publishable_synthetic',new Map(),true)).rejects.toThrow('Synthetic identity required');
  expect(browser.contexts()).toHaveLength(0);
});

test('offline browser mutation barrier holds releases and cancels guarded writes',async({browser})=>{
  const assets=await loadProbeAssets();
  assets.set('/synthetic-sdk.js',sdk);
  const id='integration-'+'c'.repeat(32)+'-'+'d'.repeat(32);
  const names=['Concurrency ','Renamed ','Retried '].map(prefix=>prefix+id);
  let row={id,name:names[0],included:true,updated_at:'2025-01-01T00:00:00.000Z'};
  let writes=0;
  const device=await openDevice(browser,{user:{id:'synthetic-owner'},access_token:'synthetic-a'},false,'synthetic-owner','sb_publishable_synthetic',assets,true,async({url,method,body})=>{
    const query=new URL(url).searchParams;
    expect(query.get('user_id')).toBe('eq.synthetic-owner');
    if(method==='GET')return [row];
    expect(method).toBe('PATCH');
    expect(query.get('id')).toBe('eq.'+id);
    expect(query.get('updated_at')).toBe('eq.'+row.updated_at);
    writes++;
    row={...row,...body};
    return [{id}];
  });
  try {
    await device.allow({id,names});
    const initial=await device.call('load');
    expect(initial.ok).toBe(true);
    const hold=device.arm({method:'PATCH',id,revision:row.updated_at});
    const pending=device.call('update',{id,catalog:initial.value,patch:{name:names[1]}});
    await hold.reached();
    expect(writes).toBe(0);
    hold.release();
    expect(await pending).toMatchObject({ok:true,writes:[{method:'PATCH',count:1,identity:true}]});
    hold.dispose();
    expect(writes).toBe(1);
    const latest=await device.call('load');
    const cancelled=device.arm({method:'PATCH',id,revision:row.updated_at});
    const second=device.call('update',{id,catalog:latest.value,patch:{name:names[2]}});
    await cancelled.reached();
    cancelled.cancel();
    expect(await second).toMatchObject({ok:false,kind:'error',writes:[]});
    cancelled.dispose();
    expect(writes).toBe(1);
    expect(row.name).toBe(names[1]);
  } finally {await device.close();}
  expect(browser.contexts()).toHaveLength(0);
});

test('offline browser rejects malformed mutation contracts before dispatch',async({browser})=>{
  const id='integration-'+'e'.repeat(32)+'-'+'f'.repeat(32);
  const names=['Concurrency ','Renamed ','Retried '].map(prefix=>prefix+id);
  const row={id,name:names[0],included:true,updated_at:'2025-01-01T00:00:00.000Z'};
  for(const alteration of [
    "params.set('user_id','eq.synthetic-other')",
    "params.delete('updated_at')",
    "params.append('updated_at','eq.2025-01-01T00:00:00.000Z')",
    "params.set('id','eq.unregistered')",
    "params.set('select','*')",
    "params.set('limit','1')",
    "body.updated_at='2020-01-01T00:00:00.000Z'",
    "body.name='unapproved'"
  ]){
    const assets=await loadProbeAssets();
    assets.set('/synthetic-sdk.js',sdk.replace('const token=await options.accessToken();','if(method===\'PATCH\'){'+alteration+';} const token=await options.accessToken();'));
    let writes=0;
    const device=await openDevice(browser,{user:{id:'synthetic-owner'},access_token:'synthetic-a'},false,'synthetic-owner','sb_publishable_synthetic',assets,true,async({method})=>{
      if(method==='GET')return [row];
      writes++;return [{id}];
    });
    try {
      await device.allow({id,names});
      const initial=await device.call('load');
      expect(initial.ok).toBe(true);
      expect(await device.call('update',{id,catalog:initial.value,patch:{name:names[1]}}),alteration).toMatchObject({ok:false,kind:'error',writes:[]});
      expect(writes).toBe(0);
    } finally {await device.close();}
  }
  expect(browser.contexts()).toHaveLength(0);
});

test('offline browser rejects forbidden mutation headers before dispatch',async({browser})=>{
  const id='integration-'+'1'.repeat(32)+'-'+'2'.repeat(32);
  const names=['Concurrency ','Renamed ','Retried '].map(prefix=>prefix+id);
  const row={id,name:names[0],included:true,updated_at:'2025-01-01T00:00:00.000Z'};
  for(const [header,value] of [['range','0-0'],['content-profile','private'],['x-http-method-override','DELETE'],['prefer','return=minimal'],['authorization','Bearer synthetic-other'],['apikey','wrong']]){
    const assets=await loadProbeAssets();
    assets.set('/synthetic-sdk.js',sdk.replace("'content-type':'application/json'","'content-type':'application/json',"+JSON.stringify(header)+":"+JSON.stringify(value)));
    let writes=0;
    const device=await openDevice(browser,{user:{id:'synthetic-owner'},access_token:'synthetic-a'},false,'synthetic-owner','sb_publishable_synthetic',assets,true,async({method})=>{
      if(method==='GET')return [row];
      writes++;return [{id}];
    });
    try {
      await device.allow({id,names});
      const initial=await device.call('load');
      expect(initial.ok).toBe(true);
      expect(await device.call('update',{id,catalog:initial.value,patch:{name:names[1]}}),header).toMatchObject({ok:false,kind:'error',writes:[]});
      expect(writes).toBe(0);
    } finally {await device.close();}
  }
  expect(browser.contexts()).toHaveLength(0);
});

test('closing offline browser cancels a held mutation before dispatch',async({browser})=>{
  const assets=await loadProbeAssets();
  assets.set('/synthetic-sdk.js',sdk);
  const id='integration-'+'3'.repeat(32)+'-'+'4'.repeat(32);
  const names=['Concurrency ','Renamed ','Retried '].map(prefix=>prefix+id);
  const row={id,name:names[0],included:true,updated_at:'2025-01-01T00:00:00.000Z'};
  let writes=0;
  const device=await openDevice(browser,{user:{id:'synthetic-owner'},access_token:'synthetic-a'},false,'synthetic-owner','sb_publishable_synthetic',assets,true,async({method})=>{
    if(method==='GET')return [row];
    writes++;return [{id}];
  });
  let closed=false;
  try {
    await device.allow({id,names});
    const initial=await device.call('load');
    expect(initial.ok).toBe(true);
    const hold=device.arm({method:'PATCH',id,revision:row.updated_at});
    const pending=device.call('update',{id,catalog:initial.value,patch:{name:names[1]}});
    await hold.reached();
    await device.close();
    closed=true;
    expect(await pending).toMatchObject({ok:false,kind:'error',writes:[]});
    expect(writes).toBe(0);
    await expect(device.call('load')).rejects.toThrow('Account probe closed');
  } finally {if(!closed)await device.close();}
  expect(browser.contexts()).toHaveLength(0);
});
