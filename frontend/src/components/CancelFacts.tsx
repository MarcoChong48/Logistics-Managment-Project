import { FactList } from "./ui";

export function CancelFacts({ isPaid }: { isPaid: boolean }) {
  return (
    <div className="space-y-3 rounded-control bg-sunken px-3.5 py-3">
      <FactList
        facts={[
          ["Payment", isPaid ? "Paid" : "Nothing paid"],
          ["Refund", isPaid ? "A full refund is requested unless one already exists." : "Nothing is refunded."],
          ["Outcome", "The whole order is cancelled. The client is told."],
        ]}
      />
    </div>
  );
}
