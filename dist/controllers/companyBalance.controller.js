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
exports.fixBalance = exports.getCompanyDetails = exports.getExpectedUsage = exports.getLogsByDate = exports.getAllCompaniesBalances = exports.increaseBalance = exports.decreaseBalance = exports.createCompany = void 0;
const ports_controller_1 = require("./ports.controller");
const companies_service_1 = require("../services/companies.service");
const balance_service_1 = require("../services/balance.service");
const { ref, get, child, push, set } = require("firebase/database");
const { database } = require("../../firebaseConfig.js");
const createCompany = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { name, initialBalance, balanceLimit } = req.body;
        const companiesRef = ref(database, "companies");
        const newCompanyRef = push(companiesRef);
        const newCompanyData = {
            name,
            balance: initialBalance || 0,
            createdAt: new Date().toISOString(),
            lastUpdate: new Date().toISOString(),
            id: newCompanyRef.key,
            balanceLimit,
        };
        yield set(newCompanyRef, newCompanyData);
        res
            .status(201)
            .json({ message: "Company created successfully", success: true });
    }
    catch (error) {
        console.error("Error creating company:", error);
        res.status(500).json({ error: "Failed to create company" });
    }
});
exports.createCompany = createCompany;
const decreaseBalance = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { amount, reason, company, number, companyId, port } = req.body;
        const date = new Date().toISOString().split("T")[0];
        if (companyId != "") {
            const companyData = yield (0, companies_service_1.updateCompanyBalance)({ companyId, amount: Number(-amount) });
            if (companyData.error) {
                return res.status(404).json(companyData.error);
            }
            const balanceLogsRef = ref(database, `balanceLogs/${date}`);
            const newLogRef = push(balanceLogsRef);
            yield set(newLogRef, {
                type: "decrease",
                amount,
                reason,
                company,
                companyId,
                number,
                port,
                beforeBalance: companyData.beforeBalance,
                afterBalance: companyData.afterBalance,
                date: new Date().toISOString(),
            });
        }
        (0, ports_controller_1.addPortOprationInternal)({
            executorName: port,
            operationType: "POSInvoice",
            note: `فاتورة انترنت للرقم ${number} في شركة ${company} بقيمة ${amount}`,
        });
        res
            .status(200)
            .json({ message: "Balance decreased successfully", success: true });
    }
    catch (error) {
        console.error("Error decreasing balance:", error);
        res.status(500).json({ error: "Failed to decrease balance" });
    }
});
exports.decreaseBalance = decreaseBalance;
const increaseBalance = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { amount, reason, company, number, companyId, port, paidAmount, paymentNote, } = req.body;
        const date = new Date().toISOString().split("T")[0];
        if (!companyId || typeof amount !== "number") {
            return res.status(400).json({
                success: false,
                message: "Invalid companyId or amount",
            });
        }
        const companyData = yield (0, companies_service_1.updateCompanyBalance)({ companyId, amount });
        yield (0, balance_service_1.createBalanceLog)({
            type: "increase",
            amount,
            reason,
            company,
            number,
            port,
            beforeBalance: companyData.beforeBalance,
            afterBalance: companyData.afterBalance,
        });
        if (paidAmount && Number(paidAmount) > 0) {
            const InvoiceRef = ref(database, `dailyTotal/${date}/mahal`);
            const newInvoiceRef = push(InvoiceRef);
            yield set(newInvoiceRef, {
                amount: Number(-paidAmount),
                source: "companyBalance",
                details: {
                    customerDetails: paymentNote || "هرم رصيد",
                    customerName: port || "mahal",
                    customerNumber: "0",
                    invoiceNumber: "0",
                    invoiceValue: Number(-paidAmount),
                },
                employee: port || "mahal",
                timestamp: date,
            });
        }
        try {
            yield (0, ports_controller_1.addPortOprationInternal)({
                executorName: port,
                operationType: "CompanyIncrease",
                note: `زيادة رصيد في شركة ${company} بقيمة ${amount}`,
            });
        }
        catch (internalError) {
            console.error("addPortOprationInternal error:", internalError);
        }
        return res.status(200).json({
            success: true,
            message: "Balance increased successfully",
            data: {
                beforeBalance: companyData.beforeBalance,
                afterBalance: companyData.afterBalance,
            },
        });
    }
    catch (error) {
        console.error("increaseBalance controller error:", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to increase balance",
        });
    }
});
exports.increaseBalance = increaseBalance;
const getAllCompaniesBalances = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const companiesRef = ref(database, "companies");
        const snapshot = yield get(companiesRef);
        if (!snapshot.exists()) {
            return res.status(404).json({ error: "No companies found" });
        }
        const companies = snapshot.val();
        res.status(200).json({ companies });
    }
    catch (error) {
        console.error("Error fetching company balances:", error);
        res.status(500).json({ error: "Failed to fetch company balances" });
    }
});
exports.getAllCompaniesBalances = getAllCompaniesBalances;
const getLogsByDate = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { fromDate, toDate } = req.query;
        if (!fromDate || !toDate) {
            return res
                .status(400)
                .json({ error: "fromDate and toDate are required" });
        }
        const logsRef = ref(database, `balanceLogs`);
        const snapshot = yield get(logsRef);
        if (!snapshot.exists()) {
            return res.status(404).json({ error: "No logs found" });
        }
        const logs = snapshot.val();
        const result = [];
        Object.keys(logs).forEach((dateKey) => {
            if (dateKey >= fromDate && dateKey <= toDate) {
                const dayLogs = logs[dateKey];
                Object.keys(dayLogs).forEach((logId) => {
                    result.push(Object.assign({ id: logId, dateKey }, dayLogs[logId]));
                });
            }
        });
        res.status(200).json({
            count: result.length,
            logs: result,
        });
    }
    catch (error) {
        console.error("Error fetching company logs:", error);
        res.status(500).json({ error: "Failed to fetch company logs" });
    }
});
exports.getLogsByDate = getLogsByDate;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
function toFiniteNumber(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : 0;
}
function toTimestamp(value) {
    if (!value)
        return 0;
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
}
function buildMonthDays(month) {
    const [yearRaw, monthRaw] = month.split("-");
    const year = Number(yearRaw);
    const monthIndex = Number(monthRaw);
    const daysInMonth = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
    const dailyUsage = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
        dailyUsage.push({
            date: `${month}-${String(day).padStart(2, "0")}`,
            amount: 0,
            count: 0,
        });
    }
    return { dailyUsage, daysInMonth };
}
function formatDateKey(date) {
    return date.toISOString().slice(0, 10);
}
function parseDateKey(dateKey) {
    if (!DATE_PATTERN.test(dateKey))
        return null;
    const [yearRaw, monthRaw, dayRaw] = dateKey.split("-");
    const year = Number(yearRaw);
    const monthIndex = Number(monthRaw) - 1;
    const day = Number(dayRaw);
    const parsed = new Date(Date.UTC(year, monthIndex, day));
    if (parsed.getUTCFullYear() !== year ||
        parsed.getUTCMonth() !== monthIndex ||
        parsed.getUTCDate() !== day) {
        return null;
    }
    return parsed;
}
function shiftDateKey(dateKey, days) {
    const parsed = parseDateKey(dateKey);
    if (!parsed)
        return "";
    parsed.setUTCDate(parsed.getUTCDate() + days);
    return formatDateKey(parsed);
}
function getHistoricalDateKey(targetDateKey, monthsBack) {
    const parsed = parseDateKey(targetDateKey);
    if (!parsed)
        return null;
    const year = parsed.getUTCFullYear();
    const monthIndex = parsed.getUTCMonth();
    const day = parsed.getUTCDate();
    const historicalMonthIndex = monthIndex - monthsBack;
    const daysInHistoricalMonth = new Date(Date.UTC(year, historicalMonthIndex + 1, 0)).getUTCDate();
    if (day > daysInHistoricalMonth)
        return null;
    return formatDateKey(new Date(Date.UTC(year, historicalMonthIndex, day)));
}
function getCompanyDailyDecreaseAmount(logsByDate, dateKey, companyId) {
    const dayLogs = logsByDate[dateKey] || {};
    return Object.keys(dayLogs).reduce((sum, logId) => {
        const log = dayLogs[logId] || {};
        if (String(log.companyId || "") !== companyId)
            return sum;
        if (String(log.type || "") !== "decrease")
            return sum;
        return sum + toFiniteNumber(log.amount);
    }, 0);
}
function getExpectedAmountForTarget(logsByDate, companyId, targetDateKey, historyMonths) {
    let total = 0;
    let validDays = 0;
    for (let monthsBack = 1; monthsBack <= historyMonths; monthsBack += 1) {
        const historicalDateKey = getHistoricalDateKey(targetDateKey, monthsBack);
        if (!historicalDateKey)
            continue;
        validDays += 1;
        total += getCompanyDailyDecreaseAmount(logsByDate, historicalDateKey, companyId);
    }
    return validDays > 0 ? total / validDays : 0;
}
const getExpectedUsage = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const queryBaseDate = req.query.baseDate;
        const queryHistoryMonths = req.query.historyMonths;
        const baseDate = typeof queryBaseDate === "string" && queryBaseDate.trim() !== ""
            ? queryBaseDate.trim()
            : formatDateKey(new Date());
        const historyMonths = typeof queryHistoryMonths === "string" && queryHistoryMonths.trim() !== ""
            ? Number(queryHistoryMonths)
            : 3;
        if (!parseDateKey(baseDate)) {
            return res
                .status(400)
                .json({ error: "Invalid baseDate format. Expected YYYY-MM-DD" });
        }
        if (!Number.isInteger(historyMonths) || historyMonths < 1) {
            return res.status(400).json({
                error: "Invalid historyMonths. Expected a positive integer",
            });
        }
        const [companiesSnap, logsSnap] = yield Promise.all([
            get(ref(database, "companies")),
            get(ref(database, "balanceLogs")),
        ]);
        const companies = companiesSnap.exists() ? companiesSnap.val() : {};
        const logsByDate = logsSnap.exists() ? logsSnap.val() : {};
        const targets = [
            { key: "today", label: "اليوم", date: baseDate },
            { key: "tomorrow", label: "غدا", date: shiftDateKey(baseDate, 1) },
            {
                key: "dayAfterTomorrow",
                label: "بعد غد",
                date: shiftDateKey(baseDate, 2),
            },
        ];
        const rows = Object.entries(companies).map(([companyKey, value]) => {
            const company = value;
            const companyId = String(company.id || companyKey);
            const expectedToday = getExpectedAmountForTarget(logsByDate, companyId, targets[0].date, historyMonths);
            const expectedTomorrow = getExpectedAmountForTarget(logsByDate, companyId, targets[1].date, historyMonths);
            const expectedDayAfterTomorrow = getExpectedAmountForTarget(logsByDate, companyId, targets[2].date, historyMonths);
            return {
                companyId,
                name: String(company.name || "-"),
                currentBalance: toFiniteNumber(company.balance),
                expectedToday,
                expectedTomorrow,
                expectedDayAfterTomorrow,
                totalExpectedUsage: expectedToday + expectedTomorrow + expectedDayAfterTomorrow,
            };
        });
        return res.status(200).json({
            generatedAt: new Date().toISOString(),
            baseDate,
            historyMonths,
            targets,
            rows,
        });
    }
    catch (error) {
        console.error("Error fetching expected company usage:", error);
        return res
            .status(500)
            .json({ error: "Failed to fetch expected company usage" });
    }
});
exports.getExpectedUsage = getExpectedUsage;
const getCompanyDetails = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { companyId } = req.params;
        const queryMonth = req.query.month;
        if (!companyId) {
            return res.status(400).json({ error: "companyId is required" });
        }
        const month = typeof queryMonth === "string" && queryMonth.trim() !== ""
            ? queryMonth.trim()
            : new Date().toISOString().slice(0, 7);
        if (!MONTH_PATTERN.test(month)) {
            return res
                .status(400)
                .json({ error: "Invalid month format. Expected YYYY-MM" });
        }
        const [companySnap, logsSnap] = yield Promise.all([
            get(ref(database, `companies/${companyId}`)),
            get(ref(database, "balanceLogs")),
        ]);
        if (!companySnap.exists()) {
            return res.status(404).json({ error: "Company not found" });
        }
        const company = companySnap.val() || {};
        const logsByDate = logsSnap.exists() ? logsSnap.val() : {};
        const { dailyUsage, daysInMonth } = buildMonthDays(month);
        const dayIndex = new Map(dailyUsage.map((item, index) => [item.date, index]));
        const recentUsageLogs = [];
        const recentIncreaseLogs = [];
        Object.keys(logsByDate).forEach((dateKey) => {
            if (!dateKey.startsWith(`${month}-`))
                return;
            const dayLogs = logsByDate[dateKey] || {};
            Object.keys(dayLogs).forEach((logId) => {
                const log = dayLogs[logId];
                if (String(log.companyId || "") !== companyId)
                    return;
                const logType = String(log.type || "");
                const amount = toFiniteNumber(log.amount);
                if (logType === "decrease") {
                    const index = dayIndex.get(dateKey);
                    if (index !== undefined) {
                        dailyUsage[index].amount += amount;
                        dailyUsage[index].count += 1;
                    }
                    recentUsageLogs.push(Object.assign(Object.assign({ id: logId, dateKey }, log), { amount }));
                }
                else if (logType === "increase") {
                    recentIncreaseLogs.push(Object.assign(Object.assign({ id: logId, dateKey }, log), { amount }));
                }
            });
        });
        const totalSpentAmount = dailyUsage.reduce((sum, day) => sum + day.amount, 0);
        const operationsCount = dailyUsage.reduce((sum, day) => sum + day.count, 0);
        const averageDailySpent = daysInMonth > 0 ? totalSpentAmount / daysInMonth : 0;
        recentUsageLogs.sort((a, b) => {
            const aTime = toTimestamp(a.date) || toTimestamp(a.dateKey);
            const bTime = toTimestamp(b.date) || toTimestamp(b.dateKey);
            return bTime - aTime;
        });
        recentIncreaseLogs.sort((a, b) => {
            const aTime = toTimestamp(a.date) || toTimestamp(a.dateKey);
            const bTime = toTimestamp(b.date) || toTimestamp(b.dateKey);
            return bTime - aTime;
        });
        return res.status(200).json({
            company: {
                id: company.id || companyId,
                name: company.name || "",
                balance: toFiniteNumber(company.balance),
                balanceLimit: toFiniteNumber(company.balanceLimit),
                createdAt: company.createdAt || null,
                lastUpdate: company.lastUpdate || null,
            },
            month,
            summary: {
                totalSpentAmount,
                operationsCount,
                averageDailySpent,
            },
            dailyUsage,
            recentUsageLogs: recentUsageLogs.slice(0, 20),
            recentIncreaseLogs: recentIncreaseLogs.slice(0, 20),
        });
    }
    catch (error) {
        console.error("Error fetching company details:", error);
        return res.status(500).json({ error: "Failed to fetch company details" });
    }
});
exports.getCompanyDetails = getCompanyDetails;
const fixBalance = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { amount, reason, company, number, companyId, port } = req.body;
        if (!companyId || typeof amount !== "number") {
            return res.status(400).json({
                success: false,
                message: "Invalid companyId or amount",
            });
        }
        const companyData = yield (0, companies_service_1.updateCompanyBalance)({
            companyId,
            amount,
        });
        yield (0, balance_service_1.createBalanceLog)({
            amount,
            reason,
            company,
            number,
            port,
            type: "fix",
            beforeBalance: companyData.beforeBalance,
            afterBalance: companyData.afterBalance,
        });
        try {
            yield (0, ports_controller_1.addPortOprationInternal)({
                executorName: port,
                operationType: "FixBalance",
                note: `تصحيح رصيد في شركة ${company} بقيمة ${amount}`,
            });
        }
        catch (internalError) {
            console.error("addPortOprationInternal error:", internalError);
        }
        return res.status(200).json({
            success: true,
            message: "تم تصحيح الرصيد بنجاح",
            data: {
                beforeBalance: companyData.beforeBalance,
                afterBalance: companyData.afterBalance,
            },
        });
    }
    catch (error) {
        console.error("fixBalance controller error:", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "فشل في تصحيح الرصيد",
        });
    }
});
exports.fixBalance = fixBalance;
