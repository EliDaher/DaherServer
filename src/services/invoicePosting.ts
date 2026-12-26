import { get, ref, runTransaction, update, increment } from "firebase/database";
import type { Invoice } from "./mobileInvoices";
const { database } = require("../../firebaseConfig.js");
export const journal = (id: string) =>
  ref(database, "mobileInvoiceActions/" + id);
type Posting = {
  row: Invoice;
  employee: string;
  uid: string;
  companyId: string;
  at: string;
};
export async function postConfirmed(invoiceId: string) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(invoiceId))
    throw Error("Invalid invoice id");
  const entry = journal(invoiceId);
  await get(entry);
  const claim = await runTransaction(
    entry,
    (old) => {
      if (
        old?.state !== "posting" ||
        old.action !== "confirm" ||
        old.row.id !== invoiceId
      )
        return;
      return { ...old, state: "applying" };
    },
    { applyLocally: false },
  );
  if (!claim.committed) throw Error("No confirmed invoice awaiting posting");
  const p: Posting = claim.snapshot.val();

  const { row, employee, uid, companyId, at } = p;
  const { id, amount, company, number, email } = row;
  const date = at.slice(0, 10),
    key = "mobile_" + id;

  // Persist the exact before/after pair with the debit, until the log batch commits.
  const companyRef = ref(database, "companies/" + companyId);
  let receipt;
  try {
    await get(companyRef);
    const debit = await runTransaction(
      companyRef,
      (current) => {
        if (
          !current ||
          current.name !== company ||
          !Number.isFinite(current.balance)
        )
          return;
        if (current.mobileDebits?.[key]) return current;
        const beforeBalance = current.balance,
          afterBalance = beforeBalance - amount;
        return {
          ...current,
          balance: afterBalance,
          lastUpdate: at,
          mobileDebits: {
            ...current.mobileDebits,
            [key]: { beforeBalance, afterBalance },
          },
        };
      },
      { applyLocally: false },
    );
    if (!debit.committed) throw Error("Company mismatch");
    receipt = debit.snapshot.val().mobileDebits[key];
  } catch (error) {
    await update(entry, { state: "posting" });
    throw error;
  }
  // These writes, the operator count and receipt removal succeed or fail together.
  const changes: Record<string, unknown> = {
    ["companies/" + companyId + "/mobileDebits/" + key]: null,
    ["balanceLogs/" + date + "/" + key]: {
      ...receipt,
      type: "decrease",
      company,
      companyId,
      number,
      amount,
      port: employee,
      date: at,
      reason: "",
      invoiceId: id,
    },
    ["profitLogs/posInvoices/" + date + "/" + key]: {
      id: key,
      invoiceId: id,
      amount,
      profitRate: 0.05,
      profitAmount: Number((amount * 0.05).toFixed(2)),
      company,
      email,
      number,
      operator: employee,
      source: "pending_transactions",
      operationState: "تم التسديد",
      createdAt: at,
      dateKey: date,
    },
    ["user/" + uid + "/operationsCount/POSInvoice"]: increment(1),
    ["operationsLogs/" + date + "/" + key]: {
      executorName: employee,
      operationType: "POSInvoice",
      note:
        "فاتورة للرقم " + number + " في شركة " + company + " بقيمة " + amount,
      timestamp: Date.parse(at),
      isoTime: at,
    },
    ["mobileInvoiceActions/" + id]: { state: "confirmed", employee, at },
  };
  try {
    await update(ref(database), changes);
  } catch (error) {
    // The marker is part of the batch. A lost acknowledgement must never
    // downgrade a completed invoice or cause a second counter increment.
    const reset = await runTransaction(
      entry,
      (current) => {
        if (current?.state !== "applying") return;
        return { ...current, state: "posting" };
      },
      { applyLocally: false },
    );
    if (!reset.committed && reset.snapshot.val()?.state === "confirmed") return;
    throw error;
  }
}
