/**
 * How a case says the environment, not the SDK, stopped it.
 *
 * Its own module so the case lists can import it without importing each other: the aggregator
 * pulls the lists in, and a list that reached back into the aggregator for this would be a cycle.
 */
export class Blocked extends Error {}
export const blocked = (reason) => {
  throw new Blocked(reason);
};
