type Operation = { employee?: string; amount?: number | string };

export function summarizeDay(day: Record<string, Record<string, Operation>>) {
  const groups = new Map<string, number>();
  let total = 0;
  let employeesTotal = 0;
  for (const [owner, entries] of Object.entries(day)) {
    for (const entry of Object.values(entries || {})) {
      // Legacy records can name a different employee inside the movement.
      const employee = (entry?.employee ?? owner) || "غير محدد";
      const amount = Number(entry?.amount || 0);
      if (!Number.isFinite(amount)) throw new Error("Invalid movement amount");
      total += amount;
      if (employee !== "mahal") employeesTotal += amount;
      groups.set(employee, (groups.get(employee) ?? 0) + amount);
    }
  }
  return { total, employeesTotal, byEmployee: Array.from(groups, ([employee, total]) => ({ employee, total })) };
}

export function sumHistory(history: Record<string, {total?: number | string}>) {
  const total = Object.values(history).reduce((sum, row) => sum + Number(row?.total || 0), 0);
  if (!Number.isFinite(total)) throw new Error("Invalid balance total");
  return total;
}
