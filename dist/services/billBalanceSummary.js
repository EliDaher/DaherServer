"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.summarizeDay = summarizeDay;
exports.sumHistory = sumHistory;
function summarizeDay(day) {
    var _a, _b;
    const groups = new Map();
    let total = 0;
    let employeesTotal = 0;
    for (const [owner, entries] of Object.entries(day)) {
        for (const entry of Object.values(entries || {})) {
            // Legacy records can name a different employee inside the movement.
            const employee = ((_a = entry === null || entry === void 0 ? void 0 : entry.employee) !== null && _a !== void 0 ? _a : owner) || "غير محدد";
            const amount = Number((entry === null || entry === void 0 ? void 0 : entry.amount) || 0);
            if (!Number.isFinite(amount))
                throw new Error("Invalid movement amount");
            total += amount;
            if (employee !== "mahal")
                employeesTotal += amount;
            groups.set(employee, ((_b = groups.get(employee)) !== null && _b !== void 0 ? _b : 0) + amount);
        }
    }
    return { total, employeesTotal, byEmployee: Array.from(groups, ([employee, total]) => ({ employee, total })) };
}
function sumHistory(history) {
    const total = Object.values(history).reduce((sum, row) => sum + Number((row === null || row === void 0 ? void 0 : row.total) || 0), 0);
    if (!Number.isFinite(total))
        throw new Error("Invalid balance total");
    return total;
}
