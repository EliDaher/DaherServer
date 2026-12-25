"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const unitBridge_1 = require("./services/unitBridge");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const routes_1 = __importDefault(require("./routes"));
const morgan_1 = __importDefault(require("morgan"));
const app = (0, express_1.default)();
app.use((0, cors_1.default)());
app.use(express_1.default.json());
app.use((0, morgan_1.default)("dev"));
app.use("/api/paynet-units", unitBridge_1.unitBridge);
app.use("/api", routes_1.default);
app.get('/', (req, res) => {
    res.send('Welcome to the server!');
});
app.use("*", (req, res) => {
    res.status(404).json({ message: "🚫 Route not found" });
});
exports.default = app;
