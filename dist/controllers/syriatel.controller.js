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
exports.getSyriatelOutgoingHistory = exports.getSyriatelBalance = exports.rechargeSyriatel = exports.CATEGORIES = void 0;
const unitPayment_1 = require("../services/unitPayment");
const PROVIDER_URL = "https://apisyria.com/api/v1?resource=syriatel&action=mobile_recharge";
const PROVIDER_TIMEOUT_MS = 25000;
exports.CATEGORIES = new Set([
    "1.92", "2.88", "3.84", "4.80", "5.76", "9.61", "20.19", "23.07",
    "24.03", "25.96", "30.76", "40.38", "45.19", "48.07", "52.88", "62.5",
    "68.26", "72.11", "77.88", "81.73", "86.53", "96.15", "100.96", "105.76",
    "115.38", "125", "125.00", "130.76", "144.23", "160.57", "163.46", "173.07",
    "183.65", "192.30", "211.53", "240.38", "288.46", "317.30", "370.19", "432.69",
    "480.76", "576.92", "625", "625.00", "721.15", "769.23", "951.92", "1057.69",
    "1250", "1250.00", "1923.07", "2115.38", "2403.84", "3846.15",
]);
const rechargeSyriatel = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const { accountId, gsm, pin_code: pinCode, target_gsm: targetGsm, category } = (_a = req.body) !== null && _a !== void 0 ? _a : {};
    if (accountId !== "1" && accountId !== "2") {
        return res.status(400).json({ success: false, message: "حساب الشحن غير صالح" });
    }
    if (typeof gsm !== "string" ||
        !/^09\d{8}$/.test(gsm) ||
        typeof pinCode !== "string" ||
        !pinCode.trim()) {
        return res.status(400).json({ success: false, message: "بيانات حساب الشحن غير صالحة" });
    }
    if (typeof targetGsm !== "string" || !/^09\d{8}$/.test(targetGsm)) {
        return res.status(400).json({ success: false, message: "رقم الموبايل غير صالح" });
    }
    if (typeof category !== "string" || !exports.CATEGORIES.has(category)) {
        return res.status(400).json({ success: false, message: "فئة الشحن غير صالحة" });
    }
    const apiKey = process.env.APISYRIA_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ success: false, message: "خدمة الشحن غير مهيأة" });
    }
    const sale = yield (0, unitPayment_1.reserveSale)(req, res, "syriatel");
    if (!sale)
        return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
    try {
        const providerResponse = yield fetch(PROVIDER_URL, {
            method: "POST",
            headers: {
                "X-Api-Key": apiKey,
                "Content-Type": "application/x-www-form-urlencoded",
                Accept: "application/json",
            },
            body: new URLSearchParams({
                gsm,
                target_gsm: targetGsm,
                category,
                pin_code: pinCode,
            }).toString(),
            signal: controller.signal,
        });
        const providerData = yield providerResponse.json().catch(() => null);
        const data = providerData;
        if ((data === null || data === void 0 ? void 0 : data.success) !== false && (!providerResponse.ok || (data === null || data === void 0 ? void 0 : data.success) !== true))
            throw new Error("Unknown result");
        if ((data === null || data === void 0 ? void 0 : data.success) !== true) {
            if (data.unknown)
                throw new Error("Unconfirmed recharge");
            yield (0, unitPayment_1.markRejected)(sale.id);
            return res.status(502).json({
                success: false,
                message: "رفض مزود الخدمة عملية الشحن",
            });
        }
        return (0, unitPayment_1.postSale)(sale, res, { success: true, data: (_b = data.data) !== null && _b !== void 0 ? _b : {} });
    }
    catch (_c) {
        return res.status(504).json({
            success: false,
            unknown: true,
            message: "نتيجة العملية غير معروفة. تحقق من سجل المزود قبل إعادة الشحن.",
        });
    }
    finally {
        clearTimeout(timeout);
    }
});
exports.rechargeSyriatel = rechargeSyriatel;
const getSyriatelBalance = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    const { gsm } = req.query;
    // التحقق من رقم الحساب أو كود الكاش
    if (typeof gsm !== "string" || !/^(09\d{8}|\d{6,12})$/.test(gsm)) {
        return res.status(400).json({
            success: false,
            message: "رقم حساب سيريتل كاش غير صالح",
        });
    }
    const apiKey = process.env.APISYRIA_API_KEY;
    if (!apiKey) {
        return res.status(500).json({
            success: false,
            message: "مفتاح API غير موجود",
        });
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
        const url = new URL("https://apisyria.com/api/v1");
        url.searchParams.set("resource", "syriatel");
        url.searchParams.set("action", "balance");
        url.searchParams.set("gsm", gsm);
        url.searchParams.set("api_key", apiKey);
        const providerResponse = yield fetch(url.toString(), {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
            signal: controller.signal,
        });
        const providerData = yield providerResponse
            .json()
            .catch(() => null);
        const data = providerData;
        if (!providerResponse.ok ||
            (data === null || data === void 0 ? void 0 : data.success) !== true ||
            ((_a = data.data) === null || _a === void 0 ? void 0 : _a.balance) == null) {
            return res.status(502).json({
                success: false,
                message: (data === null || data === void 0 ? void 0 : data.message) || "تعذر جلب رصيد سيريتل كاش",
            });
        }
        return res.status(200).json({
            success: true,
            data: {
                gsm: (_b = data.data.gsm) !== null && _b !== void 0 ? _b : gsm,
                balance: data.data.balance,
                merchant_balance: (_c = data.data.merchant_balance) !== null && _c !== void 0 ? _c : "0",
            },
        });
    }
    catch (_d) {
        return res.status(502).json({
            success: false,
            message: "تعذر الاتصال بخدمة رصيد سيريتل كاش",
        });
    }
    finally {
        clearTimeout(timeout);
    }
});
exports.getSyriatelBalance = getSyriatelBalance;
const getSyriatelOutgoingHistory = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const { gsm } = req.query;
    if (typeof gsm !== "string" || !/^(09\d{8}|\d{6,12})$/.test(gsm)) {
        return res.status(400).json({ success: false, message: "رقم حساب سيريتل كاش غير صالح" });
    }
    const apiKey = process.env.APISYRIA_API_KEY;
    if (!apiKey)
        return res.status(500).json({ success: false, message: "خدمة سيريتل غير مهيأة" });
    const url = new URL("https://apisyria.com/api/v1");
    url.searchParams.set("resource", "syriatel");
    url.searchParams.set("action", "outgoing_history");
    url.searchParams.set("gsm", gsm);
    try {
        const response = yield fetch(url, { method: "GET", headers: { "X-Api-Key": apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        const body = yield response.json().catch(() => null);
        if (!response.ok || (body === null || body === void 0 ? void 0 : body.success) !== true || !Array.isArray((_a = body === null || body === void 0 ? void 0 : body.data) === null || _a === void 0 ? void 0 : _a.items)) {
            return res.status(response.ok ? 502 : response.status).json({ success: false, message: (body === null || body === void 0 ? void 0 : body.error) || (body === null || body === void 0 ? void 0 : body.message) || "تعذر جلب عمليات سيريتل الصادرة" });
        }
        return res.json({ success: true, data: body.data });
    }
    catch (_b) {
        return res.status(502).json({ success: false, message: "تعذر الاتصال بسجل سيريتل" });
    }
});
exports.getSyriatelOutgoingHistory = getSyriatelOutgoingHistory;
