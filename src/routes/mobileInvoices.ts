import { Router, Response } from "express";
import { get, ref, runTransaction, update } from "firebase/database";

import {
  Action,
  Invoice,
  InvoiceError,
  listInvoices,
  sendAction,
  socketUrl,
  allowedActions,
  writesAllowed,
} from "../services/mobileInvoices";
import { journal, postConfirmed } from "../services/invoicePosting";
const { database } = require("../../firebaseConfig.js");
const router = Router();
function fail(res: Response, e: unknown) {
  if (e instanceof InvoiceError)
    return res.status(e.status).json({ message: e.message });
  return res
    .status(503)
    .json({ message: "تعذّر التحقق من العملية، حدّث القائمة قبل المتابعة" });
}
async function resolveCompany(row: Invoice) {
  const companies = (await get(ref(database, "companies"))).val() || {};
  const matches = Object.keys(companies).filter(
    (k) => companies[k]?.name === row.company,
  );
  if (matches.length !== 1 || !Number.isFinite(companies[matches[0]].balance))
    throw new InvoiceError(409, "تحقّق من ربط الشركة ورصيدها قبل التأكيد");
  return matches[0];
}
router.get("/", async (_, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    const rows = await listInvoices();
    const enabled = writesAllowed();
    const items = await Promise.all(
      rows.map(async (row) => {
        if (!enabled) return { ...row, allowed: [] };
        const state = (await get(journal(row.id))).val();
        return {
          ...row,
          allowed: allowedActions(row, state, res.locals.employee),
        };
      }),
    );
    res.json({ items, enabled, socketUrl: socketUrl() });
  } catch (e) {
    fail(res, e);
  }
});
router.post("/:id/:action", async (req, res) => {
  try {
    if (!writesAllowed())
      throw new InvoiceError(409, "التسديد غير مفعّل على الخادم");
    const { id, action } = req.params;
    const reason =
      typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (
      !["start", "confirm", "reject"].includes(action) ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
      (action === "reject" && (!reason || reason.length > 500))
    )
      throw new InvoiceError(400, "تحقّق من بيانات الطلب وسبب الرفض");
    const employee = res.locals.employee,
      uid = res.locals.mobileUid;
    const row = (await listInvoices()).find((r) => r.id === id);
    if (
      !row ||
      row.revision !== req.body?.revision ||
      !allowedActions(row, null, employee).includes(action as Action)
    )
      throw new InvoiceError(
        409,
        "تغيّرت العملية، حدّث القائمة وراجع التفاصيل",
      );
    const companyId = action === "confirm" ? await resolveCompany(row) : "";
    const entry = journal(id),
      at = new Date().toISOString();
    await get(entry);
    const lock = await runTransaction(
      entry,
      (old) => {
        if (!allowedActions(row, old, employee).includes(action as Action))
          return;
        return {
          state: "sending",
          action,
          employee,
          at,
          row,
          reason,
          companyId,
          uid,
        };
      },
      { applyLocally: false },
    );
    if (!lock.committed)
      throw new InvoiceError(409, "العملية قيد المعالجة أو تحتاج مراجعة");
    try {
      await sendAction(row, action as Action, reason);
    } catch {
      throw new InvoiceError(
        409,
        "النتيجة غير مؤكدة. أوقفنا التكرار، راجع خدمة الفواتير قبل اتخاذ أي إجراء.",
      );
    }
    if (action === "confirm") {
      try {
        await update(entry, { state: "posting" });
        await postConfirmed(id);
      } catch {
        throw new InvoiceError(
          503,
          "تأكدت الفاتورة وتعذّر التحقق من القيد المالي. راجع الإدارة ولا تكرر التسديد.",
        );
      }
    } else {
      await update(entry, {
        state: action === "start" ? "started" : "rejected",
      });
    }
    res.json({ success: true });
  } catch (e) {
    fail(res, e);
  }
});
export default router;
