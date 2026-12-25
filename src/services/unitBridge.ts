import { sources } from "./syriatelSources";
import { Router } from "express";
import { randomUUID } from "crypto";
import { ref, runTransaction } from "firebase/database";
import { accounts } from "../controllers/mtn.controller";
import { CATEGORIES } from "../controllers/syriatel.controller";
import { queuedTransfer } from "./unitQueue";
const { database } = require("../../firebaseConfig.js");

type Order = { id: string; carrier: "mtn" | "syriatel"; phone: string; amount: number };
type Line = { phone: string; pin: string };
type Result = { state: "completed" | "manual" | "unknown" | "insufficient"; receipt?: string };
const unknown: Result = { state: "unknown" };

function lines(carrier: Order["carrier"]): Line[] {
  if (carrier === "mtn") return accounts();
  return sources().filter(a => a.pin_code?.trim())
    .map(a => ({phone:a.gsm,pin:a.pin_code}));
}

export function classify(carrier: Order["carrier"], status: number, body: any): Result {
  const stage = body?.data?.stage;
  if (!body || body.unknown || stage === "unknown" || status >= 500 || status === 408) return unknown;
  if (body.success === true && status >= 200 && status < 300 &&
      (stage === "done" || (carrier === "syriatel" && stage == null))) {
    const receipt = body.data?.transaction_id ?? body.data?.reference ?? body.data?.id;
    return receipt == null ? {state:"completed"} : {state:"completed", receipt:String(receipt).slice(0,128)};
  }
  if (body.success !== false || (stage != null && stage !== "rejected")) return unknown;
  const code = body.data?.code ?? body.error?.code ?? body.error_code ?? body.code;
  const message = body.data?.message ?? body.message ?? body.error;
  const lowCode = ["INSUFFICIENT_BALANCE","INSUFFICIENT_FUNDS","LOW_BALANCE"].includes(code);
  if (carrier === "mtn" && !stage && !lowCode) return unknown;
  const low = lowCode
    || /^(?:الرصيد غير كاف[يٍ]?|لا يوجد رصيد كاف[يٍ]?|insufficient (?:balance|funds))[.! ]*$/i.test(String(message).trim());
  return {state:low ? "insufficient" : "manual"};
}

async function transfer(order: Order, line: Line, key: string): Promise<Result> {
  const mtn = order.carrier === "mtn";
  const category = Array.from(CATEGORIES).find(v => Number(v) === order.amount)!;
  const url = "https://apisyria.com/api/v1?resource=" + order.carrier +
    "&action=" + (mtn ? "recharge" : "mobile_recharge");
  const response = await fetch(url, {
    method:"POST", redirect:"error", signal:AbortSignal.timeout(25000),
    headers:{"X-Api-Key":key, Accept:"application/json",
      "Content-Type":mtn ? "application/json" : "application/x-www-form-urlencoded"},
    body:mtn ? JSON.stringify({phone:line.phone, pin:line.pin, recipient:order.phone,
      kind:"prepaid", units:order.amount, idempotency_key:randomUUID()})
      : new URLSearchParams({gsm:line.phone, pin_code:line.pin, target_gsm:order.phone, category})
  });
  return classify(order.carrier,response.status,await response.json());
}

export async function tryLines(list: Line[], send: (line: Line) => Promise<Result>): Promise<Result> {
  const used = new Set<string>();
  for (const line of list) {
    if (used.has(line.phone)) continue;
    used.add(line.phone);
    const result = await send(line).catch(() => unknown);
    if (result.state !== "insufficient") return result;
  }
  return {state:"manual"};
}

export const unitBridge = Router();
unitBridge.post("/", async (req,res) => {
  const {id,permit,checkOnly} = req.body || {};
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id) || typeof checkOnly !== "boolean" ||
      typeof permit !== "string" || !/^[a-f0-9]{64}$/.test(permit)) return res.sendStatus(403);

  // Neither the callback address nor the transfer details come from the caller.
  let verified: any;
  try {
    const response = await fetch("https://paynet-1.onrender.com/api/payment/unit-verify", {
      method:"POST", redirect:"error", signal:AbortSignal.timeout(30000),
      headers:{"Content-Type":"application/json"}, body:JSON.stringify({id,permit,checkOnly})
    });
    if (!response.ok) return res.sendStatus(response.status === 403 ? 403 : 503);
    verified = await response.json();
  } catch { return res.sendStatus(503); }
  if (verified?.id !== id || verified.checkOnly !== checkOnly) return res.sendStatus(403);
  const {carrier,phone,amount} = verified;
  if (typeof phone !== "string" ||
      !/^09\d{8}$/.test(phone) || typeof amount !== "number" ||
      !(carrier === "mtn" ? Number.isInteger(amount) && amount >= 10 && amount <= 20000 && amount%10 === 0 :
        carrier === "syriatel" && Array.from(CATEGORIES).some(v => Number(v) === amount)))
    return res.sendStatus(400);
  const order = {id,carrier,phone,amount};
  const item = ref(database,"paynetUnitRequests/"+id);
  const token = randomUUID();
  try {
    // A check that arrives before a delayed POST fences it out permanently.
    const startedAt = Date.now();
    const claim = await runTransaction(item, old => {
      if (!old) return {...order,token,started:startedAt,state:checkOnly ? "manual" : "processing"};
      // A crashed sender may have reached the carrier. Never retry that order.
      if (checkOnly && old.state === "processing" && Date.now()-old.started > 180000)
        return {...old,state:"unknown"};
      return old;
    }, {applyLocally:false});
    const saved = claim.snapshot.val();
    if (saved.phone !== phone || saved.carrier !== carrier || saved.amount !== amount) return res.sendStatus(409);
    if (saved.token !== token || checkOnly) {
      return res.json({id,state:saved.state,receipt:saved.receipt});
    }
    const key = process.env.APISYRIA_API_KEY;
    const result:Result = key ? await tryLines(lines(carrier), async line => {
      let started = false;
      try {
        return await queuedTransfer(async () => {
          if (Date.now()-startedAt > 140000) return {state:"manual"};
          started = true;
          return transfer(order,line,key);
        });
      } catch { return started ? unknown : {state:"manual"}; }
    }) : {state:"manual"};
    await runTransaction(item, old => old?.token === token && old.state === "processing" ?
      {...old,...result,finished:Date.now()} : old);
    return res.json({id,...result});
  } catch { return res.sendStatus(503); }
});
