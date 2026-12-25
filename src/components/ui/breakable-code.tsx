import { Fragment } from "react";

/**
 * A code that wraps only at its own joints ("MKT-20261130-3589", "job_offer_smtp_send_failed").
 *
 * The browser will not break between a hyphen and a digit, nor after an underscore, so a code wider
 * than its column was cut in the middle of a number ("202611 / 30"). A break opportunity after every
 * joint keeps each piece whole. An email address and a file's name are codes too: they break after the
 * "@", a dot or an underscore, never inside a name; a page's address after its "?", "&" and "=" too.
 */
export function BreakableCode({ value }: { value: string | null | undefined }) {
  const pieces = (value ?? "").split(/(?<=[-_/.@?&=])/);
  return (
    <>
      {pieces.map((piece, index) => (
        <Fragment key={index}>
          {piece}
          {index < pieces.length - 1 ? <wbr /> : null}
        </Fragment>
      ))}
    </>
  );
}
