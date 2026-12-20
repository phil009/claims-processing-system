/** A calendar date as `YYYY-MM-DD`. These sort and compare correctly as plain strings. */
export type IsoDate = string;

export const toIsoDate = (date: Date): IsoDate => date.toISOString().slice(0, 10);
export const fromIsoDate = (date: IsoDate): Date => new Date(`${date}T00:00:00.000Z`);

/** Lagos is UTC+1 all year. */
export const todayInLagos = (now: Date): IsoDate => toIsoDate(new Date(now.getTime() + 60 * 60 * 1000));
