import { randomUUID } from "crypto";
import { get, ref, runTransaction } from "firebase/database";
const { database } = require("../../firebaseConfig.js");

type Ticket = { id: string; until: number };
const live = (rows: Ticket[] | null) => (rows || []).filter(t => t.until > Date.now());

// Server-committed order across replicas, independent of client timestamps.
// A dead process loses its ticket. A late caller cannot start in the last
// 35 seconds of its lease (the provider request times out after 25 seconds).
export async function queuedTransfer<T>(execute: () => Promise<T>): Promise<T> {
  const queue = ref(database, "unitDispatchQueue");
  const ticket = {id:randomUUID(), until:Date.now()+120000};
  const joined = await runTransaction(queue, rows => [...live(rows),ticket], {applyLocally:false});
  if (!joined.committed) throw new Error("Queue not available");
  try {
    let rows = live(joined.snapshot.val());
    while (Date.now() < ticket.until-35000 && rows.some(t => t.id === ticket.id)) {
      if (rows[0].id === ticket.id) return await execute();
      await new Promise(resolve => setTimeout(resolve, 500));
      rows = live((await get(queue)).val());
    }
    throw new Error("Queue timeout");
  } finally {
    await runTransaction(queue, rows => live(rows).filter(t => t.id !== ticket.id),
      {applyLocally:false}).catch(() => undefined);
  }
}
