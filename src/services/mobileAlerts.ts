import { Request, Response } from "express";
import { createHash } from "crypto";
import {
  ref,
  get,
  set,
  runTransaction,
  onValue,
  query,
  orderByChild,
  equalTo,
} from "firebase/database";
import { isLow } from "./mobileRules";
const { database } = require("../../firebaseConfig.js");
type Device = { token: string; employee: string; until: number };

export async function device(req: Request, res: Response) {
  const token = req.body?.token;
  if (
    typeof token !== "string" ||
    !/^Expo(nent)?PushToken\[[\w-]{1,250}\]$/.test(token)
  )
    return res.sendStatus(400);
  const location = ref(
    database,
    "mobileDevices/" + createHash("sha256").update(token).digest("hex"),
  );
  const employee = res.locals.employee;
  try {
    if (req.body.remove === true) {
      await runTransaction(location, (d) =>
        d === null || d.employee === employee ? null : undefined,
      );
    } else
      await set(location, {
        employee,
        token,
        until: res.locals.sessionExpiry * 1000,
      });
    res.sendStatus(204);
  } catch {
    res.sendStatus(503);
  }
}
async function notify(name: string) {
  const devices: Device[] = Object.values(
    (await get(ref(database, "mobileDevices"))).val() || {},
  );
  for (const d of devices) {
    if (d.until <= Date.now()) continue;
    try {
      const users = await get(
        query(
          ref(database, "user"),
          orderByChild("username"),
          equalTo(d.employee),
        ),
      );
      if (
        !Object.values(users.val() || {}).some((u: any) =>
          ["admin", "employee"].includes(u.role),
        )
      )
        continue;
      const response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env.EXPO_ACCESS_TOKEN
            ? { Authorization: "Bearer " + process.env.EXPO_ACCESS_TOKEN }
            : {}),
        },
        body: JSON.stringify({
          to: d.token,
          title: "Daher.Net",
          body: "بلغ رصيد " + name + " الحد الأدنى أو أقل",
          channelId: "balances",
          sound: "default",
        }),
        signal: AbortSignal.timeout(10000),
      });
      const ticket: any = await response.json();
      if (!response.ok || ticket.data?.status === "error")
        console.warn("Mobile alert delivery failed");
    } catch {
      console.warn("Could not notify this device");
    }
  }
}
export function watchBalances() {
  let chain = Promise.resolve();
  const previous = new Map<string, boolean>();
  return onValue(
    ref(database, "companies"),
    (snapshot) => {
      snapshot.forEach((child) => {
        const id = child.key!,
          company = child.val();
        const low = isLow(company.balance, company.balanceLimit);
        if (previous.get(id) === low) return;
        previous.set(id, low);
        chain = chain
          .then(async () => {
            const result = await runTransaction(
              ref(database, "mobileLimits/" + id),
              (current) => (current === low ? undefined : low),
              { applyLocally: false },
            );
            if (low && result.committed)
              await notify(String(company.name || "الشركة"));
          })
          .catch(() => {
            previous.delete(id);
            console.warn("Mobile balance check failed");
          });
      });
    },
    () => console.warn("Company monitoring unavailable"),
  );
}
