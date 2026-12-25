// Plain-English view of the reservation model: what a reader or a seller would call each state.
// State is read off the model's `hold` map (Listing -> buyer or "none") and `status`.
const held = (v) => Object.values(v.hold).filter((b) => b !== "none");

export const title = "Holding a book on Azbakeya";

export const state = (v) => {
  const holds = held(v);
  if (holds.length >= 3) return "Three books held by one buyer";
  if (holds.length === 2) return "Two books held";
  if (holds.length === 1) return "One book held";
  return Object.values(v.status).includes("SOLD") ? "Sold" : "Free shelf";
};

export const group = (v) => (held(v).length >= 3 ? "Broken" : held(v).length > 0 ? "Held" : "Free");

export const colors = { Free: "teal", Held: "blue", Broken: "pink" };

export const step = (action, from, to) => {
  if (action === "HoldLocked") return "a buyer reserves a book";
  if (action === "CheckCap") return "the buyer\'s hold count is read";
  if (action === "InsertHold") return "the hold is written, on that count";
  if (action === "Release") return "the buyer lets go";
  if (action === "Expire") return "the hold lapses";
  if (action === "Confirm") return "the seller confirms the sale";
  if (action === "SellDirectly") return "the seller marks it sold";
  return null;
};
