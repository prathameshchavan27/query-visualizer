export function Counter({ name, value, of }: { name: string; value: number; of?: number }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {value.toLocaleString("en")}
        {of !== undefined && <small> of {of.toLocaleString("en")}</small>}
      </dd>
    </div>
  );
}
