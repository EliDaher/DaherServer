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
const express_1 = require("express");
const database_1 = require("firebase/database");
const mobileInvoices_1 = require("../services/mobileInvoices");
const invoicePosting_1 = require("../services/invoicePosting");
const { database } = require("../../firebaseConfig.js");
const router = (0, express_1.Router)();
function fail(res, e) {
    if (e instanceof mobileInvoices_1.InvoiceError)
        return res.status(e.status).json({ message: e.message });
    return res
        .status(503)
        .json({ message: "تعذّر التحقق من العملية، حدّث القائمة قبل المتابعة" });
}
function resolveCompany(row) {
    return __awaiter(this, void 0, void 0, function* () {
        const companies = (yield (0, database_1.get)((0, database_1.ref)(database, "companies"))).val() || {};
        const matches = Object.keys(companies).filter((k) => { var _a; return ((_a = companies[k]) === null || _a === void 0 ? void 0 : _a.name) === row.company; });
        if (matches.length !== 1 || !Number.isFinite(companies[matches[0]].balance))
            throw new mobileInvoices_1.InvoiceError(409, "تحقّق من ربط الشركة ورصيدها قبل التأكيد");
        return matches[0];
    });
}
router.get("/", (_, res) => __awaiter(void 0, void 0, void 0, function* () {
    res.set("Cache-Control", "private, no-store");
    try {
        const rows = yield (0, mobileInvoices_1.listInvoices)();
        const enabled = (0, mobileInvoices_1.writesAllowed)();
        const items = yield Promise.all(rows.map((row) => __awaiter(void 0, void 0, void 0, function* () {
            if (!enabled)
                return Object.assign(Object.assign({}, row), { allowed: [] });
            const state = (yield (0, database_1.get)((0, invoicePosting_1.journal)(row.id))).val();
            return Object.assign(Object.assign({}, row), { allowed: (0, mobileInvoices_1.allowedActions)(row, state, res.locals.employee) });
        })));
        res.json({ items, enabled, socketUrl: (0, mobileInvoices_1.socketUrl)() });
    }
    catch (e) {
        fail(res, e);
    }
}));
router.post("/:id/:action", (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        if (!(0, mobileInvoices_1.writesAllowed)())
            throw new mobileInvoices_1.InvoiceError(409, "التسديد غير مفعّل على الخادم");
        const { id, action } = req.params;
        const reason = typeof ((_a = req.body) === null || _a === void 0 ? void 0 : _a.reason) === "string" ? req.body.reason.trim() : "";
        if (!["start", "confirm", "reject"].includes(action) ||
            !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
            (action === "reject" && (!reason || reason.length > 500)))
            throw new mobileInvoices_1.InvoiceError(400, "تحقّق من بيانات الطلب وسبب الرفض");
        const employee = res.locals.employee, uid = res.locals.mobileUid;
        const row = (yield (0, mobileInvoices_1.listInvoices)()).find((r) => r.id === id);
        if (!row ||
            row.revision !== ((_b = req.body) === null || _b === void 0 ? void 0 : _b.revision) ||
            !(0, mobileInvoices_1.allowedActions)(row, null, employee).includes(action))
            throw new mobileInvoices_1.InvoiceError(409, "تغيّرت العملية، حدّث القائمة وراجع التفاصيل");
        const companyId = action === "confirm" ? yield resolveCompany(row) : "";
        const entry = (0, invoicePosting_1.journal)(id), at = new Date().toISOString();
        yield (0, database_1.get)(entry);
        const lock = yield (0, database_1.runTransaction)(entry, (old) => {
            if (!(0, mobileInvoices_1.allowedActions)(row, old, employee).includes(action))
                return;
            return {
                state: "sending",
                action,
                employee,
                at,
                row,
                reason,
                companyId,
                uid,
            };
        }, { applyLocally: false });
        if (!lock.committed)
            throw new mobileInvoices_1.InvoiceError(409, "العملية قيد المعالجة أو تحتاج مراجعة");
        try {
            yield (0, mobileInvoices_1.sendAction)(row, action, reason);
        }
        catch (_c) {
            throw new mobileInvoices_1.InvoiceError(409, "النتيجة غير مؤكدة. أوقفنا التكرار، راجع خدمة الفواتير قبل اتخاذ أي إجراء.");
        }
        if (action === "confirm") {
            try {
                yield (0, database_1.update)(entry, { state: "posting" });
                yield (0, invoicePosting_1.postConfirmed)(id);
            }
            catch (_d) {
                throw new mobileInvoices_1.InvoiceError(503, "تأكدت الفاتورة وتعذّر التحقق من القيد المالي. راجع الإدارة ولا تكرر التسديد.");
            }
        }
        else {
            yield (0, database_1.update)(entry, {
                state: action === "start" ? "started" : "rejected",
            });
        }
        res.json({ success: true });
    }
    catch (e) {
        fail(res, e);
    }
}));
exports.default = router;
