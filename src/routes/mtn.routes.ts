import { Router } from "express";
import { getMtnBalance, listMtnAccounts, rechargeMtn } from "../controllers/mtn.controller";

const router = Router();
router.get("/accounts", listMtnAccounts);
router.get("/balance", getMtnBalance);
router.post("/recharge", rechargeMtn);
export default router;
