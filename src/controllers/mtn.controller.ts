import { Request, Response } from "express";

type Account = { id: string; name: string; phone: string; pin: string };
type RechargeRequest = { accountId: string; recipient: string; kind: "prepaid" | "postpaid"; value: number; idempotency_key: string };

const PROVIDER_URL = "https://apisyria.com/api/v1";
const PHONE = /^09\d{8}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const inFlight = new Set<string>();
const knownRequests = new Map<string, string>();

function accounts(): Account[] {
  try {
    const parsed: unknown = JSON.parse(process.env.MTN_CASH_ACCOUNTS || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Account =>
      item && typeof item.id === "string" && typeof item.name === "string" &&
      typeof item.phone === "string" && PHONE.test(item.phone) &&
      typeof item.pin === "string" && /^\d{4}$/.test(item.pin));
  } catch {
    return [];
  }
}

export const listMtnAccounts = (_req: Request, res: Response) => {
  res.json({ success: true, data: accounts().map(({ id, name, phone }) => ({ id, name, phone })) });
};

export const getMtnBalance = async (req: Request, res: Response) => {
  const account = accounts().find((item) => item.id === req.query.accountId);
  if (!account) return res.status(400).json({ success: false, message: "حساب MTN Cash غير صالح" });
  const apiKey = process.env.APISYRIA_API_KEY;
  if (!apiKey) return res.status(500).json({ success: false, message: "خدمة MTN غير مهيأة" });

  const url = new URL(PROVIDER_URL);
  url.searchParams.set("resource", "mtn");
  url.searchParams.set("action", "balance");
  url.searchParams.set("phone", account.phone);
  try {
    const response = await fetch(url, { method: "GET", headers: { "X-Api-Key": apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    const body: any = await response.json().catch(() => null);
    if (!response.ok || body?.success !== true || body?.data?.balance == null) {
      return res.status(response.ok ? 502 : response.status).json({ success: false, message: body?.error || body?.message || "تعذر جلب رصيد MTN Cash" });
    }
    return res.json({ success: true, data: { balance: String(body.data.balance), currency: body.data.currency || "SYP" } });
  } catch {
    return res.status(502).json({ success: false, message: "تعذر الاتصال بخدمة رصيد MTN Cash" });
  }
};

export const getMtnHistory = async (req: Request, res: Response) => {
  const account = accounts().find((item) => item.id === req.query.accountId);
  const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
  if (!account || !Number.isSafeInteger(offset) || offset < 0) {
    return res.status(400).json({ success: false, message: "حساب MTN أو إزاحة الصفحة غير صالحة" });
  }
  const apiKey = process.env.APISYRIA_API_KEY;
  if (!apiKey) return res.status(500).json({ success: false, message: "خدمة MTN غير مهيأة" });
  const url = new URL(PROVIDER_URL);
  url.searchParams.set("resource", "mtn");
  url.searchParams.set("action", "history");
  url.searchParams.set("phone", account.phone);
  url.searchParams.set("direction", "outgoing");
  url.searchParams.set("offset", String(offset));
  try {
    const response = await fetch(url, { method: "GET", headers: { "X-Api-Key": apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    const body: any = await response.json().catch(() => null);
    if (!response.ok || body?.success !== true || !Array.isArray(body?.data?.transactions)) {
      return res.status(response.ok ? 502 : response.status).json({ success: false, message: body?.error || body?.message || "تعذر جلب سجل MTN" });
    }
    return res.json({ success: true, data: body.data });
  } catch {
    return res.status(502).json({ success: false, message: "تعذر الاتصال بسجل MTN" });
  }
};

export const rechargeMtn = async (req: Request, res: Response) => {
  const { accountId, recipient, kind, value, idempotency_key } = req.body as Partial<RechargeRequest>;
  const account = accounts().find((item) => item.id === accountId);
  if (!account || typeof recipient !== "string" || !PHONE.test(recipient) ||
      (kind !== "prepaid" && kind !== "postpaid") ||
      typeof value !== "number" || !Number.isFinite(value) || value <= 0 ||
      (kind === "prepaid" && (!Number.isInteger(value) || value < 10 || value > 20000 || value % 10 !== 0)) ||
      typeof idempotency_key !== "string" || !UUID_V4.test(idempotency_key)) {
    return res.status(400).json({ success: false, message: "بيانات شحن MTN غير صالحة" });
  }
  const apiKey = process.env.APISYRIA_API_KEY;
  if (!apiKey) return res.status(500).json({ success: false, message: "خدمة MTN غير مهيأة" });

  const fingerprint = JSON.stringify({ accountId, recipient, kind, value });
  const previous = knownRequests.get(idempotency_key);
  if (previous && previous !== fingerprint) return res.status(409).json({ success: false, message: "مفتاح العملية مستخدم لبيانات مختلفة" });
  if (inFlight.has(idempotency_key)) return res.status(409).json({ success: false, message: "العملية قيد التنفيذ، يرجى الانتظار" });
  knownRequests.set(idempotency_key, fingerprint);
  inFlight.add(idempotency_key);

  const url = new URL(PROVIDER_URL);
  url.searchParams.set("resource", "mtn");
  url.searchParams.set("action", "recharge");
  const payload = { phone: account.phone, pin: account.pin, recipient, kind, ...(kind === "prepaid" ? { units: value } : { amount: value }), idempotency_key };
  try {
    const response = await fetch(url, { method: "POST", headers: { "X-Api-Key": apiKey, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(25000) });
    const body: any = await response.json().catch(() => null);
    if (!body || typeof body !== "object") return res.status(502).json({ success: false, unknown: true, message: "تعذر قراءة نتيجة العملية" });
    const stage = body.data?.stage;
    if (stage === "unknown") return res.status(200).json({ ...body, unknown: true });
    if (stage === "done" && body.success === true) return res.status(200).json(body);
    if (stage === "rejected" || body.success === false) return res.status(response.ok ? 422 : response.status).json(body);
    return res.status(502).json({ success: false, unknown: true, message: "نتيجة العملية غير معروفة" });
  } catch {
    return res.status(504).json({ success: false, unknown: true, message: "نتيجة العملية غير معروفة؛ أعد الطلب نفسه للتحقق" });
  } finally {
    inFlight.delete(idempotency_key);
  }
};
