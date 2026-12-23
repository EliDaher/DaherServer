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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.markRejected = markRejected;
exports.unitToken = unitToken;
exports.unitAuth = unitAuth;
exports.listDebts = listDebts;
exports.parseSale = parseSale;
exports.ledgerUpdates = ledgerUpdates;
exports.reserveSale = reserveSale;
exports.postSale = postSale;
exports.settleDebt = settleDebt;
const crypto_1 = require("crypto");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const database_1 = require("firebase/database");
const { database } = require("../../firebaseConfig.js");
// Without a configured secret, sessions expire when this process restarts.
const fallback = (0, crypto_1.randomBytes)(32);
function markRejected(id) {
    return __awaiter(this, void 0, void 0, function* () {
        yield (0, database_1.update)((0, database_1.ref)(database, "unitRequests/" + id), { state: "rejected" });
    });
}
const sessionSecret = () => process.env.JWT_SECRET || fallback;
function unitToken(username, role) {
    return jsonwebtoken_1.default.sign({ username, role }, sessionSecret(), {
        expiresIn: "12h",
        audience: "units",
    });
}
function unitAuth(req, res, next) {
    var _a;
    try {
        const claims = jsonwebtoken_1.default.verify(((_a = req.headers.authorization) === null || _a === void 0 ? void 0 : _a.replace(/^Bearer /, "")) || "", sessionSecret(), { audience: "units" });
        if (typeof claims === "string" ||
            !["admin", "employee"].includes(claims.role) ||
            typeof claims.username !== "string" ||
            !claims.username ||
            /[.#$/\[\]]/.test(claims.username))
            return res.status(403).json({ message: "لا تملك صلاحية الوصول" });
        res.locals.employee = claims.username;
        res.locals.sessionExpiry = claims.exp;
    }
    catch (_b) {
        return res
            .status(401)
            .json({ message: "يرجى تسجيل الدخول مجددًا لتحديث جلسة الوحدات" });
    }
    next();
}
function listDebts(req, res) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            res.json(Object.values((yield (0, database_1.get)((0, database_1.ref)(database, "unitDebt"))).val() || {}));
        }
        catch (_a) {
            res.status(500).json({ message: "تعذر تحميل الديون" });
        }
    });
}
function parseSale(body, employee, provider) {
    const { idempotency_key: id, amountPaid: amount, paymentMethod: method, accountId, } = body;
    const debtor = method === "debt" && typeof body.debtor === "string"
        ? body.debtor.trim()
        : "";
    if (typeof id !== "string" ||
        !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !["cash", "debt"].includes(method) ||
        (method === "debt" && !debtor))
        return null;
    const syr = provider === "syriatel";
    return {
        id,
        employee,
        provider,
        accountId,
        amount,
        method,
        debtor,
        recipient: syr ? body.target_gsm : body.recipient,
        value: syr ? Number(body.category) : body.value,
        kind: syr ? "prepaid" : body.kind,
    };
}
function ledgerUpdates(sale, createdAt) {
    const { employee, id, amount } = sale;
    const date = createdAt.slice(0, 10);
    const changes = {
        ["unitRequests/" + id + "/state"]: "posted",
    };
    const record = Object.assign(Object.assign({}, sale), { createdAt, timestamp: date });
    if (sale.method === "debt")
        changes["unitDebt/" + id] = record;
    else
        Object.assign(changes, cashUpdates(sale, createdAt, date));
    return changes;
}
function cashUpdates(sale, createdAt, date, source) {
    const { employee, id, amount } = sale;
    const changes = {};
    const record = Object.assign(Object.assign({}, sale), { createdAt, timestamp: date });
    const label = source ? "سداد دين وحدات" : "وحدات";
    changes["dailyTotal/" + date + "/" + employee + "/" + id] = Object.assign(Object.assign(Object.assign({}, record), (source
        ? {
            originalEmployee: source.employee,
            originalCreatedAt: source.createdAt,
            debtId: id,
        }
        : {})), { description: label + " " + sale.recipient, details: [
            {
                category: "unitsTotal",
                customerName: source ? sale.debtor : "وحدات",
                customerNumber: sale.recipient,
                invoiceNumber: id,
                invoiceValue: amount,
                customerDetails: label +
                    " " +
                    sale.provider +
                    (source ? " · موظف الشحن: " + source.employee : ""),
            },
        ], categoryTotals: { unitsTotal: amount } });
    const base = "billCategoryTotals/" + date + "/" + employee + "/";
    for (const [key, value] of Object.entries({
        employee,
        date,
        updatedAt: createdAt,
        unitsTotal: (0, database_1.increment)(amount),
        total: (0, database_1.increment)(amount),
        operationCount: (0, database_1.increment)(1),
    }))
        changes[base + key] = value;
    return changes;
}
function reserveSale(req, res, provider) {
    return __awaiter(this, void 0, void 0, function* () {
        const sale = parseSale(req.body, res.locals.employee, provider);
        if (!sale) {
            res
                .status(400)
                .json({ message: "تحقق من طريقة الدفع والمبلغ واسم المدين" });
            return;
        }
        const request = (0, database_1.ref)(database, "unitRequests/" + sale.id);
        try {
            const result = yield (0, database_1.runTransaction)(request, (current) => (current === null ? { sale, state: "pending" } : undefined), { applyLocally: false });
            if (!result.committed) {
                res.status(409).json({
                    unknown: true,
                    message: "سبق إرسال الطلب. تحقق من سجل الشركة والصندوق",
                });
                return;
            }
            return sale;
        }
        catch (_a) {
            res.status(503).json({ message: "تعذر حفظ الطلب قبل الشحن" });
        }
    });
}
function postSale(sale, res, body) {
    return __awaiter(this, void 0, void 0, function* () {
        const createdAt = new Date().toISOString();
        try {
            yield (0, database_1.update)((0, database_1.ref)(database, "unitRequests/" + sale.id), {
                state: "confirmed",
                createdAt,
            });
            // Only the reservation owner posts. Check the atomic marker before retrying an interrupted write.
            const changes = ledgerUpdates(sale, createdAt);
            try {
                yield (0, database_1.update)((0, database_1.ref)(database), changes);
            }
            catch (error) {
                const status = yield (0, database_1.get)((0, database_1.ref)(database, "unitRequests/" + sale.id + "/state"));
                if (status.val() === "confirmed")
                    yield (0, database_1.update)((0, database_1.ref)(database), changes);
                else if (status.val() !== "posted")
                    throw error;
            }
        }
        catch (_a) {
            return res.status(503).json({
                unknown: true,
                message: "نجح الشحن. تحقق من تسجيل المبلغ مع الإدارة ولا تعد الشحن.",
            });
        }
        return res.status(200).json(body);
    });
}
const damascusDay = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Damascus",
});
function settleDebt(req, res) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const id = (_a = req.body) === null || _a === void 0 ? void 0 : _a.id;
        if (typeof id !== "string" ||
            !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id))
            return res.status(400).json({ message: "معرّف الدين غير صالح" });
        const path = "unitDebt/" + id;
        const debtRef = (0, database_1.ref)(database, path);
        const owner = (0, crypto_1.randomUUID)();
        try {
            // Returning null on a cold cache lets Firebase retry with the server value.
            const claim = yield (0, database_1.runTransaction)(debtRef, (current) => {
                if (current === null)
                    return null;
                if (current.settling ||
                    current.id !== id ||
                    current.method !== "debt" ||
                    !Number.isFinite(current.amount) ||
                    current.amount <= 0)
                    return;
                return Object.assign(Object.assign({}, current), { settling: owner });
            }, { applyLocally: false });
            const debt = claim.snapshot.val();
            if (!claim.committed || (debt === null || debt === void 0 ? void 0 : debt.settling) !== owner)
                return res
                    .status(409)
                    .json({ message: "الدين غير متاح أو قيد السداد. حدّث القائمة." });
            const { settling, createdAt, timestamp } = debt, sale = __rest(debt, ["settling", "createdAt", "timestamp"]);
            const now = new Date();
            const changes = cashUpdates(Object.assign(Object.assign({}, sale), { method: "cash", employee: res.locals.employee }), now.toISOString(), damascusDay.format(now), { employee: debt.employee, createdAt });
            // Delete the debt and post both the movement and category totals atomically.
            yield (0, database_1.update)((0, database_1.ref)(database), Object.assign(Object.assign({}, changes), { [path]: null }));
            return res.json({ success: true, amount: debt.amount });
        }
        catch (_b) {
            try {
                yield (0, database_1.runTransaction)(debtRef, (current) => {
                    if (current === null)
                        return null;
                    if (current.settling !== owner)
                        return;
                    const { settling } = current, debt = __rest(current, ["settling"]);
                    return debt;
                }, { applyLocally: false });
            }
            catch (_c) {
                console.error("Could not release settlement", id);
            }
            return res
                .status(503)
                .json({ message: "تعذّر تأكيد السداد. تحقّق من الصندوق وحدّث القائمة." });
        }
    });
}
