export function RawControl({ on }: { on: () => void }) {
  return (
    <div>
      <button type="button" onClick={on}>Go</button>
      <input type="text" />
    </div>
  );
}
