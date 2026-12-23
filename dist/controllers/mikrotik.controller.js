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
exports.disableUsers = exports.getActiveConnections = exports.testConnection = void 0;
const mikrotik_service_1 = require("../services/mikrotik.service");
const sendMikrotikError = (res, error) => {
    const details = (0, mikrotik_service_1.getMikrotikError)(error);
    return res.status(details.statusCode).json({
        success: false,
        error: details.message,
    });
};
const testConnection = (_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const data = yield (0, mikrotik_service_1.testMikrotikConnection)();
        return res.json({ success: true, data });
    }
    catch (error) {
        return sendMikrotikError(res, error);
    }
});
exports.testConnection = testConnection;
const getActiveConnections = (_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const data = yield (0, mikrotik_service_1.getActivePppConnections)();
        return res.json({ success: true, data });
    }
    catch (error) {
        return sendMikrotikError(res, error);
    }
});
exports.getActiveConnections = getActiveConnections;
const disableUsers = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const usernames = Array.isArray((_a = req.body) === null || _a === void 0 ? void 0 : _a.usernames)
            ? req.body.usernames
                .map((username) => String(username).trim())
                .filter(Boolean)
            : [];
        if (usernames.length === 0) {
            return res.status(400).json({
                success: false,
                error: "Missing usernames list.",
            });
        }
        const results = yield (0, mikrotik_service_1.disablePppUsers)(usernames);
        const successCount = results.filter((item) => item.ok).length;
        return res.json({
            success: results.every((item) => item.ok),
            requested_count: results.length,
            success_count: successCount,
            failed_count: results.length - successCount,
            results,
        });
    }
    catch (error) {
        return sendMikrotikError(res, error);
    }
});
exports.disableUsers = disableUsers;
