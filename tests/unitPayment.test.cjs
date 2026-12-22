// node --test tests/unitPayment.test.cjs
require("ts-node/register/transpile-only");
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const db = new Map();
let calls, reply, fail;
function stub(id, exports) {
  const filename = require.resolve(id);
  require.cache[filename] = { filename, loaded: true, exports };
}
stub("../firebaseConfig.js", { database: {} });
stub("firebase/database", {
  ref: (_, path = "") => path,
  increment: (n) => ({ increment: n }),
  get: async (path) => ({ val: () => db.get(path) }),
  runTransaction: async (path, fn) => {
    const value = fn(db.get(path) ?? null);
    if (value !== undefined) db.set(path, value);
    return { committed: value !== undefined };
  },
  update: async (path, values) => {
    if (!path && fail) {
      fail = false;
      throw Error("interrupted");
    }
    for (const [k, v] of Object.entries(values)) {
      const key = path ? path + "/" + k : k;
      db.set(key, v.increment ? (db.get(key) || 0) + v.increment : v);
    }
  },
});
process.env.MTN_CASH_ACCOUNTS = JSON.stringify([
  { id: "1", phone: "0900000000", name: "test", pin: "0000" },
]);
process.env.APISYRIA_API_KEY = "test";
global.fetch = async () => {
  calls++;
  return { ok: true, json: async () => reply };
};
const { rechargeMtn } = require("../src/controllers/mtn.controller");
const { rechargeSyriatel } = require("../src/controllers/syriatel.controller");
const { unitAuth, unitToken } = require("../src/services/unitPayment");
const body = () => ({
  accountId: "1",
  recipient: "0911111111",
  target_gsm: "0911111111",
  gsm: "0900000000",
  pin_code: "0000",
  kind: "prepaid",
  value: 100,
  category: "951.92",
  idempotency_key: randomUUID(),
  amountPaid: 1050,
  paymentMethod: "cash",
  employee: "wrong",
});
async function send(payload, handler = rechargeMtn) {
  const res = {
    locals: { employee: "staff" },
    status(n) {
      this.code = n;
      return this;
    },
    json(v) {
      this.body = v;
    },
  };
  await handler({ body: payload }, res);
  return res;
}
beforeEach(() => {
  db.clear();
  calls = 0;
  fail = false;
  reply = { success: true, data: { stage: "done" } };
});
const entries = (prefix) =>
  [...db.entries()].filter(([k]) => k.startsWith(prefix));
test("only signed sessions supply the employee", () => {
  const res = {
    locals: {},
    status(n) {
      this.code = n;
      return this;
    },
    json() {},
  };
  unitAuth({ headers: {} }, res, () => assert.fail());
  assert.equal(res.code, 401);
  unitAuth(
    { headers: { authorization: "Bearer " + unitToken("staff", "employee") } },
    res,
    () => {
      res.ok = true;
    },
  );
  assert.ok(res.ok);
  assert.equal(res.locals.employee, "staff");
});
test("reject incomplete payments before provider call", async () => {
  for (const bad of [
    { amountPaid: 0 },
    { amountPaid: null },
    { paymentMethod: null },
    { paymentMethod: "debt", debtor: "  " },
  ]) {
    assert.equal((await send({ ...body(), ...bad })).code, 400);
  }
  assert.equal(calls, 0);
});
for (const [name, handler, kind] of [
  ["syriatel", rechargeSyriatel, "prepaid"],
  ["MTN", rechargeMtn, "prepaid"],
  ["MTN bill", rechargeMtn, "postpaid"],
]) {
  test(
    name +
      " cash posts entered amount once despite interrupted write and duplicate",
    async () => {
      const b = { ...body(), kind };
      fail = true;
      assert.equal((await send(b, handler)).code, 200);
      assert.equal((await send(b, handler)).code, 409);
      assert.equal(calls, 1);
      assert.equal(entries("dailyTotal/").length, 1);
      const [path, sale] = entries("dailyTotal/")[0];
      assert.equal(sale.amount, 1050);
      assert.equal(sale.employee, "staff");
      assert.equal(
        db.get(
          "billCategoryTotals/" + path.split("/")[1] + "/staff/unitsTotal",
        ),
        1050,
      );
      assert.equal(entries("unitDebt/").length, 0);
    },
  );
  test(name + " debt never touches cash", async () => {
    const b = { ...body(), kind, paymentMethod: "debt", debtor: " Ali " };
    assert.equal((await send(b, handler)).code, 200);
    const d = db.get("unitDebt/" + b.idempotency_key);
    assert.deepEqual(
      [d.amount, d.debtor, d.employee, d.recipient, d.kind],
      [1050, "Ali", "staff", b.recipient, kind],
    );
    assert.equal(
      entries("dailyTotal/").length + entries("billCategoryTotals/").length,
      0,
    );
  });
}
test("rejection and uncertain responses do not post", async () => {
  for (const handler of [rechargeMtn, rechargeSyriatel]) {
    for (const response of [
      null,
      { success: false, data: { stage: "rejected" } },
    ]) {
      reply = response;
      await send(body(), handler);
    }
  }
  reply = { success: true, data: { stage: "unknown" } };
  await send(body());
  assert.equal(
    entries("dailyTotal/").length +
      entries("unitDebt/").length +
      entries("billCategoryTotals/").length,
    0,
  );
});
