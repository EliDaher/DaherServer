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
exports.updateCompanyBalance = void 0;
const database_1 = require("firebase/database");
const { database } = require("../../firebaseConfig.js");
class AppError extends Error {
    constructor(message, statusCode = 500) {
        super(message);
        this.statusCode = statusCode;
    }
}
const updateCompanyBalance = (_a) => __awaiter(void 0, [_a], void 0, function* ({ companyId, amount, }) {
    try {
        const companiesRef = (0, database_1.ref)(database, `companies/${companyId}`);
        const snapshot = yield (0, database_1.get)(companiesRef);
        if (!snapshot.exists()) {
            throw new AppError("Company not found", 404);
        }
        // A read followed by set could overwrite a concurrent mobile settlement.
        let beforeBalance = 0;
        const result = yield (0, database_1.runTransaction)(companiesRef, (current) => {
            var _a;
            if (!current)
                return;
            beforeBalance = Number((_a = current.balance) !== null && _a !== void 0 ? _a : 0);
            if (!Number.isFinite(beforeBalance + amount))
                return;
            return Object.assign(Object.assign({}, current), { balance: beforeBalance + amount, lastUpdate: new Date().toISOString() });
        }, { applyLocally: false });
        if (!result.committed)
            throw new AppError("Balance update failed", 409);
        return { beforeBalance, afterBalance: result.snapshot.val().balance };
    }
    catch (error) {
        console.error("updateCompanyBalance Error:", error);
        throw error; // 🔥 مهم جدًا
    }
});
exports.updateCompanyBalance = updateCompanyBalance;
