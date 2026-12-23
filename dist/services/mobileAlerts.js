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
exports.device = device;
exports.watchBalances = watchBalances;
const crypto_1 = require("crypto");
const database_1 = require("firebase/database");
const mobileRules_1 = require("./mobileRules");
const { database } = require("../../firebaseConfig.js");
function device(req, res) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const token = (_a = req.body) === null || _a === void 0 ? void 0 : _a.token;
        if (typeof token !== "string" ||
            !/^Expo(nent)?PushToken\[[\w-]{1,250}\]$/.test(token))
            return res.sendStatus(400);
        const location = (0, database_1.ref)(database, "mobileDevices/" + (0, crypto_1.createHash)("sha256").update(token).digest("hex"));
        const employee = res.locals.employee;
        try {
            if (req.body.remove === true) {
                yield (0, database_1.runTransaction)(location, (d) => d === null || d.employee === employee ? null : undefined);
            }
            else
                yield (0, database_1.set)(location, {
                    employee,
                    token,
                    until: res.locals.sessionExpiry * 1000,
                });
            res.sendStatus(204);
        }
        catch (_b) {
            res.sendStatus(503);
        }
    });
}
function notify(name) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const devices = Object.values((yield (0, database_1.get)((0, database_1.ref)(database, "mobileDevices"))).val() || {});
        for (const d of devices) {
            if (d.until <= Date.now())
                continue;
            try {
                const users = yield (0, database_1.get)((0, database_1.query)((0, database_1.ref)(database, "user"), (0, database_1.orderByChild)("username"), (0, database_1.equalTo)(d.employee)));
                if (!Object.values(users.val() || {}).some((u) => ["admin", "employee"].includes(u.role)))
                    continue;
                const response = yield fetch("https://exp.host/--/api/v2/push/send", {
                    method: "POST",
                    headers: Object.assign({ "Content-Type": "application/json" }, (process.env.EXPO_ACCESS_TOKEN
                        ? { Authorization: "Bearer " + process.env.EXPO_ACCESS_TOKEN }
                        : {})),
                    body: JSON.stringify({
                        to: d.token,
                        title: "Daher.Net",
                        body: "بلغ رصيد " + name + " الحد الأدنى أو أقل",
                        channelId: "balances",
                        sound: "default",
                    }),
                    signal: AbortSignal.timeout(10000),
                });
                const ticket = yield response.json();
                if (!response.ok || ((_a = ticket.data) === null || _a === void 0 ? void 0 : _a.status) === "error")
                    console.warn("Mobile alert delivery failed");
            }
            catch (_b) {
                console.warn("Could not notify this device");
            }
        }
    });
}
function watchBalances() {
    let chain = Promise.resolve();
    const previous = new Map();
    return (0, database_1.onValue)((0, database_1.ref)(database, "companies"), (snapshot) => {
        snapshot.forEach((child) => {
            const id = child.key, company = child.val();
            const low = (0, mobileRules_1.isLow)(company.balance, company.balanceLimit);
            if (previous.get(id) === low)
                return;
            previous.set(id, low);
            chain = chain
                .then(() => __awaiter(this, void 0, void 0, function* () {
                const result = yield (0, database_1.runTransaction)((0, database_1.ref)(database, "mobileLimits/" + id), (current) => (current === low ? undefined : low), { applyLocally: false });
                if (low && result.committed)
                    yield notify(String(company.name || "الشركة"));
            }))
                .catch(() => {
                previous.delete(id);
                console.warn("Mobile balance check failed");
            });
        });
    }, () => console.warn("Company monitoring unavailable"));
}
