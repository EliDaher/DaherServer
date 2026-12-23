import { Router } from "express";
import {
  get,
  ref,
  runTransaction,
  query,
  orderByChild,
  equalTo,
} from "firebase/database";
import { login } from "../controllers/auth.controller";
import { unitAuth } from "../services/unitPayment";
import { getAllCompaniesBalances } from "../controllers/companyBalance.controller";
import {
  accounts,
  getMtnBalance,
  rechargeMtn,
} from "../controllers/mtn.controller";
import {
  CATEGORIES,
  getSyriatelBalance,
  rechargeSyriatel,
} from "../controllers/syriatel.controller";
import { device } from "../services/mobileAlerts";
const { database } = require("../../firebaseConfig.js");
const router = Router();
type Source = { id: string; name: string; gsm: string; pin_code: string };
function sources(): Source[] {
  try {
    return JSON.parse(process.env.SYRIATEL_CASH_ACCOUNTS || "[]").filter(
      (a: Source) =>
        ["1", "2"].includes(a.id) &&
        typeof a.name === "string" &&
        /^09\d{8}$/.test(a.gsm) &&
        typeof a.pin_code === "string" &&
        a.pin_code.trim(),
    );
  } catch {
    return [];
  }
}
router.post("/login", (req, res) => {
  if (
    typeof req.body?.username !== "string" ||
    !req.body.username.trim() ||
    typeof req.body.password !== "string" ||
    !req.body.password
  )
    return res.sendStatus(400);
  res.locals.mobile = true;
  return login(req, res);
});
router.use(unitAuth, async (req, res, next) => {
  try {
    const users = await get(
      query(
        ref(database, "user"),
        orderByChild("username"),
        equalTo(res.locals.employee),
      ),
    );
    const user: any = Object.values(users.val() || {})[0];
    if (!user || !["admin", "employee"].includes(user.role))
      return res.sendStatus(403);
    res.locals.role = user.role;
    next();
  } catch {
    res.sendStatus(503);
  }
});
router.get("/session", (_, res) =>
  res.json({ username: res.locals.employee, role: res.locals.role }),
);
router.get("/companies", getAllCompaniesBalances);
router.get("/sources", (_, res) =>
  res.json({
    categories: Array.from(CATEGORIES),
    accounts: [
      ...accounts().map(({ id, name, phone }) => ({
        id,
        name,
        phone,
        provider: "mtn",
      })),
      ...sources().map(({ id, name, gsm }) => ({
        id,
        name,
        phone: gsm,
        provider: "syriatel",
      })),
    ],
  }),
);
router.get("/mtn/balance", getMtnBalance);
router.get("/syriatel/balance", (req, res) => {
  const source = sources().find((a) => a.id === req.query.accountId);
  if (!source) return res.sendStatus(400);
  Object.defineProperty(req, "query", { value: { gsm: source.gsm } });
  return getSyriatelBalance(req, res);
});
router.post("/mtn/recharge", rechargeMtn);
router.post("/syriatel/recharge", (req, res) => {
  const source = sources().find((a) => a.id === req.body?.accountId);
  if (!source) return res.sendStatus(400);
  req.body = { ...req.body, gsm: source.gsm, pin_code: source.pin_code };
  return rechargeSyriatel(req, res);
});
// Fence a late request before reporting that no reservation was made.
router.post("/requests/:id/check", async (req, res) => {
  const id = req.params.id;
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    return res.sendStatus(400);
  try {
    const entry = ref(database, "unitRequests/" + id);
    const existing = await get(entry);
    if (existing.exists()) {
      const record = existing.val();
      if (record?.sale?.employee !== res.locals.employee)
        return res.sendStatus(404);
      return res.json({ state: record.state });
    }
    const result = await runTransaction(
      entry,
      (current) =>
        current === null
          ? { sale: { employee: res.locals.employee }, state: "rejected" }
          : current,
      { applyLocally: false },
    );
    const record = result.snapshot.val();
    if (!result.committed || record?.sale?.employee !== res.locals.employee)
      return res.sendStatus(404);
    res.json({ state: record.state });
  } catch {
    res.sendStatus(503);
  }
});
router.post("/device", device);
export default router;
