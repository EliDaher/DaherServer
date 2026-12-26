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
exports.journal = void 0;
exports.postConfirmed = postConfirmed;
const database_1 = require("firebase/database");
const { database } = require("../../firebaseConfig.js");
const journal = (id) => (0, database_1.ref)(database, "mobileInvoiceActions/" + id);
exports.journal = journal;
function postConfirmed(invoiceId) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(invoiceId))
            throw Error("Invalid invoice id");
        const entry = (0, exports.journal)(invoiceId);
        yield (0, database_1.get)(entry);
        const claim = yield (0, database_1.runTransaction)(entry, (old) => {
            if ((old === null || old === void 0 ? void 0 : old.state) !== "posting" ||
                old.action !== "confirm" ||
                old.row.id !== invoiceId)
                return;
            return Object.assign(Object.assign({}, old), { state: "applying" });
        }, { applyLocally: false });
        if (!claim.committed)
            throw Error("No confirmed invoice awaiting posting");
        const p = claim.snapshot.val();
        const { row, employee, uid, companyId, at } = p;
        const { id, amount, company, number, email } = row;
        const date = at.slice(0, 10), key = "mobile_" + id;
        // Persist the exact before/after pair with the debit, until the log batch commits.
        const companyRef = (0, database_1.ref)(database, "companies/" + companyId);
        let receipt;
        try {
            yield (0, database_1.get)(companyRef);
            const debit = yield (0, database_1.runTransaction)(companyRef, (current) => {
                var _a;
                if (!current ||
                    current.name !== company ||
                    !Number.isFinite(current.balance))
                    return;
                if ((_a = current.mobileDebits) === null || _a === void 0 ? void 0 : _a[key])
                    return current;
                const beforeBalance = current.balance, afterBalance = beforeBalance - amount;
                return Object.assign(Object.assign({}, current), { balance: afterBalance, lastUpdate: at, mobileDebits: Object.assign(Object.assign({}, current.mobileDebits), { [key]: { beforeBalance, afterBalance } }) });
            }, { applyLocally: false });
            if (!debit.committed)
                throw Error("Company mismatch");
            receipt = debit.snapshot.val().mobileDebits[key];
        }
        catch (error) {
            yield (0, database_1.update)(entry, { state: "posting" });
            throw error;
        }
        // These writes, the operator count and receipt removal succeed or fail together.
        const changes = {
            ["companies/" + companyId + "/mobileDebits/" + key]: null,
            ["balanceLogs/" + date + "/" + key]: Object.assign(Object.assign({}, receipt), { type: "decrease", company,
                companyId,
                number,
                amount, port: employee, date: at, reason: "", invoiceId: id }),
            ["profitLogs/posInvoices/" + date + "/" + key]: {
                id: key,
                invoiceId: id,
                amount,
                profitRate: 0.05,
                profitAmount: Number((amount * 0.05).toFixed(2)),
                company,
                email,
                number,
                operator: employee,
                source: "pending_transactions",
                operationState: "تم التسديد",
                createdAt: at,
                dateKey: date,
            },
            ["user/" + uid + "/operationsCount/POSInvoice"]: (0, database_1.increment)(1),
            ["operationsLogs/" + date + "/" + key]: {
                executorName: employee,
                operationType: "POSInvoice",
                note: "فاتورة للرقم " + number + " في شركة " + company + " بقيمة " + amount,
                timestamp: Date.parse(at),
                isoTime: at,
            },
            ["mobileInvoiceActions/" + id]: { state: "confirmed", employee, at },
        };
        try {
            yield (0, database_1.update)((0, database_1.ref)(database), changes);
        }
        catch (error) {
            // The marker is part of the batch. A lost acknowledgement must never
            // downgrade a completed invoice or cause a second counter increment.
            const reset = yield (0, database_1.runTransaction)(entry, (current) => {
                if ((current === null || current === void 0 ? void 0 : current.state) !== "applying")
                    return;
                return Object.assign(Object.assign({}, current), { state: "posting" });
            }, { applyLocally: false });
            if (!reset.committed && ((_a = reset.snapshot.val()) === null || _a === void 0 ? void 0 : _a.state) === "confirmed")
                return;
            throw error;
        }
    });
}
