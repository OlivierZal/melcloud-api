import { labelFailure, toError } from '../errors/index.ts'

/**
 * How a combination names the failures of its writes.
 * @category Facades
 */
export interface CombinationOptions {
  /**
   * What each group or target is called, in their order: the name of
   * its account, say. Each failure of a write on one becomes an error
   * whose message opens on its label, the failure itself kept as
   * `cause`. A list shorter than the groups or targets names the first
   * ones, and the others keep their failures as they are.
   */
  readonly labels?: readonly string[] | undefined
}

// `allSettled` reasons are `unknown`: a rejection that is no error (from
// a host's own group, or an `abortSignal` aborted with a text) becomes
// one, so the throw sites stay Error-typed. A label is applied here,
// where a write's place among the others is still known. Reading what a
// failure says is assumed not to throw, as the core assumes it of a
// chain of causes.
const toFailure = (reason: unknown, label: string | undefined): Error =>
  label === undefined ? toError(reason) : labelFailure(reason, label)

/**
 * The fan-out failure policy shared by the multi-target writes: every
 * write runs to its end — a failed one never stops the others — then
 * the single failure surfaces as itself and several as one
 * `AggregateError`, in write order. The thrown error is the fan-out's
 * only outcome channel.
 * @param writes - The writes, already started.
 * @param failureMessage - Message of the `AggregateError` that bundles
 * several failures.
 * @param labels - What each write is for, in the writes' order: a
 * failure is thrown under the label at its place, as it is where there
 * is none.
 * @throws The single failure, or an `AggregateError` bundling every
 * failure when more than one write rejects.
 */
export const settleWrites = async (
  writes: readonly Promise<void>[],
  failureMessage: string,
  labels: readonly string[] = [],
): Promise<void> => {
  const outcomes = await Promise.allSettled(writes)
  const failures = outcomes.flatMap((outcome, index) =>
    outcome.status === 'rejected'
      ? [toFailure(outcome.reason, labels[index])]
      : [],
  )
  const [firstFailure] = failures
  if (firstFailure !== undefined && failures.length === 1) {
    throw firstFailure
  }
  if (failures.length > 1) {
    throw new AggregateError(failures, failureMessage)
  }
}
