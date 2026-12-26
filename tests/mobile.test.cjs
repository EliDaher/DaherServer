require("ts-node/register/transpile-only");
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { randomUUID } = require("crypto");
const { isLow } = require("../src/services/mobileRules");
const db = new Map();
let listener;
const http = global.fetch;
const sent = [];
global.fetch = async (url, opts) => {
  if (!String(url).startsWith("https://exp.host/")) throw Error("Provider calls disabled");
  sent.push(JSON.parse(opts.body));
  return {ok:true,json:async()=>({data:{status:"ok"}})};
};
const user = { username: "test", password: "demo", role: "employee" };
function stub(name, exports) {
  const filename = require.resolve(name);
  require.cache[filename] = { filename, loaded: true, exports };
}
stub("../src/services/mobileInvoices.config", {invoiceConfig:{email:"",password:""}});
stub("../firebaseConfig.js", { database: {} });
stub("firebase/database", {
  onValue: (_, fn) => {listener=fn},
  ref: (_, path) => path,
  query: (x) => x,
  orderByChild: () => {},
  equalTo: () => {},
  get: async (path) => ({
    exists: () => path === "user" || db.has(path),
    val: () => (path === "user" ? { id: user } : db.get(path)),
  }),
  runTransaction: async (path, fn) => {
    const value = fn(db.get(path) ?? null);
    if (value !== undefined) db.set(path, value);
    return { committed: value !== undefined, snapshot: { val: () => value } };
  },
});
process.env.SYRIATEL_CASH_ACCOUNTS = JSON.stringify([
  { id: "1", name: "test", gsm: "0900000000", pin_code: "not-public" },
]);
process.env.MTN_CASH_ACCOUNTS = "[]";
process.env.APISYRIA_API_KEY = "test";
const app = express();
app.use(express.json(), require("../src/routes/mobile.routes").default);
const server = app.listen(0, "127.0.0.1");
after(() => server.close());
let token;
async function call(path, body) {
  return http("http://127.0.0.1:" + server.address().port + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
}
test("alert threshold and recovery", () => {
  let active = false,
    count = 0;
  for (const n of [120, 100, 80, 100, 110, 95]) {
    const low = isLow(n, 100);
    if (low && !active) count++;
    active = low;
  }
  assert.equal(count, 2);
  assert.equal(isLow(0, 0), false);
});
test("monitor sends one push per crossing, including after a restart", async () => {
  const {watchBalances}=require("../src/services/mobileAlerts");
  db.set("mobileDevices",{active:{employee:"test",token:"test",until:Date.now()+10000},
    expired:{employee:"test",token:"old",until:0}});
  const emit=balance=>listener({forEach:cb=>cb({key:"x",val:()=>({balance,balanceLimit:100,name:"demo"})})});
  watchBalances();
  for(const n of [120,100,80,100])emit(n);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.length,1);
  watchBalances();
  for(const n of [95,110,95])emit(n);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent.map(s=>s.to),["test","test"]);
});
test("staff authentication, source privacy and fenced delayed request", async () => {
  assert.equal((await call("/pending")).status, 401);
  assert.equal((await call("/sources")).status, 401);
  const login = await (await call("/login", user)).json();
  assert.deepEqual(Object.keys(login).sort(), ["role", "token", "username"]);
  token = login.token;
  assert.equal((await call("/pending")).status, 503);
  user.role = "admin";
  assert.equal((await call("/pending")).status, 503);
  user.role = "employee";
  const config = await (await call("/sources")).json();
  assert.equal(config.accounts[0].pin_code, undefined);
  assert.ok(config.categories.includes("4.80"));
  const id = randomUUID();
  const status = () => call("/requests/" + id + "/check", {});
  assert.deepEqual(await (await status()).json(), { state: "rejected" });
  const replay = await call("/syriatel/recharge", {
    accountId: "1",
    target_gsm: "0912345678",
    category: "4.80",
    amountPaid: 100,
    paymentMethod: "cash",
    idempotency_key: id,
  });
  assert.equal(replay.status, 409);
  db.set("unitRequests/" + id, {
    state: "posted",
    sale: { employee: "other" },
  });
  assert.equal((await status()).status, 404);
  user.role = "dealer";
  assert.equal((await call("/pending")).status, 403);
  assert.equal((await call("/session")).status, 403);
  assert.equal((await call("/login", user)).status, 403);
});
