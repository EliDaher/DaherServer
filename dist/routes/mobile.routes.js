"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const syriatelSources_1 = require("../services/syriatelSources");
const mobileInvoices_1 = __importDefault(require("./mobileInvoices"));
const express_1 = require("express");
const database_1 = require("firebase/database");
const auth_controller_1 = require("../controllers/auth.controller");
const unitPayment_1 = require("../services/unitPayment");
const companyBalance_controller_1 = require("../controllers/companyBalance.controller");
const mtn_controller_1 = require("../controllers/mtn.controller");
const syriatel_controller_1 = require("../controllers/syriatel.controller");
const mobileAlerts_1 = require("../services/mobileAlerts");
const { database } = require("../../firebaseConfig.js");
const router = (0, express_1.Router)();
router.post("/login", (req, res) => {
    var _a;
    if (typeof ((_a = req.body) === null || _a === void 0 ? void 0 : _a.username) !== "string" ||
        !req.body.username.trim() ||
        typeof req.body.password !== "string" ||
        !req.body.password)
        return res.sendStatus(400);
    res.locals.mobile = true;
    return (0, auth_controller_1.login)(req, res);
});
router.use(unitPayment_1.unitAuth, (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const users = yield (0, database_1.get)((0, database_1.query)((0, database_1.ref)(database, "user"), (0, database_1.orderByChild)("username"), (0, database_1.equalTo)(res.locals.employee)));
        const user = Object.values(users.val() || {})[0];
        if (!user || !["admin", "employee"].includes(user.role))
            return res.sendStatus(403);
        res.locals.role = user.role;
        res.locals.mobileUid = Object.keys(users.val())[0];
        next();
    }
    catch (_a) {
        res.sendStatus(503);
    }
}));
router.use("/pending", mobileInvoices_1.default);
router.get("/session", (_, res) => res.json({ username: res.locals.employee, role: res.locals.role }));
router.get("/companies", companyBalance_controller_1.getAllCompaniesBalances);
router.get("/sources", (_, res) => res.json({
    categories: Array.from(syriatel_controller_1.CATEGORIES),
    accounts: [
        ...(0, mtn_controller_1.accounts)().map(({ id, name, phone }) => ({
            id,
            name,
            phone,
            provider: "mtn",
        })),
        ...(0, syriatelSources_1.sources)().map(({ id, name, gsm }) => ({
            id,
            name,
            phone: gsm,
            provider: "syriatel",
        })),
    ],
}));
router.get("/mtn/balance", mtn_controller_1.getMtnBalance);
router.get("/syriatel/balance", (req, res) => {
    const source = (0, syriatelSources_1.sources)().find((a) => a.id === req.query.accountId);
    if (!source)
        return res.sendStatus(400);
    Object.defineProperty(req, "query", { value: { gsm: source.gsm } });
    return (0, syriatel_controller_1.getSyriatelBalance)(req, res);
});
router.post("/mtn/recharge", mtn_controller_1.rechargeMtn);
router.post("/syriatel/recharge", (req, res) => {
    const source = (0, syriatelSources_1.sources)().find((a) => { var _a; return a.id === ((_a = req.body) === null || _a === void 0 ? void 0 : _a.accountId); });
    if (!source)
        return res.sendStatus(400);
    req.body = Object.assign(Object.assign({}, req.body), { gsm: source.gsm, pin_code: source.pin_code });
    return (0, syriatel_controller_1.rechargeSyriatel)(req, res);
});
// Fence a late request before reporting that no reservation was made.
router.post("/requests/:id/check", (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const id = req.params.id;
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
        return res.sendStatus(400);
    try {
        const entry = (0, database_1.ref)(database, "unitRequests/" + id);
        const existing = yield (0, database_1.get)(entry);
        if (existing.exists()) {
            const record = existing.val();
            if (((_a = record === null || record === void 0 ? void 0 : record.sale) === null || _a === void 0 ? void 0 : _a.employee) !== res.locals.employee)
                return res.sendStatus(404);
            return res.json({ state: record.state });
        }
        const result = yield (0, database_1.runTransaction)(entry, (current) => current === null
            ? { sale: { employee: res.locals.employee }, state: "rejected" }
            : current, { applyLocally: false });
        const record = result.snapshot.val();
        if (!result.committed || ((_b = record === null || record === void 0 ? void 0 : record.sale) === null || _b === void 0 ? void 0 : _b.employee) !== res.locals.employee)
            return res.sendStatus(404);
        res.json({ state: record.state });
    }
    catch (_c) {
        res.sendStatus(503);
    }
}));
router.post("/device", mobileAlerts_1.device);
exports.default = router;
