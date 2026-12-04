// An order reference inside a cell or a sentence: it keeps its line. Only the long references of the live system may break (MASTER 19.2).

export function OrderCode({ reference }: { reference: string }) {
  return <span className={reference.length > 20 ? "[overflow-wrap:anywhere]" : "whitespace-nowrap"}>{reference}</span>;
}
