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
exports.socketUrl = exports.awaitingStart = exports.InvoiceError = void 0;
exports.writesAllowed = writesAllowed;
exports.normalizeInvoice = normalizeInvoice;
exports.listInvoices = listInvoices;
exports.sendAction = sendAction;
exports.allowedActions = allowedActions;
const mobileInvoices_config_1 = require("./mobileInvoices.config");
const axios_1 = __importDefault(require("axios"));
const node_crypto_1 = require("node:crypto");
class InvoiceError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
exports.InvoiceError = InvoiceError;
exports.awaitingStart = mobileInvoices_config_1.invoiceConfig.awaitingStart;
function writesAllowed() {
    const ready = mobileInvoices_config_1.invoiceConfig.startedStatus.trim();
    return mobileInvoices_config_1.invoiceConfig.actionsVerified && !!ready && ready !== exports.awaitingStart;
}
function origin(value) {
    const url = new URL(value);
    if (url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== "/")
        throw new InvoiceError(503, "عنوان خدمة الفواتير غير صالح");
    return url.origin;
}
const base = () => origin(mobileInvoices_config_1.invoiceConfig.url);
const socketUrl = () => origin(mobileInvoices_config_1.invoiceConfig.socketUrl);
exports.socketUrl = socketUrl;
const client = axios_1.default.create({ timeout: 15000, maxRedirects: 0 });
let session;
function login() {
    return __awaiter(this, void 0, void 0, function* () {
        const { email, password } = mobileInvoices_config_1.invoiceConfig;
        if (!email || !password)
            throw new InvoiceError(503, "لم يُضبط اتصال خدمة الفواتير على الخادم");
        const { data } = yield client.post(base() + "/api/login", {
            email,
            password,
        });
        if (typeof (data === null || data === void 0 ? void 0 : data.token) !== "string" || !data.token)
            throw new InvoiceError(502, "تعذر تسجيل الدخول إلى خدمة الفواتير");
        return data.token;
    });
}
function request(path_1) {
    return __awaiter(this, arguments, void 0, function* (path, method = "GET", body, retry = true) {
        var _a;
        try {
            const token = yield (session !== null && session !== void 0 ? session : (session = login()));
            const { data } = yield client.request({
                url: base() + "/api/admin/" + path,
                method,
                data: body,
                headers: { Authorization: "Bearer " + token },
            });
            return data;
        }
        catch (e) {
            session = undefined;
            if (method === "GET" &&
                retry &&
                axios_1.default.isAxiosError(e) &&
                ((_a = e.response) === null || _a === void 0 ? void 0 : _a.status) === 401)
                return request(path, method, body, false);
            if (e instanceof InvoiceError)
                throw e;
            throw new InvoiceError(502, "تعذّر الاتصال بخدمة الفواتير");
        }
    });
}
function str(v) {
    return typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
}
function normalizeInvoice(raw) {
    var _a;
    const id = str(raw === null || raw === void 0 ? void 0 : raw._id), company = str(raw === null || raw === void 0 ? void 0 : raw.company), status = str(raw === null || raw === void 0 ? void 0 : raw.status);
    const number = str((_a = raw === null || raw === void 0 ? void 0 : raw.extra) === null || _a === void 0 ? void 0 : _a.playerId) || str(raw === null || raw === void 0 ? void 0 : raw.landline) || str(raw === null || raw === void 0 ? void 0 : raw.number);
    const amount = str(raw === null || raw === void 0 ? void 0 : raw.amount);
    const item = {
        id,
        company,
        status,
        number,
        amount: amount ? Number(amount) : NaN,
        email: str(raw === null || raw === void 0 ? void 0 : raw.email),
        speed: str(raw === null || raw === void 0 ? void 0 : raw.speed),
        createdAt: str(raw === null || raw === void 0 ? void 0 : raw.createdAt),
    };
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
        !company ||
        !status ||
        !Number.isFinite(item.amount) ||
        !Number.isFinite(Date.parse(item.createdAt)))
        throw new InvoiceError(502, "استجابة غير مكتملة من خدمة الفواتير");
    return Object.assign(Object.assign({}, item), { revision: (0, node_crypto_1.createHash)("sha256").update(JSON.stringify(item)).digest("hex") });
}
function listInvoices() {
    return __awaiter(this, void 0, void 0, function* () {
        const data = yield request("pending");
        if (!Array.isArray(data))
            throw new InvoiceError(502, "تعذّر قراءة قائمة العمليات");
        const rows = data.map(normalizeInvoice);
        if (new Set(rows.map((r) => r.id)).size !== rows.length)
            throw new InvoiceError(502, "معرّفات عمليات مكرّرة");
        return rows.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    });
}
function sendAction(row, action, reason) {
    return __awaiter(this, void 0, void 0, function* () {
        const rejected = action === "reject";
        const data = yield request(action + "/" + row.id, rejected ? "POST" : "PATCH", rejected ? { reason, email: row.email, amount: row.amount } : undefined);
        // Only an explicit acknowledgement can authorize a local debit.
        if ((data === null || data === void 0 ? void 0 : data.success) !== true || data.error)
            throw new InvoiceError(409, "لم تؤكد الخدمة نتيجة الطلب");
    });
}
function allowedActions(row, state, employee) {
    if (row.amount <= 0 ||
        ["تم التسديد", "completed", "rejected", "ملغاة"].includes(row.status))
        return [];
    if (state &&
        (state.state !== "started" ||
            state.employee !== employee ||
            row.status === exports.awaitingStart))
        return [];
    if (row.status === exports.awaitingStart)
        return ["start"];
    const ready = mobileInvoices_config_1.invoiceConfig.startedStatus.trim();
    return ready && row.status === ready ? ["confirm", "reject"] : [];
}
