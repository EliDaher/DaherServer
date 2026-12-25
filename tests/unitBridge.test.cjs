require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {randomBytes} = require('crypto');
const db = new Map();
function stub(id, exports) {
  const filename = require.resolve(id);
  require.cache[filename] = {filename, loaded:true, exports};
}
stub('../firebaseConfig.js',{database:{}});
stub('firebase/database',{
  ref:(_,path)=>path,
  get:async path=>({val:()=>db.get(path)}),
  runTransaction:async(path,fn)=>{
    const value = fn(db.get(path) ?? null);
    if(value !== undefined) db.set(path,value);
    return {committed:value!==undefined,snapshot:{val:()=>value}};
  },
});
const {unitBridge,classify} = require('../src/services/unitBridge');
const {queuedTransfer} = require('../src/services/unitQueue');
test('unconfirmed and ambiguous responses do not authorize a retry',()=>{
  for (const body of [null, {success:false}, {success:true,data:{stage:'unknown'}},
    {success:false,unknown:true,data:{stage:'rejected'}}])
    assert.equal(classify('mtn',200,body).state,'unknown');
  assert.equal(classify('mtn',422,{success:false,code:'INSUFFICIENT_BALANCE'}).state,'insufficient');
  assert.equal(classify('syriatel',502,{success:false}).state,'unknown');
  assert.equal(classify('mtn',422,{success:false,data:{stage:'rejected'}}).state,'manual');
});
test('shared FIFO prevents simultaneous calls',async()=>{
  const events=[];
  const job = n => queuedTransfer(async()=>{
    events.push(n);
    await new Promise(resolve=>setTimeout(resolve,10));
    events.push(-n);
  });
  await Promise.all([job(1),job(2)]);
  assert.deepEqual(events,[1,-1,2,-2]);
});
test('authenticated dispatch, account fallback, check-only fence and durable replay',async t=>{
  const http = global.fetch;
  const lines = ['1','2'].map(id=>({id,name:'test',phone:'090000000'+id,pin:'0000'}));
  process.env.MTN_CASH_ACCOUNTS = JSON.stringify(lines);
  process.env.SYRIATEL_CASH_ACCOUNTS = JSON.stringify(lines.map(a=>({id:a.id,gsm:a.phone,pin_code:a.pin})).reverse());
  process.env.APISYRIA_API_KEY='mock';
  const permits = new Map();
  const calls=[];
  let mode='normal';
  global.fetch = async (url,options)=>{
    if (url === 'https://paynet-1.onrender.com/api/payment/unit-verify') {
      const {permit,id,checkOnly} = JSON.parse(options.body);
      const order = permits.get(permit);
      if (!order || order.id !== id || order.checkOnly !== checkOnly) return {ok:false,status:403};
      permits.delete(permit);
      return {ok:true,json:async()=>order};
    }
    const mtn = url.includes('resource=mtn');
    const data = mtn ? JSON.parse(options.body) : Object.fromEntries(options.body);
    const phone = data.phone || data.gsm;
    calls.push(phone);
    if(mode==='timeout') throw Error('timeout');
    if(mode==='low' || phone===lines[0].phone)
      return {status:422,json:async()=>({success:false,code:'INSUFFICIENT_BALANCE',data:{stage:'rejected'}})};
    return {status:200,json:async()=>({success:true,data:{stage:'done',transaction_id:'sale1'}})};
  };
  const app = express();
  app.use(express.json(),unitBridge);
  const server = app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>{global.fetch=http;server.close();});
  const send = async (num,extra={},permit=randomBytes(32).toString('hex'),issue=true)=>{
    const id = String(num).padStart(24,'0');
    const checkOnly = extra.checkOnly || false;
    if (issue) permits.set(permit,{id,checkOnly,amount:1000,carrier:'mtn',phone:'0999999999',...extra});
    const response = await http('http://127.0.0.1:'+server.address().port+'/',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({id,permit,checkOnly,amount:999,phone:'0900000000'})
    });
    return response.ok ? response.json() : response.status;
  };
  assert.equal(await send(1,{},'bad',false),403);
  assert.equal(await send(1,{},'a'.repeat(64),false),403);
  assert.equal((await send(1)).state,'completed');
  assert.equal((await send(1)).receipt,'sale1');
  assert.equal(await send(1,{amount:500}),409);
  assert.deepEqual(calls,lines.map(a=>a.phone));
  assert.equal((await send(2,{checkOnly:true})).state,'manual');
  assert.equal((await send(2)).state,'manual');
  assert.equal(calls.length,2);
  mode='timeout';
  assert.equal((await send(3)).state,'unknown');
  assert.equal(calls.length,3);
  mode='low';
  assert.equal((await send(4,{carrier:'syriatel',amount:1.92})).state,'manual');
  assert.deepEqual(calls.slice(3),lines.map(a=>a.phone));
  assert.equal([...db.keys()].some(path=>/unitDebt|dailyTotal|billCategoryTotals/.test(path)),false);
});
