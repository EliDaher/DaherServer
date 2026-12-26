"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.invoiceConfig = void 0;
// Temporary server-only configuration. Never return credentials to mobile clients.
const serviceUrl = "https://paynet-1.onrender.com";
exports.invoiceConfig = {
    url: serviceUrl,
    socketUrl: serviceUrl,
    email: "andrehdaher",
    password: "Aa123123",
    awaitingStart: "جاري التسديد",
    // Set only after verifying the provider's actual transition and cross-channel locking.
    startedStatus: "",
    actionsVerified: false,
};
