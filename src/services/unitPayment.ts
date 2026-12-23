import { Request, Response, NextFunction } from "express";
import { randomBytes, randomUUID } from "crypto";
import jwt from "jsonwebtoken";
import { ref, get, runTransaction, update, increment } from "firebase/database";
const { database } = require("../../firebaseConfig.js");

// Without a configured secret, sessions expire when this process restarts.
const fallback = randomBytes(32);
export async function markRejected(id:string) {
  await update(ref(database, "unitRequests/" + id), { state:"rejected" });
}
const sessionSecret = () => process.env.JWT_SECRET || fallback;
export function unitToken(username: string, role: string) {
  return jwt.sign({ username, role }, sessionSecret(), {
    expiresIn: "12h",
    audience: "units",
  });
}
export function unitAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const claims = jwt.verify(
      req.headers.authorization?.replace(/^Bearer /, "") || "",
      sessionSecret(),
      { audience: "units" },
    );
    if (
      typeof claims === "string" ||
      !["admin", "employee"].includes(claims.role) ||
      typeof claims.username !== "string" ||
      !claims.username ||
      /[.#$/\[\]]/.test(claims.username)
    )
      return res.status(403).json({ message: "لا تملك صلاحية الوصول" });
    res.locals.employee = claims.username;
    res.locals.sessionExpiry = claims.exp;
  } catch {
    return res
      .status(401)
      .json({ message: "يرجى تسجيل الدخول مجددًا لتحديث جلسة الوحدات" });
  }
  next();
}
export async function listDebts(req: Request, res: Response) {
  try {
    res.json(Object.values((await get(ref(database, "unitDebt"))).val() || {}));
  } catch {
    res.status(500).json({ message: "تعذر تحميل الديون" });
  }
}
type Sale = {
  id: string;
  employee: string;
  provider: string;
  recipient: string;
  value: number;
  kind: string;
  amount: number;
  method: "cash" | "debt";
  debtor: string;
  accountId: string;
};
export function parseSale(
  body: any,
  employee: string,
  provider: string,
): Sale | null {
  const {
    idempotency_key: id,
    amountPaid: amount,
    paymentMethod: method,
    accountId,
  } = body;
  const debtor =
    method === "debt" && typeof body.debtor === "string"
      ? body.debtor.trim()
      : "";
  if (
    typeof id !== "string" ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !["cash", "debt"].includes(method) ||
    (method === "debt" && !debtor)
  )
    return null;
  const syr = provider === "syriatel";
  return {
    id,
    employee,
    provider,
    accountId,
    amount,
    method,
    debtor,
    recipient: syr ? body.target_gsm : body.recipient,
    value: syr ? Number(body.category) : body.value,
    kind: syr ? "prepaid" : body.kind,
  };
}
export function ledgerUpdates(sale: Sale, createdAt: string) {
  const { employee, id, amount } = sale;
  const date = createdAt.slice(0, 10);
  const changes: Record<string, unknown> = {
    ["unitRequests/" + id + "/state"]: "posted",
  };
  const record = { ...sale, createdAt, timestamp: date };
  if (sale.method === "debt") changes["unitDebt/" + id] = record;
  else Object.assign(changes, cashUpdates(sale, createdAt, date));
  return changes;
}
function cashUpdates(
  sale: Sale,
  createdAt: string,
  date: string,
  source?: { employee: string; createdAt: string },
) {
  const { employee, id, amount } = sale;
  const changes: Record<string, unknown> = {};
  const record = { ...sale, createdAt, timestamp: date };
  const label = source ? "سداد دين وحدات" : "وحدات";
  changes["dailyTotal/" + date + "/" + employee + "/" + id] = {
    ...record,
    ...(source
      ? {
          originalEmployee: source.employee,
          originalCreatedAt: source.createdAt,
          debtId: id,
        }
      : {}),
    description: label + " " + sale.recipient,
    details: [
      {
        category: "unitsTotal",
        customerName: source ? sale.debtor : "وحدات",
        customerNumber: sale.recipient,
        invoiceNumber: id,
        invoiceValue: amount,
        customerDetails:
          label +
          " " +
          sale.provider +
          (source ? " · موظف الشحن: " + source.employee : ""),
      },
    ],
    categoryTotals: { unitsTotal: amount },
  };
  const base = "billCategoryTotals/" + date + "/" + employee + "/";
  for (const [key, value] of Object.entries({
    employee,
    date,
    updatedAt: createdAt,
    unitsTotal: increment(amount),
    total: increment(amount),
    operationCount: increment(1),
  }))
    changes[base + key] = value;
  return changes;
}
export async function reserveSale(
  req: Request,
  res: Response,
  provider: string,
) {
  const sale = parseSale(req.body, res.locals.employee, provider);
  if (!sale) {
    res
      .status(400)
      .json({ message: "تحقق من طريقة الدفع والمبلغ واسم المدين" });
    return;
  }
  const request = ref(database, "unitRequests/" + sale.id);
  try {
    const result = await runTransaction(
      request,
      (current) => (current === null ? { sale, state: "pending" } : undefined),
      { applyLocally: false },
    );
    if (!result.committed) {
      res.status(409).json({
        unknown: true,
        message: "سبق إرسال الطلب. تحقق من سجل الشركة والصندوق",
      });
      return;
    }
    return sale;
  } catch {
    res.status(503).json({ message: "تعذر حفظ الطلب قبل الشحن" });
  }
}
export async function postSale(sale: Sale, res: Response, body: unknown) {
  const createdAt = new Date().toISOString();
  try {
    await update(ref(database, "unitRequests/" + sale.id), {
      state: "confirmed",
      createdAt,
    });
    // Only the reservation owner posts. Check the atomic marker before retrying an interrupted write.
    const changes = ledgerUpdates(sale, createdAt);
    try {
      await update(ref(database), changes);
    } catch (error) {
      const status = await get(
        ref(database, "unitRequests/" + sale.id + "/state"),
      );
      if (status.val() === "confirmed") await update(ref(database), changes);
      else if (status.val() !== "posted") throw error;
    }
  } catch {
    return res.status(503).json({
      unknown: true,
      message: "نجح الشحن. تحقق من تسجيل المبلغ مع الإدارة ولا تعد الشحن.",
    });
  }
  return res.status(200).json(body);
}

const damascusDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Damascus",
});
export async function settleDebt(req: Request, res: Response) {
  const id = req.body?.id;
  if (
    typeof id !== "string" ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)
  )
    return res.status(400).json({ message: "معرّف الدين غير صالح" });
  const path = "unitDebt/" + id;
  const debtRef = ref(database, path);
  const owner = randomUUID();
  try {
    // Returning null on a cold cache lets Firebase retry with the server value.
    const claim = await runTransaction(
      debtRef,
      (current) => {
        if (current === null) return null;
        if (
          current.settling ||
          current.id !== id ||
          current.method !== "debt" ||
          !Number.isFinite(current.amount) ||
          current.amount <= 0
        )
          return;
        return { ...current, settling: owner };
      },
      { applyLocally: false },
    );
    const debt = claim.snapshot.val();
    if (!claim.committed || debt?.settling !== owner)
      return res
        .status(409)
        .json({ message: "الدين غير متاح أو قيد السداد. حدّث القائمة." });
    const { settling, createdAt, timestamp, ...sale } = debt;
    const now = new Date();
    const changes = cashUpdates(
      { ...sale, method: "cash", employee: res.locals.employee },
      now.toISOString(),
      damascusDay.format(now),
      { employee: debt.employee, createdAt },
    );
    // Delete the debt and post both the movement and category totals atomically.
    await update(ref(database), { ...changes, [path]: null });
    return res.json({ success: true, amount: debt.amount });
  } catch {
    try {
      await runTransaction(
        debtRef,
        (current) => {
          if (current === null) return null;
          if (current.settling !== owner) return;
          const { settling, ...debt } = current;
          return debt;
        },
        { applyLocally: false },
      );
    } catch {
      console.error("Could not release settlement", id);
    }
    return res
      .status(503)
      .json({ message: "تعذّر تأكيد السداد. تحقّق من الصندوق وحدّث القائمة." });
  }
}
