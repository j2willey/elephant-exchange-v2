import { OVERFLOW_LINK } from "./api.js";

/** Beside the busy message: the overflow server, where the party can start instead, if there is one. */
export function OverflowLink({ url }: { url: string | undefined }) {
  if (!url) return null;
  return (
    <>
      {" "}
      <a href={url}>{OVERFLOW_LINK}</a>
    </>
  );
}
