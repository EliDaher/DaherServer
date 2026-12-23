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
exports.disablePppUsers = exports.getActivePppConnections = exports.testMikrotikConnection = exports.getMikrotikError = void 0;
const axios_1 = __importDefault(require("axios"));
const DEFAULT_MIKROTIK_BASE_URL = "http://191.44.71.168:1177/rest";
const trimTrailingSlashes = (value) => value.replace(/\/+$/, "");
const normalizeBaseUrl = (value) => trimTrailingSlashes((value === null || value === void 0 ? void 0 : value.trim()) || DEFAULT_MIKROTIK_BASE_URL);
const requireEnv = (name) => {
    var _a;
    const value = (_a = process.env[name]) === null || _a === void 0 ? void 0 : _a.trim();
    if (!value) {
        const error = new Error(`${name} is not configured.`);
        error.statusCode = 500;
        throw error;
    }
    return value;
};
const createMikrotikClient = () => {
    const username = requireEnv("MIKROTIK_USERNAME");
    const password = requireEnv("MIKROTIK_PASSWORD");
    return axios_1.default.create({
        baseURL: normalizeBaseUrl(process.env.MIKROTIK_BASE_URL),
        timeout: 18000,
        headers: {
            Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
            "Content-Type": "application/json",
        },
    });
};
const getMikrotikError = (error) => {
    var _a, _b, _c, _d;
    if (axios_1.default.isAxiosError(error)) {
        if (((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) === 401 || ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) === 403) {
            return {
                statusCode: 502,
                message: "MikroTik authentication failed. Check server credentials.",
            };
        }
        if (error.code === "ECONNABORTED") {
            return {
                statusCode: 504,
                message: "MikroTik request timed out.",
            };
        }
        if (!error.response) {
            return {
                statusCode: 502,
                message: "Backend could not reach MikroTik REST. Check Render-to-router firewall, NAT, port forwarding, and RouterOS www service.",
            };
        }
        return {
            statusCode: 502,
            message: ((_c = error.response.data) === null || _c === void 0 ? void 0 : _c.message) ||
                ((_d = error.response.data) === null || _d === void 0 ? void 0 : _d.error) ||
                error.message ||
                "MikroTik REST request failed.",
        };
    }
    const appError = error;
    return {
        statusCode: appError.statusCode || 500,
        message: error instanceof Error ? error.message : "MikroTik REST request failed.",
    };
};
exports.getMikrotikError = getMikrotikError;
const testMikrotikConnection = () => __awaiter(void 0, void 0, void 0, function* () {
    const client = createMikrotikClient();
    const response = yield client.get("/system/resource");
    return response.data;
});
exports.testMikrotikConnection = testMikrotikConnection;
const getActivePppConnections = () => __awaiter(void 0, void 0, void 0, function* () {
    const client = createMikrotikClient();
    const response = yield client.get("/ppp/active");
    return Array.isArray(response.data) ? response.data : [];
});
exports.getActivePppConnections = getActivePppConnections;
const disablePppUsers = (usernames) => __awaiter(void 0, void 0, void 0, function* () {
    const client = createMikrotikClient();
    return Promise.all(usernames.map((username) => __awaiter(void 0, void 0, void 0, function* () {
        const normalizedUsername = username.trim();
        try {
            const secretResponse = yield client.get("/ppp/secret", {
                params: { name: normalizedUsername },
            });
            const secret = Array.isArray(secretResponse.data)
                ? secretResponse.data.find((item) => {
                    var _a;
                    return ((_a = item.name) === null || _a === void 0 ? void 0 : _a.trim().toLowerCase()) ===
                        normalizedUsername.toLowerCase();
                })
                : null;
            if (!(secret === null || secret === void 0 ? void 0 : secret[".id"])) {
                return {
                    username: normalizedUsername,
                    ok: false,
                    message: "User not found in /ppp/secret.",
                };
            }
            yield client.patch(`/ppp/secret/${encodeURIComponent(secret[".id"])}`, {
                disabled: "true",
            });
            const activeResponse = yield client.get("/ppp/active", {
                params: { name: normalizedUsername },
            });
            const activeConnections = Array.isArray(activeResponse.data)
                ? activeResponse.data
                : [];
            yield Promise.all(activeConnections
                .filter((connection) => Boolean(connection[".id"]))
                .map((connection) => client.delete(`/ppp/active/${encodeURIComponent(connection[".id"])}`)));
            return {
                username: normalizedUsername,
                ok: true,
            };
        }
        catch (error) {
            return {
                username: normalizedUsername,
                ok: false,
                message: (0, exports.getMikrotikError)(error).message,
            };
        }
    })));
});
exports.disablePppUsers = disablePppUsers;
