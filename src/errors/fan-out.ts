import { failureReason } from '@olivierzal/api-core'

// What a thrown value says. An error says its message; anything else is
// spelled by the core: a text, a number, a boolean, a bigint or a symbol
// by its value, the rest (`undefined`, `null`, an object, a function) by
// its type alone. A thrown object is never read for what it holds, it
// could hold a credential, and the message is what reaches a surface.
const failureMessage = (error: unknown): string =>
  error instanceof Error ? error.message : failureReason(error)

// What a walk goes into: an `AggregateError` that holds failures. One
// that holds none is a failure by itself, and so is one met again
// inside itself, which a walk would never leave.
const isBundle = (
  error: unknown,
  path: AggregateError[] = [],
): error is AggregateError =>
  error instanceof AggregateError &&
  error.errors.length > 0 &&
  !path.includes(error)

const flattenWithin = (error: unknown, path: AggregateError[]): unknown[] =>
  isBundle(error, path)
    ? error.errors.flatMap((failure: unknown) =>
        flattenWithin(failure, [...path, error]),
      )
    : [error]

const labelWithin = (
  error: unknown,
  label: string,
  path: AggregateError[],
): Error =>
  isBundle(error, path)
    ? new AggregateError(
        error.errors.map((failure: unknown) =>
          labelWithin(failure, label, [...path, error]),
        ),
        error.message,
      )
    : new Error(`${label}: ${failureMessage(error)}`, { cause: error })

/**
 * A rejection as an error: itself when it is one, otherwise an error
 * that says what was thrown, the value kept as `cause`.
 * @param reason - What a write rejected with.
 * @returns The error to throw for it.
 */
export const toError = (reason: unknown): Error =>
  reason instanceof Error
    ? reason
    : new Error(failureMessage(reason), { cause: reason })

/**
 * The failures a write to several units ended on, one by one. Such a
 * write (a MELCloud Home building, a combination of groups or of
 * settings targets) throws one failure as itself, or under its label
 * where there is one, and several as one `AggregateError`, which can
 * hold another: this gives every failure in order, to log each of them.
 * @param error - What the write threw.
 * @returns Every failure it bundles, or the error itself as the one
 * entry when it bundles none.
 * @category Errors
 */
export const flattenFailures = (error: unknown): unknown[] =>
  flattenWithin(error, [])

/**
 * A failed write as ONE error whose message lists its failures, for a
 * surface that shows a message and nothing else. Several failures become
 * one error: the message of the `AggregateError` that bundled them, then
 * each distinct reason once, and that `AggregateError` as `cause`. What
 * caused each failure is not in the message: {@link flattenFailures}
 * gives them one by one, to log with their causes.
 * @param error - What the write threw.
 * @returns The error itself when it bundles no other, the one error
 * that lists the failures when it bundles some, or, for a thrown value
 * that is no error, an error that says what was thrown.
 * @category Errors
 */
export const joinFailures = (error: unknown): Error => {
  if (!isBundle(error)) {
    return toError(error)
  }
  const reasons = new Set(
    flattenFailures(error).map((failure) => failureMessage(failure)),
  )
  return new Error(`${error.message}: ${[...reasons].join('; ')}`, {
    cause: error,
  })
}

/**
 * A failure named after what it failed on: its message opens on the
 * label, and the original stays on `cause`, with its class and its
 * fields. Each failure of an `AggregateError` is named so, the bundle
 * built anew under its own message.
 * @param error - What a write threw.
 * @param label - What the write was for, as a person knows it.
 * @returns The failure, its message (or that of each failure it
 * bundles) opening on the label.
 */
export const labelFailure = (error: unknown, label: string): Error =>
  labelWithin(error, label, [])
