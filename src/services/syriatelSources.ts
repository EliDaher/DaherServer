type Source = { id: string; name: string; gsm: string; pin_code: string };
export function sources(): Source[] {
  try {
    const list = JSON.parse(process.env.SYRIATEL_CASH_ACCOUNTS || "[]");
    if (Array.isArray(list)) {
      const valid = list.filter(a => a && ["1","2"].includes(String(a.id)) &&
        /^09\d{8}$/.test(a.gsm) && typeof a.pin_code === "string" && a.pin_code.trim());
      if (valid.length) return valid.map(a => ({...a,id:String(a.id)}))
        .sort((a,b) => Number(a.id)-Number(b.id));
    }
  } catch { /* support deployments with separate PIN variables */ }
  return [
    {
      id: "1",
      name: "حساب سيريتل كاش الأول",
      gsm: "0997362954",
      pin_code: process.env.SYRIATEL_PIN_1!,
    },
    {
      id: "2",
      name: "حساب سيريتل كاش الثاني",
      gsm: "0993181151",
      pin_code: process.env.SYRIATEL_PIN_2!,
    },
  ];
}
