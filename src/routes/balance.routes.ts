import { Router } from "express";
import { getBalanceSummary } from "../controllers/balance.controller";
import { getBillCashReport, addBillCashMovement } from "../controllers/balance.controller";
import { getTotalDayBalance, getTotalBalance, getEmployeeBalanceTable, getDailyBalance, addMofadale, getEmployeesDashboard, addBillInvoice, getBillCategoryTotals, getElectricityTransactions, updateElectricityTransactionReviewed, getWaterTransactions, updateWaterTransactionReviewed } from "../controllers/balance.controller";

const router = Router();
router.get("/summary", getBalanceSummary);
router.get("/billCashReport", getBillCashReport);
router.post("/billCashMovement", addBillCashMovement);

router.get("/getTotalDayBalance", getTotalDayBalance);

router.get("/getTotalBalance", getTotalBalance);

router.get("/getEmployeeBalanceTable", getEmployeeBalanceTable);

router.get("/getDailyBalance", getDailyBalance);

router.get("/employeesDashboard", getEmployeesDashboard);

router.post("/addBillInvoice", addBillInvoice);

router.get("/getBillCategoryTotals", getBillCategoryTotals);

router.get("/electricityTransactions", getElectricityTransactions);

router.patch("/electricityTransactions/:id", updateElectricityTransactionReviewed);

router.get("/waterTransactions", getWaterTransactions);

router.patch("/waterTransactions/:id", updateWaterTransactionReviewed);

router.post("/addMofadale", addMofadale);

export default router;
