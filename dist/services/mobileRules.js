"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isLow = isLow;
function isLow(balance, limit) {
    return (balance != null &&
        balance !== "" &&
        Number(limit) > 0 &&
        Number(balance) <= Number(limit));
}
