interface Props {
  count: number;
  classOf: (page: number) => string | undefined;
  onSelect?: (page: number) => void;
}

/**
 * One square per page. It is hidden from screen readers and has no keyboard
 * use, so each view must offer the same information and controls nearby.
 */
export function PageMap({ count, classOf, onSelect }: Props) {
  return (
    <div className={onSelect ? "page-map selectable" : "page-map"} aria-hidden="true">
      {Array.from({ length: count }, (_, page) => (
        <span
          key={page}
          className={classOf(page)}
          title={`Page ${page}`}
          onClick={onSelect && (() => onSelect(page))}
        />
      ))}
    </div>
  );
}
