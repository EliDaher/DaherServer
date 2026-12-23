"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const mikrotik_controller_1 = require("../controllers/mikrotik.controller");
const router = (0, express_1.Router)();
const requireRelayKey = (req, res, next) => {
    const expectedKey = process.env.MIKROTIK_RELAY_KEY;
    if (!expectedKey) {
        return res.status(500).json({
            success: false,
            error: "MIKROTIK_RELAY_KEY is not configured.",
        });
    }
    if (req.header("x-mikrotik-relay-key") !== expectedKey) {
        return res.status(401).json({
            success: false,
            error: "Invalid MikroTik relay key.",
        });
    }
    return next();
};
router.use(requireRelayKey);
router.get("/test", mikrotik_controller_1.testConnection);
router.get("/active", mikrotik_controller_1.getActiveConnections);
router.post("/disable", mikrotik_controller_1.disableUsers);
exports.default = router;
