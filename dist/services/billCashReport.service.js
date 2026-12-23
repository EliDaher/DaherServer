"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildBillCashReport = buildBillCashReport;
const categories = ["internetTotal", "elecTotal", "waterTotal", "phoneTotal", "unitsTotal", "otherTotal"];
const number = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const emptyCategories = () => Object.fromEntries(categories.map(key => [key, 0]));
function buildBillCashReport(dailyTotal, dailyBalance, from, to, employeeFilter = "all", categoryFilter = "all") {
    var _a;
    const movements = [];
    for (const [date, employees] of Object.entries(dailyTotal || {})) {
        if (date > to || !/^\d{4}-\d{2}-\d{2}$/.test(date))
            continue;
        for (const [employee, operations] of Object.entries(employees)) {
            for (const [id, raw] of Object.entries(operations)) {
                const op = raw;
                const amount = number(op === null || op === void 0 ? void 0 : op.amount);
                const categoryTotals = emptyCategories();
                for (const key of categories)
                    categoryTotals[key] = number((_a = op === null || op === void 0 ? void 0 : op.categoryTotals) === null || _a === void 0 ? void 0 : _a[key]);
                const categorizedAmount = categories.reduce((sum, key) => sum + categoryTotals[key], 0);
                const detail = Array.isArray(op === null || op === void 0 ? void 0 : op.details) ? op.details[0] : op === null || op === void 0 ? void 0 : op.details;
                const description = String((detail === null || detail === void 0 ? void 0 : detail.customerDetails) || (op === null || op === void 0 ? void 0 : op.description) || (op === null || op === void 0 ? void 0 : op.reason) || "—");
                const isCategorized = Boolean(op === null || op === void 0 ? void 0 : op.categoryTotals) && categorizedAmount !== 0;
                const isManual = (op === null || op === void 0 ? void 0 : op.source) === "manualCash";
                const isCompanyPayment = (op === null || op === void 0 ? void 0 : op.source) === "companyBalance";
                movements.push({ id: `${date}/${employee}/${id}`, date, employee,
                    type: isCategorized ? "فاتورة مصنفة" : isManual ? (op.cashMovementType === "payment" ? "دفع" : "قبض") : isCompanyPayment ? "دفع للمورّد" : "غير مصنفة",
                    source: isCategorized ? "فاتورة خدمات" : isManual ? "حركة صندوق يدوية" : isCompanyPayment ? "زيادة رصيد شركة" : "dailyTotal (سجل قديم)",
                    description, amount, categorizedAmount, categoryTotals });
            }
        }
    }
    movements.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    const legacyOpening = Object.values(dailyBalance || {}).reduce((sum, raw) => sum + number(raw === null || raw === void 0 ? void 0 : raw.total), 0);
    const allInPeriod = movements.filter(m => m.date >= from);
    const sum = (rows) => rows.reduce((total, m) => total + m.amount, 0);
    const opening = legacyOpening + sum(movements.filter(m => m.date < from));
    const receipts = allInPeriod.reduce((total, m) => total + Math.max(m.amount, 0), 0);
    const payments = allInPeriod.reduce((total, m) => total + Math.max(-m.amount, 0), 0);
    const net = receipts - payments;
    const selected = allInPeriod.filter(m => employeeFilter === "all" || m.employee === employeeFilter);
    const totals = emptyCategories();
    for (const m of selected)
        for (const key of categories)
            totals[key] += m.categoryTotals[key];
    const byEmployee = Object.values(selected.reduce((acc, m) => {
        var _a;
        const row = acc[_a = m.employee] || (acc[_a] = Object.assign(Object.assign({ employee: m.employee }, emptyCategories()), { total: 0, cashNet: 0, count: 0 }));
        for (const key of categories)
            row[key] += m.categoryTotals[key];
        row.total += m.categorizedAmount;
        row.cashNet += m.amount;
        row.count++;
        return acc;
    }, {}))
        .filter(row => categoryFilter === "all" || row[categoryFilter] !== 0)
        .map(row => (Object.assign(Object.assign({}, row), { total: categoryFilter === "all" ? row.total : row[categoryFilter] })));
    const categorizedTotal = selected.reduce((total, m) => total + m.categorizedAmount, 0);
    const selectedNet = sum(selected);
    const unclassifiedNet = selectedNet - categorizedTotal;
    return {
        from, to, opening, legacyOpening, openingUnverified: Object.keys(dailyBalance || {}).length > 0,
        receipts, payments, net, closing: opening + net,
        selectedNet, categorizedTotal, unclassifiedNet,
        categoryTotals: totals, byEmployee,
        movements: selected.filter(m => categoryFilter === "all" || m.categoryTotals[categoryFilter] !== 0),
        employeeOptions: [...new Set(allInPeriod.map(m => m.employee))].sort(),
    };
}
