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
exports.unitBridge = void 0;
exports.classify = classify;
exports.tryLines = tryLines;
const syriatelSources_1 = require("./syriatelSources");
const express_1 = require("express");
const crypto_1 = require("crypto");
const database_1 = require("firebase/database");
const mtn_controller_1 = require("../controllers/mtn.controller");
const syriatel_controller_1 = require("../controllers/syriatel.controller");
const unitQueue_1 = require("./unitQueue");
const { database } = require("../../firebaseConfig.js");
const unknown = { state: "unknown" };
function lines(carrier) {
    if (carrier === "mtn")
        return (0, mtn_controller_1.accounts)();
    return (0, syriatelSources_1.sources)().filter(a => { var _a; return (_a = a.pin_code) === null || _a === void 0 ? void 0 : _a.trim(); })
        .map(a => ({ phone: a.gsm, pin: a.pin_code }));
}
function classify(carrier, status, body) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p;
    const stage = (_a = body === null || body === void 0 ? void 0 : body.data) === null || _a === void 0 ? void 0 : _a.stage;
    if (!body || body.unknown || stage === "unknown" || status >= 500 || status === 408)
        return unknown;
    if (body.success === true && status >= 200 && status < 300 &&
        (stage === "done" || (carrier === "syriatel" && stage == null))) {
        const receipt = (_e = (_c = (_b = body.data) === null || _b === void 0 ? void 0 : _b.transaction_id) !== null && _c !== void 0 ? _c : (_d = body.data) === null || _d === void 0 ? void 0 : _d.reference) !== null && _e !== void 0 ? _e : (_f = body.data) === null || _f === void 0 ? void 0 : _f.id;
        return receipt == null ? { state: "completed" } : { state: "completed", receipt: String(receipt).slice(0, 128) };
    }
    if (body.success !== false || (stage != null && stage !== "rejected"))
        return unknown;
    const code = (_l = (_k = (_h = (_g = body.data) === null || _g === void 0 ? void 0 : _g.code) !== null && _h !== void 0 ? _h : (_j = body.error) === null || _j === void 0 ? void 0 : _j.code) !== null && _k !== void 0 ? _k : body.error_code) !== null && _l !== void 0 ? _l : body.code;
    const message = (_p = (_o = (_m = body.data) === null || _m === void 0 ? void 0 : _m.message) !== null && _o !== void 0 ? _o : body.message) !== null && _p !== void 0 ? _p : body.error;
    const lowCode = ["INSUFFICIENT_BALANCE", "INSUFFICIENT_FUNDS", "LOW_BALANCE"].includes(code);
    if (carrier === "mtn" && !stage && !lowCode)
        return unknown;
    const low = lowCode
        || /^(?:الرصيد غير كاف[يٍ]?|لا يوجد رصيد كاف[يٍ]?|insufficient (?:balance|funds))[.! ]*$/i.test(String(message).trim());
    return { state: low ? "insufficient" : "manual" };
}
function transfer(order, line, key) {
    return __awaiter(this, void 0, void 0, function* () {
        const mtn = order.carrier === "mtn";
        const category = Array.from(syriatel_controller_1.CATEGORIES).find(v => Number(v) === order.amount);
        const url = "https://apisyria.com/api/v1?resource=" + order.carrier +
            "&action=" + (mtn ? "recharge" : "mobile_recharge");
        const response = yield fetch(url, {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(25000),
            headers: { "X-Api-Key": key, Accept: "application/json",
                "Content-Type": mtn ? "application/json" : "application/x-www-form-urlencoded" },
            body: mtn ? JSON.stringify({ phone: line.phone, pin: line.pin, recipient: order.phone,
                kind: "prepaid", units: order.amount, idempotency_key: (0, crypto_1.randomUUID)() })
                : new URLSearchParams({ gsm: line.phone, pin_code: line.pin, target_gsm: order.phone, category })
        });
        return classify(order.carrier, response.status, yield response.json());
    });
}
function tryLines(list, send) {
    return __awaiter(this, void 0, void 0, function* () {
        const used = new Set();
        for (const line of list) {
            if (used.has(line.phone))
                continue;
            used.add(line.phone);
            const result = yield send(line).catch(() => unknown);
            if (result.state !== "insufficient")
                return result;
        }
        return { state: "manual" };
    });
}
exports.unitBridge = (0, express_1.Router)();
exports.unitBridge.post("/", (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id, permit, checkOnly } = req.body || {};
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id) || typeof checkOnly !== "boolean" ||
        typeof permit !== "string" || !/^[a-f0-9]{64}$/.test(permit))
        return res.sendStatus(403);
    // Neither the callback address nor the transfer details come from the caller.
    let verified;
    try {
        const response = yield fetch("https://paynet-1.onrender.com/api/payment/unit-verify", {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, permit, checkOnly })
        });
        if (!response.ok)
            return res.sendStatus(response.status === 403 ? 403 : 503);
        verified = yield response.json();
    }
    catch (_a) {
        return res.sendStatus(503);
    }
    if ((verified === null || verified === void 0 ? void 0 : verified.id) !== id || verified.checkOnly !== checkOnly)
        return res.sendStatus(403);
    const { carrier, phone, amount } = verified;
    if (typeof phone !== "string" ||
        !/^09\d{8}$/.test(phone) || typeof amount !== "number" ||
        !(carrier === "mtn" ? Number.isInteger(amount) && amount >= 10 && amount <= 20000 && amount % 10 === 0 :
            carrier === "syriatel" && Array.from(syriatel_controller_1.CATEGORIES).some(v => Number(v) === amount)))
        return res.sendStatus(400);
    const order = { id, carrier, phone, amount };
    const item = (0, database_1.ref)(database, "paynetUnitRequests/" + id);
    const token = (0, crypto_1.randomUUID)();
    try {
        // A check that arrives before a delayed POST fences it out permanently.
        const startedAt = Date.now();
        const claim = yield (0, database_1.runTransaction)(item, old => {
            if (!old)
                return Object.assign(Object.assign({}, order), { token, started: startedAt, state: checkOnly ? "manual" : "processing" });
            // A crashed sender may have reached the carrier. Never retry that order.
            if (checkOnly && old.state === "processing" && Date.now() - old.started > 180000)
                return Object.assign(Object.assign({}, old), { state: "unknown" });
            return old;
        }, { applyLocally: false });
        const saved = claim.snapshot.val();
        if (saved.phone !== phone || saved.carrier !== carrier || saved.amount !== amount)
            return res.sendStatus(409);
        if (saved.token !== token || checkOnly) {
            return res.json({ id, state: saved.state, receipt: saved.receipt });
        }
        const key = process.env.APISYRIA_API_KEY;
        const result = key ? yield tryLines(lines(carrier), (line) => __awaiter(void 0, void 0, void 0, function* () {
            let started = false;
            try {
                return yield (0, unitQueue_1.queuedTransfer)(() => __awaiter(void 0, void 0, void 0, function* () {
                    if (Date.now() - startedAt > 140000)
                        return { state: "manual" };
                    started = true;
                    return transfer(order, line, key);
                }));
            }
            catch (_a) {
                return started ? unknown : { state: "manual" };
            }
        })) : { state: "manual" };
        yield (0, database_1.runTransaction)(item, old => (old === null || old === void 0 ? void 0 : old.token) === token && old.state === "processing" ? Object.assign(Object.assign(Object.assign({}, old), result), { finished: Date.now() }) : old);
        return res.json(Object.assign({ id }, result));
    }
    catch (_b) {
        return res.sendStatus(503);
    }
}));
