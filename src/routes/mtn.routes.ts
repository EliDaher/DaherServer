import { Router } from "express";
import { getMtnBalance, getMtnHistory, listMtnAccounts, rechargeMtn } from "../controllers/mtn.controller";

const router = Router();
router.get("/accounts", listMtnAccounts);
router.get("/balance", getMtnBalance);
router.get("/history", getMtnHistory);
router.post("/recharge", rechargeMtn);
export default router;
