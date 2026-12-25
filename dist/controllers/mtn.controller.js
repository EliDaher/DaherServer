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
Object.defineProperty(exports, "__esModule", { value: true });
exports.rechargeMtn = exports.getMtnHistory = exports.getMtnBalance = exports.listMtnAccounts = void 0;
exports.accounts = accounts;
const unitQueue_1 = require("../services/unitQueue");
const unitPayment_1 = require("../services/unitPayment");
const PROVIDER_URL = "https://apisyria.com/api/v1";
const PHONE = /^09\d{8}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function accounts() {
    try {
        const parsed = JSON.parse(process.env.MTN_CASH_ACCOUNTS || "[]");
        if (!Array.isArray(parsed))
            return [];
        return parsed.filter((item) => item && typeof item.id === "string" && typeof item.name === "string" &&
            typeof item.phone === "string" && PHONE.test(item.phone) &&
            typeof item.pin === "string" && /^\d{4}$/.test(item.pin));
    }
    catch (_a) {
        return [];
    }
}
const listMtnAccounts = (_req, res) => {
    res.json({ success: true, data: accounts().map(({ id, name, phone }) => ({ id, name, phone })) });
};
exports.listMtnAccounts = listMtnAccounts;
const getMtnBalance = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const account = accounts().find((item) => item.id === req.query.accountId);
    if (!account)
        return res.status(400).json({ success: false, message: "حساب MTN Cash غير صالح" });
    const apiKey = process.env.APISYRIA_API_KEY;
    if (!apiKey)
        return res.status(500).json({ success: false, message: "خدمة MTN غير مهيأة" });
    const url = new URL(PROVIDER_URL);
    url.searchParams.set("resource", "mtn");
    url.searchParams.set("action", "balance");
    url.searchParams.set("phone", account.phone);
    try {
        const response = yield fetch(url, { method: "GET", headers: { "X-Api-Key": apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        const body = yield response.json().catch(() => null);
        if (!response.ok || (body === null || body === void 0 ? void 0 : body.success) !== true || ((_a = body === null || body === void 0 ? void 0 : body.data) === null || _a === void 0 ? void 0 : _a.balance) == null) {
            return res.status(response.ok ? 502 : response.status).json({ success: false, message: (body === null || body === void 0 ? void 0 : body.error) || (body === null || body === void 0 ? void 0 : body.message) || "تعذر جلب رصيد MTN Cash" });
        }
        return res.json({ success: true, data: { balance: String(body.data.balance), currency: body.data.currency || "SYP" } });
    }
    catch (_b) {
        return res.status(502).json({ success: false, message: "تعذر الاتصال بخدمة رصيد MTN Cash" });
    }
});
exports.getMtnBalance = getMtnBalance;
const getMtnHistory = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const account = accounts().find((item) => item.id === req.query.accountId);
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
    if (!account || !Number.isSafeInteger(offset) || offset < 0) {
        return res.status(400).json({ success: false, message: "حساب MTN أو إزاحة الصفحة غير صالحة" });
    }
    const apiKey = process.env.APISYRIA_API_KEY;
    if (!apiKey)
        return res.status(500).json({ success: false, message: "خدمة MTN غير مهيأة" });
    const url = new URL(PROVIDER_URL);
    url.searchParams.set("resource", "mtn");
    url.searchParams.set("action", "history");
    url.searchParams.set("phone", account.phone);
    url.searchParams.set("direction", "outgoing");
    url.searchParams.set("offset", String(offset));
    try {
        const response = yield fetch(url, { method: "GET", headers: { "X-Api-Key": apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        const body = yield response.json().catch(() => null);
        if (!response.ok || (body === null || body === void 0 ? void 0 : body.success) !== true || !Array.isArray((_a = body === null || body === void 0 ? void 0 : body.data) === null || _a === void 0 ? void 0 : _a.transactions)) {
            return res.status(response.ok ? 502 : response.status).json({ success: false, message: (body === null || body === void 0 ? void 0 : body.error) || (body === null || body === void 0 ? void 0 : body.message) || "تعذر جلب سجل MTN" });
        }
        return res.json({ success: true, data: body.data });
    }
    catch (_b) {
        return res.status(502).json({ success: false, message: "تعذر الاتصال بسجل MTN" });
    }
});
exports.getMtnHistory = getMtnHistory;
const rechargeMtn = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const { accountId, recipient, kind, value, idempotency_key } = req.body;
    const account = accounts().find((item) => item.id === accountId);
    if (!account || typeof recipient !== "string" || !PHONE.test(recipient) ||
        (kind !== "prepaid" && kind !== "postpaid") ||
        typeof value !== "number" || !Number.isFinite(value) || value <= 0 ||
        (kind === "prepaid" && (!Number.isInteger(value) || value < 10 || value > 20000 || value % 10 !== 0)) ||
        typeof idempotency_key !== "string" || !UUID_V4.test(idempotency_key)) {
        return res.status(400).json({ success: false, message: "بيانات شحن MTN غير صالحة" });
    }
    const apiKey = process.env.APISYRIA_API_KEY;
    if (!apiKey)
        return res.status(500).json({ success: false, message: "خدمة MTN غير مهيأة" });
    const sale = yield (0, unitPayment_1.reserveSale)(req, res, "mtn");
    if (!sale)
        return;
    const url = new URL(PROVIDER_URL);
    url.searchParams.set("resource", "mtn");
    url.searchParams.set("action", "recharge");
    const payload = Object.assign(Object.assign({ phone: account.phone, pin: account.pin, recipient, kind }, (kind === "prepaid" ? { units: value } : { amount: value })), { idempotency_key });
    try {
        const response = yield (0, unitQueue_1.queuedTransfer)(() => fetch(url, { method: "POST", headers: { "X-Api-Key": apiKey, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(25000) }));
        const body = yield response.json().catch(() => null);
        if (!body || typeof body !== "object")
            return res.status(502).json({ success: false, unknown: true, message: "تعذر قراءة نتيجة العملية" });
        const stage = (_a = body.data) === null || _a === void 0 ? void 0 : _a.stage;
        if (stage === "unknown")
            return res.status(200).json(Object.assign(Object.assign({}, body), { unknown: true }));
        if (stage === "done" && body.success === true)
            return (0, unitPayment_1.postSale)(sale, res, body);
        if (stage === "rejected" || body.success === false) {
            if (stage === "rejected" && !body.unknown)
                yield (0, unitPayment_1.markRejected)(sale.id);
            return res.status(response.ok ? 422 : response.status).json(body);
        }
        return res.status(502).json({ success: false, unknown: true, message: "نتيجة العملية غير معروفة" });
    }
    catch (_b) {
        return res.status(504).json({ success: false, unknown: true, message: "تعذّر تأكيد التحويل. تحقّق من سجل الشركة قبل إعادة المحاولة." });
    }
});
exports.rechargeMtn = rechargeMtn;
