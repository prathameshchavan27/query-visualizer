import { useState } from "react";

interface Props {
  /** The part of the address that starts with #. */
  hash: string;
  label: string;
}

/** Copies a link. Give it `key={hash}`, so that its message goes when the link changes. */
export function ShareButton({ hash, label }: Props) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  const url = `${location.origin}${location.pathname}${hash}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <button className="tab" onClick={copy}>{label}</button>
      <span className="note" role="status">
        {state === "copied" && "Link copied."}
        {state === "failed" && "Copy this link yourself:"}
      </span>
      {state === "failed" && (
        <input
          className="share-link"
          aria-label="Link"
          readOnly
          value={url}
          onFocus={(event) => event.target.select()}
        />
      )}
    </>
  );
}
