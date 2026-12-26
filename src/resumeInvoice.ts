import dotenv from "dotenv";
import path from "node:path";
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, "../.env.mobile") });

// Operator-only recovery. Does not call the external payment provider.
async function resume() {
  const id = process.argv[2];
  if (!id || process.argv.length !== 3) throw Error("Expected one invoice ID");
  const { postConfirmed } = await import("./services/invoicePosting");
  await postConfirmed(id);
}
resume().then(
  () => {
    console.log("Posting completed");
    process.exit(0);
  },
  () => {
    console.error(
      "Posting not completed. Inspect the invoice journal before retrying.",
    );
    process.exit(1);
  },
);
