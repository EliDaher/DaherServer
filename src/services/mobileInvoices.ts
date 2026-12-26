import { invoiceConfig } from "./mobileInvoices.config";
import axios from "axios";
import { createHash } from "node:crypto";

export class InvoiceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const awaitingStart = invoiceConfig.awaitingStart;
export function writesAllowed() {
  const ready = invoiceConfig.startedStatus.trim();
  return invoiceConfig.actionsVerified && !!ready && ready !== awaitingStart;
}
function origin(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new InvoiceError(503, "عنوان خدمة الفواتير غير صالح");
  return url.origin;
}
const base = () => origin(invoiceConfig.url);
export const socketUrl = () => origin(invoiceConfig.socketUrl);
const client = axios.create({ timeout: 15000, maxRedirects: 0 });
let session: Promise<string> | undefined;
async function login() {
  const { email, password } = invoiceConfig;
  if (!email || !password)
    throw new InvoiceError(503, "لم يُضبط اتصال خدمة الفواتير على الخادم");
  const { data } = await client.post(base() + "/api/login", {
    email,
    password,
  });
  if (typeof data?.token !== "string" || !data.token)
    throw new InvoiceError(502, "تعذر تسجيل الدخول إلى خدمة الفواتير");
  return data.token as string;
}
async function request(
  path: string,
  method = "GET",
  body?: unknown,
  retry = true,
): Promise<any> {
  try {
    const token = await (session ??= login());
    const { data } = await client.request({
      url: base() + "/api/admin/" + path,
      method,
      data: body,
      headers: { Authorization: "Bearer " + token },
    });
    return data;
  } catch (e) {
    session = undefined;
    if (
      method === "GET" &&
      retry &&
      axios.isAxiosError(e) &&
      e.response?.status === 401
    )
      return request(path, method, body, false);
    if (e instanceof InvoiceError) throw e;
    throw new InvoiceError(502, "تعذّر الاتصال بخدمة الفواتير");
  }
}
function str(v: unknown) {
  return typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
}
export function normalizeInvoice(raw: any) {
  const id = str(raw?._id),
    company = str(raw?.company),
    status = str(raw?.status);
  const number =
    str(raw?.extra?.playerId) || str(raw?.landline) || str(raw?.number);
  const amount = str(raw?.amount);
  const item = {
    id,
    company,
    status,
    number,
    amount: amount ? Number(amount) : NaN,
    email: str(raw?.email),
    speed: str(raw?.speed),
    createdAt: str(raw?.createdAt),
  };
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
    !company ||
    !status ||
    !Number.isFinite(item.amount) ||
    !Number.isFinite(Date.parse(item.createdAt))
  )
    throw new InvoiceError(502, "استجابة غير مكتملة من خدمة الفواتير");
  return {
    ...item,
    revision: createHash("sha256").update(JSON.stringify(item)).digest("hex"),
  };
}
export type Invoice = ReturnType<typeof normalizeInvoice>;
export type Action = "start" | "confirm" | "reject";
export async function listInvoices(): Promise<Invoice[]> {
  const data = await request("pending");
  if (!Array.isArray(data))
    throw new InvoiceError(502, "تعذّر قراءة قائمة العمليات");
  const rows = data.map(normalizeInvoice);
  if (new Set(rows.map((r) => r.id)).size !== rows.length)
    throw new InvoiceError(502, "معرّفات عمليات مكرّرة");
  return rows.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
export async function sendAction(row: Invoice, action: Action, reason: string) {
  const rejected = action === "reject";
  const data = await request(
    action + "/" + row.id,
    rejected ? "POST" : "PATCH",
    rejected ? { reason, email: row.email, amount: row.amount } : undefined,
  );
  // Only an explicit acknowledgement can authorize a local debit.
  if (data?.success !== true || data.error)
    throw new InvoiceError(409, "لم تؤكد الخدمة نتيجة الطلب");
}

export function allowedActions(
  row: Invoice,
  state: any,
  employee: string,
): Action[] {
  if (
    row.amount <= 0 ||
    ["تم التسديد", "completed", "rejected", "ملغاة"].includes(row.status)
  )
    return [];
  if (
    state &&
    (state.state !== "started" ||
      state.employee !== employee ||
      row.status === awaitingStart)
  )
    return [];
  if (row.status === awaitingStart) return ["start"];
  const ready = invoiceConfig.startedStatus.trim();
  return ready && row.status === ready ? ["confirm", "reject"] : [];
}
