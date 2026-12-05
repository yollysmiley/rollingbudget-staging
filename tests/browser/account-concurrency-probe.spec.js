import { test, expect } from '@playwright/test';
import { openDevice, loadProbeAssets } from '../live/account-concurrency.mjs';

// Deliberately synthetic SDK: validates the real browser bootstrap and request guard,
// not the deferred upstream SDK contract. No external network is permitted.
const sdk = `window.supabase={createClient(origin,key,options){
  return {from(table){const params=new URLSearchParams();const query={
    select(value){params.set('select',value);return query;},
    eq(name,value){params.set(name,'eq.'+value);return query;},
    then(resolve,reject){return (async()=>{
      const token=await options.accessToken();
      const response=await options.global.fetch(origin+'/rest/v1/'+table+'?'+params,{
        headers:{apikey:key,authorization:'Bearer '+token}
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
