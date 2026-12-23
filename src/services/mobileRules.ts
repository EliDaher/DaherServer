export function isLow(balance: unknown, limit: unknown) {
  return (
    balance != null &&
    balance !== "" &&
    Number(limit) > 0 &&
    Number(balance) <= Number(limit)
  );
}
