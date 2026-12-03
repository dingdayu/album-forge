/**
 * Next's BodyInit type does not include the generic Uint8Array<ArrayBufferLike>
 * that Node returns from storage reads. Response accepts it at runtime, so this
 * is a narrow boundary cast, not a data conversion.
 */
export function bytesToResponseBody(bytes: Uint8Array): BodyInit {
  return bytes as unknown as BodyInit;
}
