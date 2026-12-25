interface Props {
  onWatch: () => void;
  onClose: () => void;
}

/** Shown on a first visit, to start with something to watch. */
export function Welcome({ onWatch, onClose }: Props) {
  return (
    <section className="welcome">
      <h2>How does a database find one user among 10,000?</h2>
      <p>
        It can read the whole table, or use an index to go almost straight there. Watch both do it
        side by side.
      </p>
      <div>
        <button onClick={onWatch}>Watch the race</button>
        <button className="tab" onClick={onClose}>Look around myself</button>
      </div>
    </section>
  );
}
