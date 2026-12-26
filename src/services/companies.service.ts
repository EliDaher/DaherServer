import { ref, get, runTransaction } from "firebase/database";
const { database } = require("../../firebaseConfig.js");

class AppError extends Error {
  statusCode;

  constructor(message: any, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
  }
}

type updateCompanyBalanceProp = {
  companyId: string;
  amount: number;
};

type updateCompanyBalanceOut = {
  beforeBalance: number;
  afterBalance: number;
  error?: any;
};

export const updateCompanyBalance = async ({
  companyId,
  amount,
}: updateCompanyBalanceProp): Promise<updateCompanyBalanceOut> => {
  try {
    const companiesRef = ref(database, `companies/${companyId}`);
    const snapshot = await get(companiesRef);
    if (!snapshot.exists()) {
      throw new AppError("Company not found", 404);
    }

    // A read followed by set could overwrite a concurrent mobile settlement.
    let beforeBalance = 0;
    const result = await runTransaction(
      companiesRef,
      (current) => {
        if (!current) return;
        beforeBalance = Number(current.balance ?? 0);
        if (!Number.isFinite(beforeBalance + amount)) return;
        return {
          ...current,
          balance: beforeBalance + amount,
          lastUpdate: new Date().toISOString(),
        };
      },
      { applyLocally: false },
    );
    if (!result.committed) throw new AppError("Balance update failed", 409);
    return { beforeBalance, afterBalance: result.snapshot.val().balance };
  } catch (error) {
    console.error("updateCompanyBalance Error:", error);
    throw error; // 🔥 مهم جدًا
  }
};
