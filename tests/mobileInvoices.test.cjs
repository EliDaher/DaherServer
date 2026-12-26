require("ts-node/register/transpile-only");
const { test, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const axios = require("axios");
let db, invoice, sent, uncertain, failLogs;
function stub(name, exports) {
  const filename = require.resolve(name);
  require.cache[filename] = { filename, loaded: true, exports };
}
stub("../firebaseConfig.js", { database: {} });
const read = (path) => path.split("/").reduce((o, k) => o?.[k], db);
const write = (path, value) => {
  const parts = path.split("/"),
    key = parts.pop();
  const parent = parts.reduce((o, k) => (o[k] ??= {}), db);
  if (value === null) delete parent[key];
  else parent[key] = value?.delta ? (parent[key] || 0) + value.delta : value;
};
stub("firebase/database", {
  ref: (_, path = "") => path,
  increment: (delta) => ({ delta }),
  get: async (path) => ({ val: () => read(path) }),
  runTransaction: async (path, fn) => {
    const next = fn(structuredClone(read(path) ?? null));
    if (next !== undefined) write(path, next);
    return {
      committed: next !== undefined,
      snapshot: { val: () => read(path) },
    };
  },
  update: async (path, changes) => {
    if (!path && failLogs === true) throw Error("test write failure");
    for (const [k, v] of Object.entries(changes))
      write(path ? path + "/" + k : k, v);
    if (!path && failLogs === "after") throw Error("lost acknowledgement");
  },
});
const invoiceConfig = {
  url: "https://invoice.test",
  socketUrl: "https://socket.test",
  email: "fixture",
  password: "test",
  awaitingStart: "جاري التسديد",
  startedStatus: "قيد التنفيذ",
  actionsVerified: false,
};
stub("../src/services/mobileInvoices.config", { invoiceConfig });
axios.create = () => ({
  post: async (url, body) => {
    assert.equal(url, "https://invoice.test/api/login");
    assert.deepEqual(body, { email: "fixture", password: "test" });
    return { data: { token: "fixture" } };
  },
  request: async (config) => {
    assert.equal(config.headers.Authorization, "Bearer fixture");
    if (config.method === "GET") return { data: [invoice] };
    sent.push(config);
    if (uncertain) throw Error("lost reply");
    if (config.url.endsWith("/start/x")) invoice.status = "قيد التنفيذ";
    return { data: { success: true } };
  },
});
const { postConfirmed } = require("../src/services/invoicePosting");
const router = require("../src/routes/mobileInvoices").default;
const app = express();
app.use(
  express.json(),
  (req, res, next) => {
    res.locals.employee = req.headers.employee || "alice";
    res.locals.mobileUid = "u";
    next();
  },
  router,
);
const server = app.listen(0, "127.0.0.1");
after(() => server.close());
beforeEach(() => {
  invoiceConfig.actionsVerified = true;
  db = { companies: { c: { name: "Demo", balance: 1000 } } };
  sent = [];
  uncertain = false;
  failLogs = false;
  invoice = {
    _id: "x",
    status: "جاري التسديد",
    landline: "012",
    amount: 100,
    company: "Demo",
    email: "test@example.org",
    createdAt: "2026-01-01",
  };
});
async function call(action, body, employee = "alice") {
  return fetch(
    "http://127.0.0.1:" +
      server.address().port +
      (action ? "/x/" + action : "/"),
    {
      method: action ? "POST" : "GET",
      headers: { "Content-Type": "application/json", employee },
      body: JSON.stringify(body),
    },
  );
}
const row = async (employee) =>
  (await (await call(undefined, undefined, employee)).json()).items[0];
test("read only until verified; invalid snapshots do not appear empty", async () => {
  invoiceConfig.actionsVerified = false;
  const snapshot = await (await call()).json();
  assert.equal(snapshot.items.length, 1);
  assert.equal(snapshot.socketUrl, invoiceConfig.socketUrl);
  assert.equal(snapshot.enabled, false);
  assert.deepEqual(snapshot.items[0].allowed, []);
  assert.equal(JSON.stringify(snapshot).includes("fixture"), false);
  assert.equal((await call("start", {})).status, 409);
  invoice.amount = "invalid";
  assert.equal((await call()).status, 502);
  assert.equal(sent.length, 0);
});
test("start, ownership, stale revision, concurrent confirmation and bookkeeping", async () => {
  const initial = await row();
  assert.deepEqual(initial.allowed, ["start"]);
  assert.equal((await call("confirm", initial)).status, 409);
  assert.equal((await call("start", initial)).status, 200);
  assert.deepEqual((await row("bob")).allowed, []);
  assert.equal((await call("confirm", initial)).status, 409);
  const current = await row();
  assert.equal((await call("confirm", current, "bob")).status, 409);
  const responses = await Promise.all([
    call("confirm", current),
    call("confirm", current),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(sent.length, 2);
  assert.equal(db.companies.c.balance, 900);
  assert.equal(db.user.u.operationsCount.POSInvoice, 1);
  assert.equal(
    Object.values(db.profitLogs.posInvoices)[0].mobile_x.profitAmount,
    5,
  );
  assert.equal(Object.values(db.balanceLogs)[0].mobile_x.beforeBalance, 1000);
  assert.equal(db.mobileInvoiceActions.x.state, "confirmed");
  await assert.rejects(postConfirmed("x"));
});
test("reject needs a reason and ignores client amount/email", async () => {
  invoice.status = "قيد التنفيذ";
  const current = await row();
  assert.equal((await call("reject", { ...current, reason: " " })).status, 400);
  assert.equal(
    (
      await call("reject", {
        revision: current.revision,
        amount: 1,
        email: "wrong",
        reason: "  خطأ  ",
      })
    ).status,
    200,
  );
  assert.deepEqual(sent[0].data, {
    email: invoice.email,
    amount: 100,
    reason: "خطأ",
  });
  assert.equal(db.companies.c.balance, 1000);
  assert.equal(db.profitLogs, undefined);
});
test("unknown upstream result blocks replay and debit", async () => {
  invoice.status = "قيد التنفيذ";
  uncertain = true;
  const current = await row();
  for (let i = 0; i < 2; i++)
    assert.equal((await call("confirm", current)).status, 409);
  assert.equal(sent.length, 1);
  assert.equal(db.companies.c.balance, 1000);
});
test("receipt survives log failure; recovery never repeats debit", async () => {
  invoice.status = "قيد التنفيذ";
  failLogs = true;
  assert.equal((await call("confirm", await row())).status, 503);
  assert.equal(db.companies.c.balance, 900);
  failLogs = false;
  assert.equal(db.mobileInvoiceActions.x.state, "posting");
  await postConfirmed("x");
  assert.equal(db.companies.c.balance, 900);
  assert.equal(db.user.u.operationsCount.POSInvoice, 1);
  assert.equal(sent.length, 1);
});
test("an unknown state is read only; missing company prevents confirmation", async () => {
  invoice.status = "unknown";
  assert.deepEqual((await row()).allowed, []);
  invoice.status = "قيد التنفيذ";
  db.companies = {};
  assert.equal((await call("confirm", await row())).status, 409);
  assert.equal(sent.length, 0);
});
test("lost acknowledgement after the batch cannot duplicate the debit or counter", async () => {
  invoice.status = "قيد التنفيذ";
  failLogs = "after";
  const current = await row();
  assert.equal((await call("confirm", current)).status, 200);
  assert.equal((await call("confirm", current)).status, 409);
  assert.equal(db.companies.c.balance, 900);
  assert.equal(db.user.u.operationsCount.POSInvoice, 1);
});
