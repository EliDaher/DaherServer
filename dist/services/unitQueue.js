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
exports.queuedTransfer = queuedTransfer;
const crypto_1 = require("crypto");
const database_1 = require("firebase/database");
const { database } = require("../../firebaseConfig.js");
const live = (rows) => (rows || []).filter(t => t.until > Date.now());
// Server-committed order across replicas, independent of client timestamps.
// A dead process loses its ticket. A late caller cannot start in the last
// 35 seconds of its lease (the provider request times out after 25 seconds).
function queuedTransfer(execute) {
    return __awaiter(this, void 0, void 0, function* () {
        const queue = (0, database_1.ref)(database, "unitDispatchQueue");
        const ticket = { id: (0, crypto_1.randomUUID)(), until: Date.now() + 120000 };
        const joined = yield (0, database_1.runTransaction)(queue, rows => [...live(rows), ticket], { applyLocally: false });
        if (!joined.committed)
            throw new Error("Queue not available");
        try {
            let rows = live(joined.snapshot.val());
            while (Date.now() < ticket.until - 35000 && rows.some(t => t.id === ticket.id)) {
                if (rows[0].id === ticket.id)
                    return yield execute();
                yield new Promise(resolve => setTimeout(resolve, 500));
                rows = live((yield (0, database_1.get)(queue)).val());
            }
            throw new Error("Queue timeout");
        }
        finally {
            yield (0, database_1.runTransaction)(queue, rows => live(rows).filter(t => t.id !== ticket.id), { applyLocally: false }).catch(() => undefined);
        }
    });
}
