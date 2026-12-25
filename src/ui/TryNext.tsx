import type { Idea } from "./ideas";

interface Props {
  ideas: readonly Idea[];
  onTry: (idea: Idea) => void;
  /** The main button, for moving on. */
  next: { label: string; open: () => void } | null;
}

export function TryNext({ ideas, onTry, next }: Props) {
  if (ideas.length === 0 && !next) return null;
  return (
    <section className="try-next">
      <h2>What to try next</h2>
      {ideas.map((idea) => (
        <button key={idea.text} className="tab" onClick={() => onTry(idea)}>{idea.text}</button>
      ))}
      {next && <button onClick={next.open}>{next.label}</button>}
    </section>
  );
}
