import {unitAuth} from "../services/unitPayment";
import { Router } from "express";
import { getSyriatelBalance, getSyriatelOutgoingHistory, rechargeSyriatel } from "../controllers/syriatel.controller";

const router = Router();

router.post("/recharge", unitAuth, rechargeSyriatel);
router.get("/balance", getSyriatelBalance);
router.get("/outgoing-history", getSyriatelOutgoingHistory);

export default router;
